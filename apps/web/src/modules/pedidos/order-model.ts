import { type Prisma, type OrderStatus } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";

export const orderInclude = { items: true, attention: { include: { table: true } }, payments: { include: { refunds: true } }, parent: { select: { number: true } }, rating: { select: { id: true } } } satisfies Prisma.OrderInclude;
export type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
/** Estados que forman parte de la cuenta: confirmados por el mozo y no anulados. */
export const BILLABLE: OrderStatus[] = ["PENDING", "PREPARING", "READY", "DELIVERED"];
export const paidCents = (order: { payments: { amount: Prisma.Decimal; refunds?: { amount: Prisma.Decimal }[] }[] }) => order.payments.reduce((sum, p) => sum + cents(p.amount.toFixed(2)) - (p.refunds ?? []).reduce((s, r) => s + cents(r.amount.toFixed(2)), 0), 0);
/** «#12» para el pedido; «#12 · comanda 2» para lo que se sumó después. */
export const orderLabel = (order: { number: number; round: number; parent?: { number: number } | null }) =>
  order.round > 1 && order.parent ? `#${order.parent.number} · comanda ${order.round}` : `#${order.number}`;
/**
 * Cocina y barra ven qué preparar (mesa, platos, notas, estados), no datos de caja ni del cliente.
 * Misma forma que orderView para no romper las pantallas; los importes van en cero y el nombre vacío.
 */
export function kitchenView(order: FullOrder) {
  const view = orderView(order, true);
  return { ...view, guestName: "", total: "0.00", paid: "0.00", accountDiscount: "0.00", accountTip: "0.00",
    items: view.items.map(item => ({ ...item, price: "0.00", basePrice: "0.00", modifiers: item.modifiers.map(m => ({ ...m, priceExtra: "0.00" })) })) };
}
/** Proyección según quién consulta: cocina recibe kitchenView; el resto, orderView. */
export function viewFor(order: FullOrder, actor: { role: string } | null | undefined, internal = true) {
  return actor?.role === "KITCHEN" ? kitchenView(order) : orderView(order, internal);
}
export function orderView(order: FullOrder, internal = false) {
  return { id: order.id, number: order.number, accountId: order.attentionId ?? order.parentId ?? order.id, accountNumber: order.parent?.number ?? order.number, round: order.round, status: order.status, version: order.version, mode: order.mode,
    guestName: order.guestName, notes: order.notes, total: order.total.toFixed(2), createdAt: order.createdAt,
    acknowledgedAt: order.acknowledgedAt, tableName: order.attention?.table.name || "—", attentionId: internal ? order.attentionId : undefined,
    accountStatus: order.attention?.status, accountVersion: order.attention?.version,
    accountDiscount: order.attention?.discount.toFixed(2) ?? "0.00", accountTip: order.attention ? order.attention.tip.add(order.attention.serviceCharge).toFixed(2) : "0.00",
    paid: decimal(paidCents(order)),
    rated: Boolean(order.rating),
    items: order.items.map(item => {
      const modifiers = Array.isArray(item.modifiers) ? item.modifiers as { id: string; name: string; priceExtra: string }[] : [];
      return { id: item.id, productId: item.productId, name: item.name, quantity: item.quantity, price: item.price.toFixed(2), basePrice: decimal(cents(item.price.toFixed(2)) - modifiers.reduce((sum, o) => sum + cents(o.priceExtra), 0)), modifiers, notes: item.notes, station: item.station, status: item.status, version: item.version, acknowledgedAt: item.acknowledgedAt, preparedAt: item.preparedAt, readyAt: item.readyAt };
    }) };
}
