import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { cents, decimal } from "@restaurant/contracts";
import { db, type Prisma } from "@restaurant/database";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";
import { orderInclude } from "@/modules/pedidos/order-model";
import { ticketData } from "@/modules/caja/service";
import { methodLabel } from "@/modules/caja/labels";
import { operation } from "@/modules/operacion/idempotency";
import { limaDateTime, renderDocument, renderTest, type PaperWidth } from "./render";
import { comandaJob, enqueue, isLive, stationNames, type JobDraft } from "./jobs";
import { isLocalPrinterHost } from "./network";

/** Intentos por trabajo antes de darlo por fallido y avisar. */
export const MAX_ATTEMPTS = 3;
/** El agente tiene este tiempo para imprimir y responder; si no, el trabajo vuelve a la cola. */
const LEASE_MS = 60_000;
/** El agente se considera en línea si consultó en este lapso (consulta cada ~20 s). */
const ONLINE_MS = 60_000;
export const PRINT_DOCUMENTS = ["precuenta", "ticket"] as const;

export const printerInput = z.object({
  id: z.cuid().optional(),
  version: z.number().int().min(0).optional(),
  name: z.string().trim().min(2, "Escribe un nombre (p. ej. Cocina)").max(60),
  host: z.string().trim().refine(isLocalPrinterHost, "Escribe la IP local de la impresora (p. ej. 192.168.1.50)"),
  port: z.coerce.number().int().min(1).max(65535).default(9100),
  width: z.coerce.number().refine((w): w is PaperWidth => w === 58 || w === 80, "El papel es de 58 u 80 mm"),
  stations: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  documents: z.array(z.enum(PRINT_DOCUMENTS)).max(PRINT_DOCUMENTS.length).default([]),
  autoPrint: z.boolean().default(true),
  active: z.boolean().default(true)
});

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const agentOnline = (lastSeenAt: Date | null | undefined) => Boolean(lastSeenAt && Date.now() - lastSeenAt.getTime() < ONLINE_MS);

async function agentStatus(tx: Prisma.TransactionClient = db) {
  const agent = await tx.printAgent.findUnique({ where: { id: 1 } });
  return { configured: Boolean(agent?.tokenHash), lastSeenAt: agent?.lastSeenAt ?? null, online: agentOnline(agent?.lastSeenAt) };
}

/** Gestión → Impresoras: impresoras, estaciones, estado del agente y últimos trabajos. */
export async function printersData(actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración configura impresoras");
  const [printers, stations, agent, jobs] = await Promise.all([
    db.printer.findMany({ orderBy: { name: "asc" } }),
    db.kitchenStation.findMany({ orderBy: { name: "asc" }, select: { code: true, name: true, active: true } }),
    agentStatus(),
    db.printJob.findMany({ orderBy: { createdAt: "desc" }, take: 60, select: { id: true, kind: true, title: true, status: true, attempts: true, error: true, createdAt: true, printedAt: true, printer: { select: { name: true } } } })
  ]);
  return { printers, stations, agent, jobs };
}

/** Impresoras a las que el personal puede enviar un documento desde la página de impresión. */
export async function availablePrinters(actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER", "CASHIER", "KITCHEN"], "Solo personal del local");
  const [printers, agent] = await Promise.all([
    db.printer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, stations: true, documents: true } }),
    agentStatus()
  ]);
  return { printers, agent: { online: agent.online, configured: agent.configured } };
}

