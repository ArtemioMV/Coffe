import { z } from "zod";
import { db, Prisma } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { operation } from "@/modules/operacion/idempotency";
import { type Actor } from "@/lib/actor";
import { serial } from "@/lib/transaction";
import { event } from "@/modules/notificaciones/service";
import { ticketData } from "./service";
import { configuredBusiness, settings } from "@/modules/configuracion/service";

export function integrationStatus() {
  // La web solo necesita saber si está configurado; la clave SOL y la del certificado viven únicamente en el worker.
  const sunatDirect = Boolean(process.env.SUNAT_SOL_USER && process.env.SUNAT_CERT_PATH);
  const webhook = Boolean(process.env.INVOICE_ENDPOINT && process.env.INVOICE_API_TOKEN);
  return {
    fiscal: sunatDirect || webhook,
    sunatDirect,
    sunatEnv: process.env.SUNAT_ENV === "prod" ? "prod" : "beta",
    printing: Boolean(process.env.PRINT_BRIDGE_URL && process.env.PRINT_BRIDGE_TOKEN)
  };
}
export async function issueDocument(attentionId: string, input: unknown, key: string | null, actor: Actor) {
  assert(["ADMIN", "CASHIER"].includes(actor.role), 403, "Solo caja puede emitir documentos");
  const data = z.object({ type: z.enum(["TICKET", "BOLETA", "FACTURA"]), seriesId: z.cuid(), customerDocument: z.string().trim().max(20).default(""), customerName: z.string().trim().max(160).default("") }).parse(input);
  if (data.type !== "TICKET") assert(integrationStatus().fiscal, 503, "Configura el proveedor de facturación antes de emitir boleta o factura");
  if (data.type === "FACTURA") assert(/^\d{11}$/.test(data.customerDocument) && data.customerName.length >= 2, 422, "Indica RUC y razón social del receptor");
  return operation("document.issue", { attentionId, ...data }, key, actor, async tx => {
    const account = await tx.attention.findUnique({ where: { id: attentionId }, include: { orders: { include: { items: true, payments: { include: { refunds: true } } } } } });
    assert(account && ["PAID", "CLOSED"].includes(account.status), 409, "Cobra la cuenta antes de emitir el documento");
    const existing = await tx.issuedDocument.findFirst({ where: { attentionId, status: { in: ["INTERNAL", "PENDING", "ISSUED"] } }, select: { id: true } });
    assert(!existing, 409, "Esta cuenta ya tiene un documento emitido o en curso");
    const series = await tx.documentSeries.findUnique({ where: { id: data.seriesId } });
    assert(series?.type === data.type, 422, "Serie incompatible con el documento");
    const activeOrders = account.orders.filter(o => !["CANCELLED", "REJECTED", "AWAITING_WAITER"].includes(o.status));
    const total = activeOrders.reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0) - cents(account.discount.toFixed(2)) + cents(account.tip.add(account.serviceCharge).toFixed(2));
    const netPaid = activeOrders.reduce((sum, o) => sum + o.payments.reduce((ps, p) => ps + cents(p.amount.toFixed(2)) - p.refunds.reduce((rs, r) => rs + cents(r.amount.toFixed(2)), 0), 0), 0);
    assert(total > 0, 409, "No se puede emitir un documento por importe cero");
    assert(netPaid >= total, 409, "La cuenta aún tiene saldo pendiente de cobro");
    const business = await configuredBusiness(tx), config = (await settings(tx)).data;
    if (data.type !== "TICKET") assert(/^\d{11}$/.test(business.ruc) && business.name.length >= 2 && business.address.length >= 5, 422, "Configura RUC, razón social y dirección reales del emisor");
    await tx.documentSeries.update({ where: { id: series.id }, data: { sequence: { increment: 1 }, version: { increment: 1 } } });
    const base = new Prisma.Decimal(decimal(total)).div(new Prisma.Decimal(1).add(config.taxRate)).toDecimalPlaces(2);
    const snapshot = { currency: "PEN", business: { name: business.name, ruc: business.ruc, address: business.address }, customer: { name: data.customerName, document: data.customerDocument }, taxRate: config.taxRate, taxableBase: base.toFixed(2), tax: new Prisma.Decimal(decimal(total)).sub(base).toFixed(2), discount: account.discount.toFixed(2), serviceCharge: account.serviceCharge.toFixed(2), tip: account.tip.toFixed(2), total: decimal(total), items: account.orders.flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED", "AWAITING_WAITER"].includes(i.status)).map(i => ({ id: i.id, name: i.name, quantity: i.quantity, unitPrice: i.price.toFixed(2), modifiers: i.modifiers })) };
    const document = await tx.issuedDocument.create({ data: { attentionId, series: series.series, number: series.sequence + 1, type: data.type, customerDocument: data.customerDocument, customerName: data.customerName, total: decimal(total), snapshot, status: data.type === "TICKET" ? "INTERNAL" : "PENDING" } });
    await event(tx, data.type === "TICKET" ? "document.internal" : "fiscal.issue", document.id, data.type === "TICKET" ? "Ticket interno registrado" : "Documento pendiente de emisión", [actor.id]);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "document.issue", resource: document.id } });
    return { id: document.id, series: document.series, number: document.number, status: document.status, type: document.type };
  });
}
export async function retryDocument(id: string, actor: Actor) {
  assert(["ADMIN", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  assert(integrationStatus().fiscal, 503, "Proveedor de facturación no configurado");
  return serial(async tx => {
    const doc = await tx.issuedDocument.findUnique({ where: { id } });
    assert(doc && ["FAILED", "REJECTED"].includes(doc.status), 409, "El documento no admite reintento");
    await tx.issuedDocument.update({ where: { id }, data: { status: "PENDING", error: null } });
    await event(tx, "fiscal.issue", id, "Reintento de emisión solicitado", [actor.id]);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "document.retry", resource: id } });
    return { ok: true };
  });
}
export async function documents(actor: Actor) {
  assert(["ADMIN", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  return { status: integrationStatus(), documents: await db.issuedDocument.findMany({ orderBy: { createdAt: "desc" }, take: 100, omit: { xmlSigned: true, cdrXml: true } }) };
}
export async function documentXml(id: string, kind: "xml" | "cdr", actor: Actor) {
  assert(["ADMIN", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  const doc = await db.issuedDocument.findUnique({ where: { id }, select: { series: true, number: true, type: true, xmlSigned: true, cdrXml: true } });
  const content = kind === "xml" ? doc?.xmlSigned : doc?.cdrXml;
  assert(doc && content, 404, kind === "xml" ? "XML firmado no disponible" : "CDR de SUNAT no disponible");
  const padded = String(doc.number).padStart(8, "0");
  const fileName = kind === "xml" ? `${doc.series}-${padded}.xml` : `R-${doc.series}-${padded}.xml`;
  return { fileName, content };
}
export async function queuePrint(orderId: string, input: unknown, key: string | null, actor: Actor) {
  assert(integrationStatus().printing, 503, "Configura el agente de impresión del local");
  const data = z.object({ type: z.enum(["comanda", "precuenta", "ticket"]) }).parse(input);
  const ticket = await ticketData(orderId, actor);
  assert(actor.role !== "KITCHEN" || data.type === "comanda", 403, "Cocina solo imprime su comanda");
  const clean = (text: string) => text.replace(/[\x00-\x1f\x7f]/g, " ");
  const items = data.type === "comanda" ? ticket.order.items : ticket.account?.orders.flatMap(o => o.items) ?? [];
  const text = [clean(ticket.business.name), data.type === "comanda" ? "COMANDA" : data.type === "precuenta" ? "PRECUENTA" : "TICKET INTERNO", `Mesa ${clean(ticket.order.tableName)}`,
    ...items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).flatMap(i => [`${i.quantity} x ${clean(i.name)}`, ...(i.modifiers ?? []).map(o => `  + ${clean(o.name)}`), i.notes ? `  ${clean(i.notes)}` : ""]),
    data.type === "comanda" ? "" : `Total S/ ${ticket.account?.total || ticket.order.total}`, "Documento interno. No es boleta ni factura electrónica.", "", ""].join("\n");
  return operation("print.queue", { orderId, type: data.type }, key, actor, async tx => {
    const record = await tx.outboxEvent.create({ data: { type: "print.send", aggregateId: orderId, payload: { text, actorId: actor.id } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "print.queue", resource: record.id } });
    return { id: record.id, status: "PENDING" };
  });
}
