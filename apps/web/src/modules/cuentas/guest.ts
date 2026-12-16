import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db, type Prisma } from "@restaurant/database";
import { decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { type Actor, requireRole } from "@/lib/actor";
import { secret } from "@/lib/env";
import { digest } from "@/modules/identidad/service";
import { serial } from "@/lib/transaction";
import { orderInclude, orderView } from "@/modules/pedidos/order-model";
import { event, staffIds } from "@/modules/notificaciones/service";
import { accountBalance } from "./balance";

export async function createGuestSession(qrToken: string, key: string | null, previousToken?: string | null) {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  const token = createHmac("sha256", secret()).update(`guest:${qrToken}:${key}`).digest("base64url");
  return serial(async tx => {
    const table = await tx.diningTable.findUnique({ where: { qrToken } });
    assert(table?.active, 404, "Mesa no disponible");
    let attention = await tx.attention.findFirst({ where: { tableId: table.id, closedAt: null } });
    if (!attention && table.zoneId) {
      const assignment = await tx.zoneAssignment.findFirst({ where: { zoneId: table.zoneId, user: { active: true, role: { in: ["WAITER", "SUPERVISOR"] } } }, orderBy: { userId: "asc" } });
      if (assignment) {
        attention = await tx.attention.create({ data: { tableId: table.id, waiterId: assignment.userId } });
        await tx.auditLog.create({ data: { actorId: "qr", action: "attention.open", resource: attention.id } });
        await event(tx, "attention.open", attention.id, `Mesa ${table.name}: visita iniciada desde QR`, [assignment.userId]);
      }
    }
    assert(attention, 409, "Pide al mozo que abra la atención de tu mesa");
    if (previousToken && /^[A-Za-z0-9_-]{43}$/.test(previousToken)) {
      const previous = await tx.guestSession.findFirst({
        where: { tokenHash: digest(previousToken), attentionId: attention.id, expiresAt: { gt: new Date() } },
        select: { expiresAt: true }
      });
      if (previous) return { token: previousToken, expiresAt: previous.expiresAt };
    }
    const session = await tx.guestSession.upsert({ where: { tokenHash: digest(token) }, create: { tokenHash: digest(token), attentionId: attention.id, expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000) }, update: {} });
    assert(session.attentionId === attention.id && session.expiresAt > new Date(), 409, "La sesión anterior terminó. Escanea el QR nuevamente.");
    return { token, expiresAt: session.expiresAt };
  });
}

export async function guestSession(tx: Prisma.TransactionClient, token: string) {
  const session = await tx.guestSession.findUnique({ where: { tokenHash: digest(token) }, include: { attention: { include: { table: true } } } });
  assert(session && session.expiresAt > new Date() && !session.attention.closedAt && session.attention.table.active, 404, "La sesión de tu mesa terminó. Escanea nuevamente el QR.");
  return session;
}

const visitCode = (attentionId: string) => createHmac("sha256", secret()).update(`guest-visit-code:${attentionId}`).digest("hex").slice(0, 8).toUpperCase();

export async function guestVisitCode(attentionId: string, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER"], "Solo el personal a cargo puede compartir el código");
  const attention = await db.attention.findFirst({ where: {
    id: attentionId, closedAt: null, table: { active: true }, ...(actor.role === "WAITER" ? { waiterId: actor.id } : {})
  }, select: { id: true } });
  assert(attention, 404, "Cuenta no encontrada");
  return { code: visitCode(attention.id) };
}

export async function verifyGuestVisit(token: string, input: unknown) {
  const { code } = z.object({ code: z.string().trim().toUpperCase().regex(/^[0-9A-F]{8}$/) }).parse(input);
  await serial(async tx => {
    const session = await guestSession(tx, token);
    assert(timingSafeEqual(Buffer.from(code), Buffer.from(visitCode(session.attentionId))), 422, "El código no corresponde a esta visita");
    const verified = await tx.guestSession.updateMany({ where: { id: session.id, verifiedAt: null }, data: { verifiedAt: new Date() } });
    if (verified.count) await tx.auditLog.create({ data: { actorId: session.id, action: "account.guest.verified", resource: session.attentionId } });
  });
}

/**
 * Cuenta de la mesa vista por el cliente. El QR de la mesa es permanente y puede copiarse: hasta que el personal
 * confirme un pedido de esta sesión o el cliente ingrese el código de la visita, solo se muestra la mesa.
 */
export async function guestAccount(token: string) {
  const session = await guestSession(db, token);
  if (!session.verifiedAt) return { id: session.attentionId, verified: false, status: session.attention.status, version: session.attention.version, tableName: session.attention.table.name, total: "0.00", paid: "0.00", orders: [] };
  const orders = await db.order.findMany({ where: { attentionId: session.attentionId }, include: orderInclude, orderBy: { number: "asc" } });
  // Misma cuenta que caja (accountBalance): el cliente ve el total que le van a cobrar.
  const balance = accountBalance(orders, session.attention);
  return { id: session.attentionId, verified: true, status: session.attention.status, version: session.attention.version, tableName: session.attention.table.name,
    total: decimal(balance.total), paid: decimal(balance.paid),
    orders: orders.map(o => ({ ...orderView(o), guestName: "", notes: "" })) };
}

export async function guestAction(token: string, action: "call" | "bill", key: string | null) {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  return serial(async tx => {
    const session = await guestSession(tx, token);
    const eventId = `guest_${digest(key)}`;
    const previous = await tx.outboxEvent.findUnique({ where: { id: eventId } });
    if (previous) {
      assert(previous.aggregateId === session.attentionId && previous.type === `account.guest.${action}`, 409, "La clave corresponde a otra solicitud");
      return { ok: true };
    }
    const account = session.attention;
    // Pedir la cuenta bloquea nuevos pedidos de la mesa: solo una sesión verificada puede hacerlo.
    // Llamar al mozo sí se permite a cualquiera que escaneó el QR: solo genera un aviso.
    assert(action === "call" || session.verifiedAt, 403, "Pide a tu mozo el código de esta visita o espera que confirme tu pedido");
    assert(account.status === "OPEN" || (action === "call" && account.status !== "CLOSED"), 409, "La cuenta ya fue solicitada o pagada");
    if (action === "bill") {
      assert(!await tx.order.count({ where: { attentionId: account.id, status: "AWAITING_WAITER" } }), 409, "El mozo debe revisar los pedidos pendientes antes de preparar la cuenta");
      await tx.attention.update({ where: { id: account.id }, data: { status: "BILL_REQUESTED", requestedAt: new Date(), version: { increment: 1 } } });
    }
    await event(tx, `account.guest.${action}`, account.id, `Mesa ${account.table.name}: ${action === "call" ? "solicita al mozo" : "solicita la cuenta"}`,
      [account.waiterId, ...await staffIds(tx, action === "bill" ? ["ADMIN", "CASHIER"] : ["ADMIN"])], "Solicitud desde el QR de la mesa", eventId);
    await tx.auditLog.create({ data: { actorId: session.id, action: `account.guest.${action}`, resource: account.id } });
    return { ok: true };
  });
}
