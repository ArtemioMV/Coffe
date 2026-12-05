import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { type Actor } from "@/lib/actor";
import { integrationStatus } from "./documents";
export async function financeData(actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  const [accounts, series, documents, payments] = await Promise.all([
    db.attention.findMany({ where: { status: { in: ["PAID", "CLOSED"] } }, include: { table: { select: { name: true } } }, orderBy: { openedAt: "desc" }, take: 100 }),
    db.documentSeries.findMany(), actor.role !== "SUPERVISOR" ? db.issuedDocument.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, attentionId: true, series: true, number: true, type: true, status: true, total: true, providerReference: true, hash: true, qrText: true, cdrCode: true, cdrDescription: true, error: true, createdAt: true, xmlSigned: true, cdrXml: true } }) : Promise.resolve([]),
    db.payment.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, amount: true, method: true, reference: true, orderId: true, refunds: { select: { amount: true } }, order: { select: { number: true } } } })
  ]);
  return {
    accounts: accounts.map(a => ({ id: a.id, tableName: a.table.name, status: a.status })),
    series,
    documents: documents.map(({ xmlSigned, cdrXml, ...d }) => ({ ...d, hasXml: Boolean(xmlSigned), hasCdr: Boolean(cdrXml) })),
    payments,
    integrations: integrationStatus()
  };
}
