import { db } from "@restaurant/database";
import { type Actor, requireRole, CASH_DESK } from "@/lib/actor";
import { integrationStatus } from "./documents";
/** Lo mínimo para emitir desde el detalle de una cuenta: series por tipo y si la facturación está configurada. */
export async function documentSeries(actor: Actor) {
  requireRole(actor, CASH_DESK);
  const series = await db.documentSeries.findMany({ where: { type: { in: ["TICKET", "BOLETA", "FACTURA"] } }, select: { id: true, type: true, series: true }, orderBy: { series: "asc" } });
  return { series, integrations: integrationStatus() };
}

export async function financeData(actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "CASHIER"]);
  const [accounts, series, documents, payments] = await Promise.all([
    db.attention.findMany({ where: { status: { in: ["PAID", "CLOSED"] } }, include: { table: { select: { name: true } } }, orderBy: { openedAt: "desc" }, take: 100 }),
    db.documentSeries.findMany(), actor.role !== "SUPERVISOR" ? db.issuedDocument.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, attentionId: true, series: true, number: true, type: true, status: true, total: true, providerReference: true, hash: true, cdrCode: true, cdrDescription: true, error: true, createdAt: true, environment: true, relatedDocumentId: true, creditNotes: { where: { status: { not: "REJECTED" } }, select: { id: true } } } }) : Promise.resolve([]),
    db.payment.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, amount: true, method: true, reference: true, orderId: true, createdAt: true, refunds: { select: { amount: true } }, order: { select: { number: true, attention: { select: { table: { select: { name: true } } } } } } } })
  ]);
  // Cuentas que aún no tienen boleta o factura vigente: son las únicas que tiene sentido ofrecer para emitir.
  const withFiscal = new Set(documents.filter(d => ["BOLETA", "FACTURA"].includes(d.type) && d.status !== "REJECTED" && !d.creditNotes.length).map(d => d.attentionId));
  return {
    accounts: accounts.filter(a => !withFiscal.has(a.id)).map(a => ({ id: a.id, tableName: a.table.name, status: a.status, openedAt: a.openedAt })),
    series,
    // Sin cargar el XML ni el CDR (pueden pesar decenas de KB cada uno): el hash existe si se firmó
    // y la referencia lleva «-CDR-» si SUNAT devolvió constancia.
    documents: documents.map(({ creditNotes, ...d }) => ({ ...d, hasXml: Boolean(d.hash), hasCdr: Boolean(d.providerReference?.includes("-CDR-")), annulled: creditNotes.length > 0 })),
    payments: payments.map(({ order, ...p }) => ({ ...p, order: { number: order.number, tableName: order.attention?.table.name ?? "" } })),
    integrations: integrationStatus()
  };
}