export async function savePrinter(input: unknown, actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración configura impresoras");
  const data = printerInput.parse(input);
  return serial(async tx => {
    const known = new Set((await tx.kitchenStation.findMany({ select: { code: true } })).map(s => s.code));
    assert(data.stations.every(code => known.has(code)), 422, "Elige estaciones existentes");
    const clash = await tx.printer.findFirst({ where: { name: { equals: data.name, mode: "insensitive" }, ...(data.id ? { id: { not: data.id } } : {}) }, select: { id: true } });
    assert(!clash, 409, "Ya hay una impresora con ese nombre");
    const values = { name: data.name, host: data.host, port: data.port, width: data.width, stations: [...new Set(data.stations)], documents: [...new Set(data.documents)], autoPrint: data.autoPrint, active: data.active };
    let printer;
    if (data.id) {
      assert(data.version !== undefined, 422, "Falta la versión");
      const updated = await tx.printer.updateMany({ where: { id: data.id, version: data.version }, data: { ...values, version: { increment: 1 } } });
      assert(updated.count === 1, 409, "La impresora cambió en otra sesión. Actualiza antes de guardar.");
      printer = await tx.printer.findUniqueOrThrow({ where: { id: data.id } });
      // Una impresora desactivada no debe imprimir de golpe lo acumulado cuando se reactive.
      if (!printer.active) await tx.printJob.updateMany({ where: { printerId: printer.id, status: { in: ["PENDING", "SENDING"] } }, data: { status: "FAILED", error: "Impresora desactivada", leasedUntil: null } });
    } else {
      printer = await tx.printer.create({ data: values });
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "printer.save", resource: printer.id, detail: { name: printer.name, active: printer.active } } });
    await event(tx, "printer.updated", printer.id, `Impresora ${printer.name} guardada`, []);
    return printer;
  });
}

/** Genera la clave del agente. Se muestra una sola vez; guardar otra invalida la anterior. */
export async function createAgentToken(actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración configura el agente de impresión");
  const token = randomBytes(32).toString("base64url");
  await serial(async tx => {
    await tx.printAgent.upsert({ where: { id: 1 }, create: { id: 1, tokenHash: tokenHash(token) }, update: { tokenHash: tokenHash(token), lastSeenAt: null, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "print.agent.token", resource: "print-agent" } });
  });
  return { token };
}

/** Valida la clave `Authorization: Bearer …` del agente; 401 si no coincide o no hay agente configurado. */
export async function authenticateAgent(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const agent = await db.printAgent.findUnique({ where: { id: 1 } });
  const expected = Buffer.from(agent?.tokenHash ?? "", "hex"), given = Buffer.from(tokenHash(token), "hex");
  if (!token || !agent?.tokenHash || expected.length !== given.length || !timingSafeEqual(expected, given)) throw new HttpError(401, "Clave del agente inválida");
}

const printRequest = z.object({ type: z.enum(["comanda", "precuenta", "ticket"]), printerId: z.cuid().optional() });

/**
 * Envía a la impresora un documento pedido desde la página de impresión. Sin impresora elegida se usa la que le
 * corresponde: la comanda a las impresoras de sus estaciones; precuenta y ticket a las que los tienen marcados.
 */
