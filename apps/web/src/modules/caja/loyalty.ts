import { z } from "zod";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { operation } from "@/modules/operacion/idempotency";
import { settings } from "@/modules/configuracion/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";
import { event } from "@/modules/notificaciones/service";
import { paidCents } from "@/modules/pedidos/order-model";
import type { Actor } from "@/lib/actor";

export async function redeemPoints(accountId: string, input: unknown, key: string | null, actor: Actor) {
  assert(actor.role === "CUSTOMER", 403, "El titular debe autorizar el canje desde su sesión");
  const data = z.object({ blocks: z.number().int().min(1).max(1000), version: z.number().int().min(0) }).parse(input);
  return operation("points.redeem", { accountId, ...data }, key, actor, async tx => {
    const account = await tx.attention.findUnique({ where: { id: accountId }, include: { orders: { include: { payments: { include: { refunds: true } } } } } });
    const own = account?.orders.find(o => o.customerId === actor.id && ["PENDING", "PREPARING", "READY", "DELIVERED"].includes(o.status));
    assert(account && own, 404, "Cuenta no encontrada");
    assert(account.status === "OPEN" && account.version === data.version && !account.closedAt, 409, "La cuenta cambió o ya se solicitó su cobro");
    assert(account.orders.every(o => paidCents(o) === 0 && o.status !== "AWAITING_WAITER"), 409, "Confirma los pedidos y canjea antes de pagar");
    const config = (await settings(tx)).data, points = config.redemptionPoints * data.blocks, discount = config.redemptionCents * data.blocks;
    const gross = account.orders.filter(o => !["CANCELLED", "REJECTED"].includes(o.status)).reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0);
    assert(discount <= gross - cents(account.discount.toFixed(2)), 422, "El canje excede el consumo pendiente");
    assert((await tx.user.updateMany({ where: { id: actor.id, active: true, points: { gte: points } }, data: { points: { decrement: points } } })).count === 1, 409, "No tienes suficientes puntos");
    await tx.attention.update({ where: { id: account.id }, data: { discount: { increment: decimal(discount) }, discountReason: "Canje autorizado por el titular", version: { increment: 1 } } });
    await refreshAccountCharges(tx, account.id);
    await tx.pointEntry.create({ data: { userId: actor.id, orderId: own.id, points: -points, kind: `REDEEM_${key}` } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "points.redeem", resource: JSON.stringify({ accountId, points, discount: decimal(discount) }) } });
    await event(tx, "points.redeemed", account.id, "Canje de puntos aplicado a la cuenta", [actor.id, account.waiterId]);
    return { points, discount: decimal(discount) };
  });
}
