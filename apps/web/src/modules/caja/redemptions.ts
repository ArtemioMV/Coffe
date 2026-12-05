import type { Prisma } from "@restaurant/database";
import { z } from "zod";
import { cents } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { digest } from "@/modules/identidad/service";
import { event } from "@/modules/notificaciones/service";

const receipt = z.object({ points: z.number().int().positive(), discount: z.string().regex(/^\d+(\.\d{1,2})?$/) });

/** El recibo idempotente conserva el valor real del canje, aunque cambie la configuración. */
export async function activeRedemptions(tx: Prisma.TransactionClient, accountId: string) {
  const entries = await tx.pointEntry.findMany({ where: { order: { attentionId: accountId }, kind: { startsWith: "REDEEM_" }, points: { lt: 0 } }, include: { order: { select: { status: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  if (!entries.length) return [];
  const [operations, returned] = await Promise.all([
    tx.businessOperation.findMany({ where: { id: { in: entries.map(e => digest(e.kind.slice(7))) }, kind: "points.redeem" } }),
    tx.pointEntry.findMany({ where: { orderId: { in: entries.map(e => e.orderId) }, kind: { in: entries.map(e => `REDEEM_RETURN_${e.id}`) } } })
  ]);
  return entries.filter(e => !returned.some(r => r.kind === `REDEEM_RETURN_${e.id}` && r.orderId === e.orderId)).map(entry => {
    const operation = operations.find(o => o.id === digest(entry.kind.slice(7)) && o.actorId === entry.userId);
    const parsed = receipt.safeParse(operation?.result);
    assert(parsed.success && parsed.data.points === -entry.points, 409, "No se pudo conciliar el canje. Revisa su historial antes de cambiar la cuenta.");
    return { ...entry, discountCents: cents(parsed.data.discount) };
  });
}

/** Revierte canjes que perdieron su consumo; cada devolución queda registrada una sola vez. */
export async function reconcileRedemptions(tx: Prisma.TransactionClient, accountId: string, grossCents: number) {
  const entries = await activeRedemptions(tx, accountId);
  let activeDiscount = entries.reduce((sum, e) => sum + e.discountCents, 0), restoredDiscount = 0;
  for (const entry of entries) {
    if (!["CANCELLED", "REJECTED"].includes(entry.order.status) && activeDiscount <= grossCents) continue;
    const points = -entry.points;
    await tx.pointEntry.create({ data: { userId: entry.userId, orderId: entry.orderId, points, kind: `REDEEM_RETURN_${entry.id}` } });
    await tx.user.update({ where: { id: entry.userId }, data: { points: { increment: points } } });
    await tx.auditLog.create({ data: { actorId: "system", action: "points.redemption.return", resource: JSON.stringify({ accountId, redemptionId: entry.id, points, discountCents: entry.discountCents }) } });
    await event(tx, "points.returned", accountId, "Puntos del canje restituidos por anulación del consumo", [entry.userId]);
    activeDiscount -= entry.discountCents;
    restoredDiscount += entry.discountCents;
  }
  return restoredDiscount;
}