export async function queueOrderPrint(orderId: string, input: unknown, key: string | null, actor: Actor) {
  const data = printRequest.parse(input);
  assert(actor.role !== "KITCHEN" || data.type === "comanda", 403, "Cocina solo imprime su comanda");
  const ticket = await ticketData(orderId, actor);
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
  const chosen = data.printerId ? await db.printer.findFirst({ where: { id: data.printerId, active: true } }) : null;
  if (data.printerId) assert(chosen, 404, "Impresora no encontrada o desactivada");
  const printers = chosen ? [chosen] : await db.printer.findMany({ where: { active: true, ...(data.type === "comanda" ? { stations: { hasSome: [...new Set(order.items.map(i => i.station))] } } : { documents: { has: data.type } }) } });
  assert(printers.length, 409, data.type === "comanda" ? "Ninguna impresora imprime las estaciones de esta comanda. Configúrala en Gestión del restaurante → Impresoras." : `Ninguna impresora tiene marcada la ${data.type === "precuenta" ? "precuenta" : "impresión de tickets"}. Configúrala en Gestión del restaurante → Impresoras.`);
  const names = await stationNames(db);
  const table = order.attention?.table.name ?? "—";
  const jobs: JobDraft[] = printers.flatMap(printer => {
    const width = printer.width as PaperWidth;
    if (data.type === "comanda") {
      const job = comandaJob(order, printer, names, { allItems: Boolean(chosen), actorId: actor.id });
      return job ? [job] : [];
    }
    const account = ticket.account;
    assert(account && account.orders.length, 409, "Aún no hay platos confirmados para la precuenta");
    const due = decimal(Math.max(0, cents(account.total) - cents(account.paid)));
    const items = account.orders.flatMap(o => o.items).filter(i => isLive(i.status)).map(i => ({ quantity: i.quantity, name: i.name, notes: i.notes ?? "", modifiers: (i.modifiers ?? []).map(m => m.name), amount: decimal(cents(i.price) * i.quantity) }));
    return [{ printerId: printer.id, kind: data.type, orderId, actorId: actor.id, title: `${data.type === "precuenta" ? "Precuenta" : "Ticket"} #${account.number} · Mesa ${table}`, text: renderDocument({
      kind: data.type, width, business: ticket.business, heading: `Pedido #${account.number}`, table, when: limaDateTime(new Date()), guestName: order.guestName, items,
      notes: account.orders.map(o => o.notes).filter(Boolean).join(" - "), total: account.total,
      payments: data.type === "ticket" ? ticket.payments.map(p => ({ method: methodLabel(p.method.replace(/^REEMBOLSO /, "")) + (p.method.startsWith("REEMBOLSO ") ? " (reembolso)" : ""), amount: p.amount })) : [],
      due
    }) }];
  });
  assert(jobs.length, 409, "La comanda no tiene platos para imprimir");
  return operation("print.queue", { orderId, ...data }, key, actor, async tx => {
    const count = await enqueue(tx, jobs);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "print.queue", resource: orderId, detail: { type: data.type, printers: printers.map(p => p.name) } } });
    return { jobs: count, printers: printers.map(p => p.name) };
  });
}

/** Hoja de prueba para comprobar conexión y ancho de papel. */
export async function testPrint(printerId: string, actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración configura impresoras");
  const printer = await db.printer.findFirst({ where: { id: printerId, active: true } });
  assert(printer, 404, "Impresora no encontrada o desactivada");
  await db.printJob.create({ data: { printerId, kind: "prueba", title: `Prueba · ${printer.name}`, actorId: actor.id, text: renderTest({ name: printer.name, width: printer.width as PaperWidth }, limaDateTime(new Date())) } });
  return { ok: true };
}

/** Reintenta un trabajo fallido desde el panel. */
export async function retryJob(jobId: string, actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración reintenta impresiones");
  const updated = await db.printJob.updateMany({ where: { id: jobId, status: "FAILED", printer: { active: true } }, data: { status: "PENDING", attempts: 0, error: "", leasedUntil: null } });
  assert(updated.count === 1, 409, "Solo se reintentan trabajos fallidos de impresoras activas");
  return { ok: true };
}

/**
 * El agente pide trabajos. Espera hasta `waitMs` a que haya alguno (consulta corta cada segundo), así el agente hace
 * unas tres consultas por minuto en vez de sesenta. Toma como máximo 5, con un plazo para imprimirlos.
 */
