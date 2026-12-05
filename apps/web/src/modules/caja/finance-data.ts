import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { type Actor } from "@/lib/actor";
import { integrationStatus } from "./documents";
export async function financeData(actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  const [accounts, series, documents, payments] = await Promise.all([
    db.attention.findMany({ where: { status: { in: ["PAID", "CLOSED"] } }, include: { table: { select: { name: true } } }, orderBy: { openedAt: "desc" }, take: 100 }),
    db.documentSeries.findMany(), actor.role !== "SUPERVISOR" ? db.issuedDocument.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, attentionId: true, series: true, number: true, type: true, status: true, total: true, providerReference: true, hash: true, cdrCode: true, cdrDescription: true, error: true, createdAt: true, environment: true, relatedDocumentId: true, creditNotes: { where: { status: { not: "REJECTED" } }, select: { id: true } } } }) : Promise.resolve([]),
    db.payment.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, amount: true, method: true, reference: true, orderId: true, refunds: { select: { amount: true } }, order: { select: { number: true } } } })
  ]);
  return {
    accounts: accounts.map(a => ({ id: a.id, tableName: a.table.name, status: a.status })),
    series,
    // Sin cargar el XML ni el CDR (pueden pesar decenas de KB cada uno): el hash existe si se firmó
    // y la referencia lleva «-CDR-» si SUNAT devolvió constancia.
    documents: documents.map(({ creditNotes, ...d }) => ({ ...d, hasXml: Boolean(d.hash), hasCdr: Boolean(d.providerReference?.includes("-CDR-")), annulled: creditNotes.length > 0 })),
    payments,
    integrations: integrationStatus()
  };
}
