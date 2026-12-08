import { z } from "zod";
import { db, Prisma } from "@restaurant/database";
import { cents, customerProblem, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { operation } from "@/modules/operacion/idempotency";
import { type Actor, requireRole, CASH_DESK } from "@/lib/actor";
import { serial } from "@/lib/transaction";
import { event } from "@/modules/notificaciones/service";
import { ticketData } from "./service";
import { configuredBusiness, settings } from "@/modules/configuracion/service";
import { documentLookupEnabled } from "./document-lookup";

export function integrationStatus() {
  // La web solo necesita saber si está configurado; la clave SOL y la del certificado viven únicamente en el worker.
  const sunatDirect = Boolean(process.env.SUNAT_SOL_USER && process.env.SUNAT_CERT_PATH);
  const webhook = Boolean(process.env.INVOICE_ENDPOINT && process.env.INVOICE_API_TOKEN);
  return {
    fiscal: sunatDirect || webhook,
    sunatDirect,
    sunatEnv: process.env.SUNAT_ENV === "prod" ? "prod" : "beta",
    printing: Boolean(process.env.PRINT_BRIDGE_URL && process.env.PRINT_BRIDGE_TOKEN),
    lookup: documentLookupEnabled()
  };
}
export async function issueDocument(attentionId: string, input: unknown, key: string | null, actor: Actor) {
  requireRole(actor, CASH_DESK, "Solo caja puede emitir documentos");
  const data = z.object({ type: z.enum(["TICKET", "BOLETA", "FACTURA"]), seriesId: z.cuid(), customerDocument: z.string().trim().max(20).default(""), customerName: z.string().trim().max(160).default("") }).parse(input);
  if (data.type !== "TICKET") assert(integrationStatus().fiscal, 503, "Configura el proveedor de facturación antes de emitir boleta o factura");
  const environment = integrationStatus().sunatEnv;
  return operation("document.issue", { attentionId, ...data }, key, actor, async tx => {
    const account = await tx.attention.findUnique({ where: { id: attentionId }, include: { orders: { include: { items: true, payments: { include: { refunds: true } } } } } });
    assert(account && ["PAID", "CLOSED"].includes(account.status), 409, "Cobra la cuenta antes de emitir el documento");
    // Un comprobante fiscal por cuenta (se libera si SUNAT lo rechazó o una nota de crédito aceptada lo anuló) y
    // un ticket interno por cuenta. El ticket no bloquea la boleta o factura: el cliente puede pedirla después.
    const sameKind = data.type === "TICKET" ? ["TICKET" as const] : ["BOLETA" as const, "FACTURA" as const];
    const existing = await tx.issuedDocument.findFirst({ where: { attentionId, type: { in: sameKind }, status: { not: "REJECTED" }, creditNotes: { none: { status: "ISSUED" } } }, select: { id: true } });
    assert(!existing, 409, data.type === "TICKET" ? "Esta cuenta ya tiene un ticket interno" : "Esta cuenta ya tiene una boleta o factura emitida o en curso");
    const series = await tx.documentSeries.findUnique({ where: { id: data.seriesId } });
    assert(series?.type === data.type, 422, "Serie incompatible con el documento");
    if (data.type !== "TICKET" && environment === "prod") {
      const usedInBeta = await tx.issuedDocument.findFirst({ where: { series: series.series, environment: "beta" }, select: { id: true } });
      assert(!usedInBeta, 409, "Esta serie se usó en pruebas (beta). Crea una serie nueva para producción.");
    }
    const activeOrders = account.orders.filter(o => !["CANCELLED", "REJECTED", "AWAITING_WAITER"].includes(o.status));
    const consumption = activeOrders.reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0);
    const sale = consumption - cents(account.discount.toFixed(2));
    const service = cents(account.serviceCharge.toFixed(2)), tip = cents(account.tip.toFixed(2));
    const accountTotal = sale + service + tip;
    const netPaid = activeOrders.reduce((sum, o) => sum + o.payments.reduce((ps, p) => ps + cents(p.amount.toFixed(2)) - p.refunds.reduce((rs, r) => rs + cents(r.amount.toFixed(2)), 0), 0), 0);
    assert(sale > 0, 409, "No se puede emitir un documento por importe cero");
    assert(netPaid >= accountTotal, 409, "La cuenta aún tiene saldo pendiente de cobro");
    // Antes de reservar el correlativo: un receptor inválido gastaría un número que SUNAT luego rechaza.
    const problem = customerProblem(data.type, data.customerDocument, data.customerName, sale + service);
    assert(!problem, 422, problem ?? "");
    const business = await configuredBusiness(tx), config = (await settings(tx)).data;
    if (data.type !== "TICKET") assert(/^\d{11}$/.test(business.ruc) && business.name.length >= 2 && business.address.length >= 5, 422, "Configura RUC, razón social y dirección reales del emisor");
    await tx.documentSeries.update({ where: { id: series.id }, data: { sequence: { increment: 1 }, version: { increment: 1 } } });
    // IGV solo sobre la venta (consumo − descuento). El recargo al consumo no integra la base y la
    // propina no forma parte del comprobante: el importe del documento es venta + recargo.
    const base = new Prisma.Decimal(decimal(sale)).div(new Prisma.Decimal(1).add(config.taxRate)).toDecimalPlaces(2);
    const snapshot = { currency: "PEN", business: { name: business.name, ruc: business.ruc, address: business.address }, customer: { name: data.customerName, document: data.customerDocument }, taxRate: config.taxRate, taxableBase: base.toFixed(2), tax: new Prisma.Decimal(decimal(sale)).sub(base).toFixed(2), discount: account.discount.toFixed(2), serviceCharge: account.serviceCharge.toFixed(2), tip: account.tip.toFixed(2), total: decimal(accountTotal), items: account.orders.flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED", "AWAITING_WAITER"].includes(i.status)).map(i => ({ id: i.id, name: i.name, quantity: i.quantity, unitPrice: i.price.toFixed(2), modifiers: i.modifiers })) };
    const document = await tx.issuedDocument.create({ data: { attentionId, series: series.series, number: series.sequence + 1, type: data.type, customerDocument: data.customerDocument, customerName: data.customerName, total: decimal(sale + service), snapshot, environment, status: data.type === "TICKET" ? "INTERNAL" : "PENDING" } });
    await event(tx, data.type === "TICKET" ? "document.internal" : "fiscal.issue", document.id, data.type === "TICKET" ? "Ticket interno registrado" : "Documento pendiente de emisión", [actor.id]);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "document.issue", resource: document.id } });
    return { id: document.id, series: document.series, number: document.number, status: document.status, type: document.type };
  });
}