export async function claimJobs(signal?: AbortSignal, waitMs = 20_000) {
  const until = Date.now() + waitMs;
  for (;;) {
    const now = new Date();
    await db.printAgent.update({ where: { id: 1 }, data: { lastSeenAt: now } });
    // Trabajos que el agente tomó y nunca respondió (se cortó la luz o la red): vuelven a la cola o fallan.
    await expireLeases(now);
    const candidates = await db.printJob.findMany({ where: { status: "PENDING", printer: { active: true } }, orderBy: { createdAt: "asc" }, take: 5, select: { id: true } });
    const claimed = [];
    const leasedUntil = new Date(now.getTime() + LEASE_MS);
    for (const { id } of candidates) {
      const taken = await db.printJob.updateMany({ where: { id, status: "PENDING", printer: { active: true } }, data: { status: "SENDING", leasedUntil, attempts: { increment: 1 } } });
      if (taken.count) claimed.push(id);
    }
    if (claimed.length) {
      const jobs = await db.printJob.findMany({ where: { id: { in: claimed }, status: "SENDING", leasedUntil }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, printer: { select: { host: true, port: true, width: true } } } });
      return jobs.map(j => ({ id: j.id, lease: leasedUntil.getTime(), text: j.text, host: j.printer.host, port: j.printer.port, width: j.printer.width }));
    }
    if (signal?.aborted || Date.now() >= until) return [];
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

async function expireLeases(now: Date) {
  const stale = await db.printJob.findMany({ where: { status: "SENDING", leasedUntil: { lt: now } }, select: { id: true, attempts: true } });
  for (const job of stale) {
    const lease: Prisma.PrintJobWhereInput = { status: "SENDING", attempts: job.attempts, leasedUntil: { lt: now } };
    if (job.attempts >= MAX_ATTEMPTS) await failJob(job.id, lease, "El agente no confirmó la impresión");
    else await db.printJob.updateMany({ where: { id: job.id, ...lease }, data: { status: "PENDING", leasedUntil: null, error: "El agente no respondió; se reintenta" } });
  }
}

async function failJob(id: string, lease: Prisma.PrintJobWhereInput, error: string) {
  return serial(async tx => {
    const failed = await tx.printJob.updateMany({ where: { id, ...lease }, data: { status: "FAILED", error, leasedUntil: null } });
    if (!failed.count) return false;
    const job = await tx.printJob.findUniqueOrThrow({ where: { id }, include: { printer: { select: { name: true } } } });
    // Avisa a administración y a quien la pidió: sin esto una comanda que no salió pasa inadvertida.
    const recipients = [...new Set([...await staffIds(tx, ["ADMIN"]), ...(job.actorId ? [job.actorId] : [])])];
    await event(tx, "print.failed", job.orderId ?? job.id, `Falló la impresión en ${job.printer.name}`, recipients, `${job.title}: ${error}`);
    return true;
  });
}

const resultInput = z.object({ ok: z.boolean(), error: z.string().trim().max(200).default(""), lease: z.number().int().positive().optional() });

/** Respuesta del agente sobre un trabajo que tomó. */
export async function reportJob(jobId: string, input: unknown) {
  const data = resultInput.parse(input);
  const job = await db.printJob.findUnique({ where: { id: jobId }, select: { status: true, attempts: true, leasedUntil: true } });
  assert(job, 404, "Trabajo no encontrado");
  assert(job.status === "SENDING" && job.leasedUntil && job.leasedUntil.getTime() > Date.now(), 409, "El trabajo ya no está en curso");
  assert(data.lease === undefined || data.lease === job.leasedUntil.getTime(), 409, "El resultado corresponde a un intento anterior");
  const lease: Prisma.PrintJobWhereInput = { status: "SENDING", attempts: job.attempts, leasedUntil: { equals: job.leasedUntil, gt: new Date() } };
  const error = data.error || "La impresora no respondió";
  if (!data.ok && job.attempts >= MAX_ATTEMPTS) {
    assert(await failJob(jobId, lease, error), 409, "El trabajo ya no está en curso");
  } else {
    const changed = await db.printJob.updateMany({
      where: { id: jobId, ...lease },
      data: data.ok
        ? { status: "PRINTED", printedAt: new Date(), error: "", leasedUntil: null }
        : { status: "PENDING", error, leasedUntil: null }
    });
    assert(changed.count, 409, "El trabajo ya no está en curso");
  }
  return { ok: true };
}
