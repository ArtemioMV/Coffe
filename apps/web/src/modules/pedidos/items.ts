import { type OrderStatus, type Prisma } from "@restaurant/database";
import { cents, decimal, nextStatus } from "@restaurant/contracts";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { orderInclude, orderView } from "@/modules/pedidos/order-model";
import { type Actor } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";

export function deriveOrderStatus(items: { status: string }[]): OrderStatus {
  const active = items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status));
  if (!active.length) return items.every(i => i.status === "REJECTED") ? "REJECTED" : "CANCELLED";
  if (active.some(i => i.status === "AWAITING_WAITER")) return "AWAITING_WAITER";
  if (active.every(i => i.status === "DELIVERED")) return "DELIVERED";
  if (active.every(i => ["READY", "DELIVERED"].includes(i.status))) return "READY";
  if (active.some(i => ["PREPARING", "READY", "DELIVERED"].includes(i.status))) return "PREPARING";
  return "PENDING";
}

export async function changeItem(id: string, action: string, version: number, reason: string, actor: Actor, transaction?: Prisma.TransactionClient) {
  assert(["ADMIN", "SUPERVISOR", "WAITER", "KITCHEN"].includes(actor.role), 403, "No tienes permiso");
  assert(["prepare", "ready", "acknowledge", "deliver", "cancel"].includes(action), 422, "Acción de plato inválida");
  const work = async (tx: Prisma.TransactionClient) => {
    const item = await tx.orderItem.findUnique({ where: { id }, include: { order: { include: orderInclude } } });
    assert(item && (actor.role !== "WAITER" || item.order.attention?.waiterId === actor.id), 404, "Plato no encontrado");
    const order = item.order;
    assert(!order.attention?.closedAt, 409, "La atención ya está cerrada");
    assert(item.version === version, 409, "El plato cambió. Actualiza antes de continuar.");
    if (action === "acknowledge") assert(!item.acknowledgedAt, 409, "La recogida ya fue confirmada");
    let status: OrderStatus;
    // El mozo puede devolver una reserva que aún no entró en preparación.
    const cancelWaiter = action === "cancel" && actor.role === "WAITER" && item.status === "PENDING";
    try { status = nextStatus(item.status, action, cancelWaiter ? "ADMIN" : actor.role) as OrderStatus; }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    assert(action !== "cancel" || reason.trim().length >= 5, 422, "Indica el motivo de la anulación");
    if (action === "cancel") {
      assert(order.payments.every(p => p.amount.eq(p.refunds.reduce((sum, r) => sum.add(r.amount), p.amount.mul(0)))), 409, "Resuelve el pago antes de anular platos");
      if (item.status === "PENDING") {
        const consumed = await tx.stockMovement.findMany({ where: { orderId: order.id, kind: "CONSUMO" }, orderBy: { ingredientId: "asc" } });
        assert(!consumed.some(m => !m.itemId), 409, "Esta comanda histórica requiere anulación completa para devolver sus insumos");
        for (const movement of consumed.filter(m => m.itemId === id)) {
          await tx.ingredient.update({ where: { id: movement.ingredientId }, data: { stock: { increment: movement.quantity.abs() }, version: { increment: 1 } } });
          await tx.stockMovement.create({ data: { ingredientId: movement.ingredientId, orderId: order.id, itemId: id, actorId: actor.id, quantity: movement.quantity.abs(), kind: "DEVOLUCION", reason } });
        }
      }
      // Ya consumido: no se descuenta dos veces; la merma queda trazada en el historial.
    }
    const now = new Date();
    const updated = await tx.orderItem.updateMany({ where: { id, version }, data: { status, version: { increment: 1 },
      ...(action === "prepare" ? { preparedAt: now } : action === "ready" ? { readyAt: now } : action === "deliver" ? { deliveredAt: now } : action === "acknowledge" ? { acknowledgedAt: now } : { cancelledAt: now, cancelReason: reason }) } });
    assert(updated.count === 1, 409, "El plato cambió");
    const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
    const derived = deriveOrderStatus(items);
    const total = items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).reduce((sum, i) => sum + cents(i.price.toFixed(2)) * i.quantity, 0);
    await tx.order.update({ where: { id: order.id }, data: { status: derived, total: decimal(total), version: { increment: 1 } } });
    await tx.orderHistory.create({ data: { orderId: order.id, actorId: actor.id, status: `ITEM_${status}`, reason: `${item.name}: ${reason || action}${action === "cancel" && !["AWAITING_WAITER", "PENDING"].includes(item.status) ? " (merma, sin devolución de insumos)" : ""}` } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: `item.${action}`, resource: id } });
    const recipients = [action === "prepare" ? null : order.attention?.waiterId, ...await staffIds(tx, ["ADMIN"]), order.customerId].filter((v): v is string => Boolean(v) && v !== actor.id);
    await event(tx, `order.item.${action}`, order.id,
      `Mesa ${order.attention?.table.name || "—"}: ${item.name} ${action === "ready" ? "listo para recoger" : action === "deliver" ? "entregado" : action === "cancel" ? "anulado" : action === "acknowledge" ? "en recogida" : "en preparación"}`, recipients, reason, undefined, item.id);
    if (["acknowledge", "deliver", "cancel"].includes(action)) await tx.notification.updateMany({ where: { itemId: id, acknowledgedAt: null }, data: { acknowledgedAt: now } });
    await refreshAccountCharges(tx, order.attentionId);
    return orderView(await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude }), true);
  };
  return transaction ? work(transaction) : serial(work);
}

export async function readyBatch(items: { id: string; version: number }[], actor: Actor) {
  assert(items.length > 0 && items.length <= 100 && new Set(items.map(i => i.id)).size === items.length, 422, "Selecciona entre 1 y 100 platos distintos");
  return serial(async tx => {
    for (const item of [...items].sort((a, b) => a.id.localeCompare(b.id))) await changeItem(item.id, "ready", item.version, "", actor, tx);
    return { ok: true };
  });
}
