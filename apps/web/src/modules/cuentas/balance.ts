import type { OrderStatus, Prisma } from "@restaurant/database";
import { cents } from "@restaurant/contracts";
import { BILLABLE, paidCents } from "@/modules/pedidos/order-model";

type Charge = { status: OrderStatus; total: Prisma.Decimal; payments: Parameters<typeof paidCents>[0]["payments"] };
type Adjustments = { discount: Prisma.Decimal; tip: Prisma.Decimal; serviceCharge: Prisma.Decimal };
type PricedItem = { id: string; status: OrderStatus; price: Prisma.Decimal; quantity: number };

export function accountBalance<T extends Charge>(orders: T[], account?: Adjustments | null) {
  const billable = orders.filter(order => BILLABLE.includes(order.status));
  const consumption = billable.reduce((sum, order) => sum + cents(order.total.toFixed(2)), 0);
  const discount = Math.min(consumption, cents(account?.discount.toFixed(2) ?? "0"));
  const charges = account && billable.length ? cents(account.tip.add(account.serviceCharge).toFixed(2)) : 0;
  const total = consumption - discount + charges;
  const paid = orders.reduce((sum, order) => sum + paidCents(order), 0);
  return { billable, consumption, discount, charges, total, paid, due: Math.max(0, total - paid) };
}

/** Reparte el total de la cuenta entre platos cobrables. El último absorbe los céntimos del redondeo. */
export function accountItemShares(billable: { items: PricedItem[] }[], total: number) {
  const items = billable.flatMap(order => order.items)
    .filter(item => BILLABLE.includes(item.status))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(item => ({ id: item.id, gross: BigInt(cents(item.price.toFixed(2))) * BigInt(item.quantity) }));
  const gross = items.reduce((sum, item) => sum + item.gross, 0n);
  let assigned = 0;
  return new Map(items.map((item, index) => {
    const share = index === items.length - 1 ? total - assigned : gross > 0n ? Number(BigInt(total) * item.gross / gross) : 0;
    assigned += share;
    return [item.id, share];
  }));
}