/** Motivos de nota de crédito admitidos (catálogo 09 de SUNAT) para anular el comprobante completo. */
export const creditNoteReasons = { "01": "Anulación de la operación", "02": "Anulación por error en el RUC", "06": "Devolución total" } as const;

/** Nota de crédito por el total de una boleta o factura aceptada (anulación o devolución total). */
export async function issueCreditNote(documentId: string, input: unknown, key: string | null, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede anular comprobantes");
  assert(integrationStatus().fiscal, 503, "Configura la facturación electrónica antes de emitir notas de crédito");
  const data = z.object({ seriesId: z.cuid(), reasonCode: z.enum(["01", "02", "06"]), reason: z.string().trim().min(5).max(250) }).parse(input);
  return operation("document.credit-note", { documentId, ...data }, key, actor, async tx => {
    const original = await tx.issuedDocument.findUnique({ where: { id: documentId }, include: { creditNotes: { where: { status: { not: "REJECTED" } }, select: { id: true } } } });
    assert(original && ["BOLETA", "FACTURA"].includes(original.type), 404, "Comprobante no encontrado");
    assert(original.status === "ISSUED", 409, "Solo se anula un comprobante aceptado por SUNAT");
    assert(!original.creditNotes.length, 409, "Este comprobante ya tiene una nota de crédito");
    // Se valida antes de reservar el número: el worker de producción no envía documentos de beta (y viceversa),
    // así que una nota en otro ambiente quedaría pendiente para siempre con un correlativo gastado.
    const environment = integrationStatus().sunatEnv;
    assert(original.environment === environment, 409, original.environment === "beta"
      ? "Este comprobante se emitió en pruebas (beta): no se anula en producción porque no tiene efecto tributario."
      : "Este comprobante es de producción: cambia a producción para emitir su nota de crédito.");
    const series = await tx.documentSeries.findUnique({ where: { id: data.seriesId } });
    const letter = original.type === "FACTURA" ? "F" : "B";
    assert(series?.type === "NOTA_CREDITO" && series.series.startsWith(letter), 422, `Usa una serie de nota de crédito que empiece con ${letter}`);
    if (environment === "prod") assert(!await tx.issuedDocument.findFirst({ where: { series: series.series, environment: "beta" }, select: { id: true } }), 409, "Esta serie se usó en pruebas (beta). Crea una serie nueva para producción.");
    await tx.documentSeries.update({ where: { id: series.id }, data: { sequence: { increment: 1 }, version: { increment: 1 } } });
    const note = await tx.issuedDocument.create({ data: {
      attentionId: original.attentionId, series: series.series, number: series.sequence + 1, type: "NOTA_CREDITO",
      customerDocument: original.customerDocument, customerName: original.customerName, total: original.total,
      snapshot: original.snapshot ?? {}, environment: original.environment, status: "PENDING",
      relatedDocumentId: original.id, noteReasonCode: data.reasonCode, noteReason: data.reason
    } });
    await event(tx, "fiscal.issue", note.id, `Nota de crédito por ${original.series}-${original.number}`, [actor.id]);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "document.credit-note", resource: note.id, detail: { original: original.id, reasonCode: data.reasonCode } } });
    return { id: note.id, series: note.series, number: note.number, status: note.status, type: note.type };
  });
}

