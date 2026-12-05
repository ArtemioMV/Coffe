import { type Prisma } from "@restaurant/database";
import { settings } from "@/modules/configuracion/service";
import { assert } from "@/lib/http";
import { cents, decimal } from "@restaurant/contracts";
import { reconcileRedemptions } from "@/modules/caja/redemptions";
export async function refreshAccountCharges(tx: Prisma.TransactionClient, id: string | null) {
  if (!id) return;
  const account = await tx.attention.findUniqueOrThrow({ where: { id }, include: { orders: { include: { payments: { include: { refunds: true } } } } } });
  const gross = account.orders.filter(o => ["PENDING", "PREPARING", "READY", "DELIVERED"].includes(o.status)).reduce((sum, o) => sum.add(o.total), account.discount.mul(0));
  const returned = await reconcileRedemptions(tx, id, cents(gross.toFixed(2)));
  const remainingDiscount = account.discount.sub(decimal(returned));
  const discount = remainingDiscount.lt(0) ? gross.mul(0) : remainingDiscount.gt(gross) ? gross : remainingDiscount;
  const config = await settings(tx);
  const charge = gross.sub(discount).mul(config.data.servicePercent).div(100).toDecimalPlaces(2);
  const paid = account.orders.flatMap(o => o.payments).reduce((sum, p) => sum.add(p.amount).sub(p.refunds.reduce((refunded, r) => refunded.add(r.amount), gross.mul(0))), gross.mul(0));
  assert(gross.sub(discount).add(charge).add(account.tip).gte(paid), 409, "El cambio dejaría la cuenta sobrepagada. Registra el reembolso antes de anular.");
  if (!charge.eq(account.serviceCharge) || !discount.eq(account.discount)) {
    await tx.attention.update({ where: { id }, data: { serviceCharge: charge, discount, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: "system", action: "account.recalculate", resource: JSON.stringify({ id, serviceCharge: charge.toFixed(2), discount: discount.toFixed(2) }) } });
  }
}
