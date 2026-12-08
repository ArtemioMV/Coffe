import type { OrderStatus, Prisma } from "@restaurant/database";
import { cents } from "@restaurant/contracts";
import { BILLABLE, paidCents } from "@/modules/pedidos/order-model";

type Charge = { status: OrderStatus; total: Prisma.Decimal; payments: Parameters<typeof paidCents>[0]["payments"] };
type Adjustments = { discount: Prisma.Decimal; tip: Prisma.Decimal; serviceCharge: Prisma.Decimal };

export function accountBalance<T extends Charge>(orders: T[], account?: Adjustments | null) {
  const billable = orders.filter(order => BILLABLE.includes(order.status));
  const consumption = billable.reduce((sum, order) => sum + cents(order.total.toFixed(2)), 0);
  const discount = Math.min(consumption, cents(account?.discount.toFixed(2) ?? "0"));
  const charges = account && billable.length ? cents(account.tip.add(account.serviceCharge).toFixed(2)) : 0;
  const total = consumption - discount + charges;
  const paid = orders.reduce((sum, order) => sum + paidCents(order), 0);
  return { billable, consumption, discount, charges, total, paid, due: Math.max(0, total - paid) };
}