export async function retryDocument(id: string, actor: Actor) {
  requireRole(actor, CASH_DESK);
  assert(integrationStatus().fiscal, 503, "Proveedor de facturación no configurado");
  return serial(async tx => {
    const doc = await tx.issuedDocument.findUnique({ where: { id } });
    // Un rechazo (2000–3999) es definitivo: SUNAT no acepta reenviar ese número; se emite otro documento.
    assert(doc && doc.status === "FAILED", 409, doc?.status === "REJECTED" ? "SUNAT rechazó este número: emite un documento nuevo" : "El documento no admite reintento");
    await tx.issuedDocument.update({ where: { id }, data: { status: "PENDING", error: null, nextAttemptAt: null } });
    await event(tx, "fiscal.issue", id, "Reintento de emisión solicitado", [actor.id]);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "document.retry", resource: id } });
    return { ok: true };
  });
}
export async function documents(actor: Actor) {
  requireRole(actor, CASH_DESK);
  return { status: integrationStatus(), documents: await db.issuedDocument.findMany({ orderBy: { createdAt: "desc" }, take: 100, omit: { xmlSigned: true, cdrXml: true } }) };
}
export async function documentXml(id: string, kind: "xml" | "cdr", actor: Actor) {
  requireRole(actor, CASH_DESK);
  const doc = await db.issuedDocument.findUnique({ where: { id }, select: { series: true, number: true, type: true, xmlSigned: true, cdrXml: true } });
  const content = kind === "xml" ? doc?.xmlSigned : doc?.cdrXml;
  assert(doc && content, 404, kind === "xml" ? "XML firmado no disponible" : "CDR de SUNAT no disponible");
  const padded = String(doc.number).padStart(8, "0");
  const fileName = kind === "xml" ? `${doc.series}-${padded}.xml` : `R-${doc.series}-${padded}.xml`;
  return { fileName, content };
}

const printTitles: Record<string, string> = { BOLETA: "BOLETA DE VENTA ELECTRÓNICA", FACTURA: "FACTURA ELECTRÓNICA", NOTA_CREDITO: "NOTA DE CRÉDITO ELECTRÓNICA" };
const docTypeName = (doc: string) => (/^\d{11}$/.test(doc) ? "RUC" : /^\d{8}$/.test(doc) ? "DNI" : doc ? "CE" : "");
type PrintSnapshot = { business?: { name?: string; ruc?: string; address?: string }; taxRate?: number; total?: string; tip?: string; serviceCharge?: string; items?: { id: string; name: string; quantity: number; unitPrice: string }[] };

/** Datos de la representación impresa (formato térmico 80 mm) con el QR oficial de SUNAT. */
export async function documentPrint(id: string, actor: Actor) {
  requireRole(actor, CASH_DESK);
  const doc = await db.issuedDocument.findUnique({ where: { id }, omit: { xmlSigned: true, cdrXml: true }, include: { relatedDocument: { select: { type: true, series: true, number: true } } } });
  assert(doc && doc.type !== "TICKET", 404, "Comprobante no encontrado");
  const snap = (doc.snapshot ?? {}) as PrintSnapshot;
  const rate = snap.taxRate && snap.taxRate > 0 ? snap.taxRate : 0.18;
  const service = cents(snap.serviceCharge || "0"), sale = cents(snap.total || "0") - cents(snap.tip || "0") - service;
  const base = Math.round(sale / (1 + rate));
  const padded = (n: number) => String(n).padStart(8, "0");
  const { toString } = (await import("qrcode")).default;
  return {
    title: printTitles[doc.type] ?? doc.type,
    code: `${doc.series}-${padded(doc.number)}`,
    status: doc.status,
    environment: doc.environment,
    issuedAt: doc.createdAt.toISOString(),
    business: { name: snap.business?.name ?? "", ruc: snap.business?.ruc ?? "", address: snap.business?.address ?? "" },
    customer: { label: docTypeName(doc.customerDocument), document: doc.customerDocument, name: doc.customerName || (doc.type === "FACTURA" ? "" : "Clientes varios") },
    items: (snap.items ?? []).map(i => ({ id: i.id, quantity: i.quantity, name: i.name, amount: decimal(cents(i.unitPrice) * i.quantity) })),
    amounts: { taxable: decimal(base), tax: decimal(sale - base), service: service > 0 ? decimal(service) : null, total: decimal(sale + service), taxPercent: Math.round(rate * 100) },
    reference: doc.relatedDocument ? { label: `${printTitles[doc.relatedDocument.type] ?? doc.relatedDocument.type} ${doc.relatedDocument.series}-${padded(doc.relatedDocument.number)}`, reason: doc.noteReason ?? "" } : null,
    hash: doc.hash,
    qrSvg: doc.qrText ? await toString(doc.qrText, { type: "svg", errorCorrectionLevel: "Q", margin: 0 }) : null
  };
}
export type DocumentPrintData = Awaited<ReturnType<typeof documentPrint>>;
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
