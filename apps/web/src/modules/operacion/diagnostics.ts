import { db } from "@restaurant/database";
import { readiness } from "@/lib/readiness";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
export async function diagnostics(actor: Actor) {
  assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "No tienes permiso");
  const [state, pending, events, alerts] = await Promise.all([
    readiness(), db.outboxEvent.count({ where: { processedAt: null } }), db.outboxEvent.findMany({ where: { processedAt: null }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true, type: true, attempts: true, createdAt: true, leasedUntil: true, lastError: true } }), db.operationalAlert.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 100 })
  ]);
  return { state, pending, events: events.map(({ lastError, ...e }) => ({ ...e, failed: Boolean(lastError) })), alerts: alerts.map(a => ({ id: a.id, kind: a.kind, createdAt: a.createdAt })) };
}
export async function retryOutbox(id: string, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede reintentar entregas");
  return serial(async tx => {
    const record = await tx.outboxEvent.findUnique({ where: { id } });
    assert(record && !record.processedAt, 409, "El evento no está pendiente");
    assert(!record.leasedUntil || record.leasedUntil <= new Date(), 409, "Hay una entrega en curso o programada; espera antes de reintentar");
    await tx.outboxEvent.update({ where: { id }, data: { attempts: 0, leasedUntil: null, lastError: null } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "outbox.retry", resource: id } });
    return { ok: true };
  });
}
