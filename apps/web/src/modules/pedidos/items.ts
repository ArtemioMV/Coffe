import { type OrderStatus, type Prisma } from "@restaurant/database";
import { cents, decimal, nextStatus } from "@restaurant/contracts";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { orderInclude, viewFor } from "@/modules/pedidos/order-model";
import { type Actor, requireRole } from "@/lib/actor";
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

const itemPhrase: Record<string, string> = { prepare: "en preparación", ready: "listo para recoger", acknowledge: "en recogida", deliver: "entregado", cancel: "anulado" };

/**
 * Quién recibe aviso (con sonido) de cada paso de un plato: solo quien tiene que hacer algo o quien lo espera.
 * El resto de paneles se actualiza por el canal silencioso (`STAFF_CHANNEL`), sin avisos.
 * Antes cada paso avisaba a mozo, administración, toda la cocina y el cliente: un pedido de cinco platos dejaba
 * diez avisos con sonido en el teléfono del mozo.
 */
export async function itemRecipients(tx: Prisma.TransactionClient, action: string, waiterId?: string | null, customerId?: string | null) {
  const people = action === "ready" ? [waiterId, customerId]
    : action === "prepare" || action === "deliver" ? [customerId]
    : action === "cancel" ? [waiterId, customerId, ...await staffIds(tx, ["ADMIN", "KITCHEN"])]
    : [];
  return [...new Set(people.filter((v): v is string => Boolean(v)))];
}

export async function changeItem(id: string, action: string, version: number, reason: string, actor: Actor, transaction?: Prisma.TransactionClient, notify = true) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER", "KITCHEN"]);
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
    if (notify) {
      const recipients = (await itemRecipients(tx, action, order.attention?.waiterId, order.customerId)).filter(v => v !== actor.id);
      await event(tx, `order.item.${action}`, order.id,
        `Mesa ${order.attention?.table.name || "—"}: ${item.name} ${itemPhrase[action]}`, recipients, reason, undefined, item.id);
    }
    if (["acknowledge", "deliver", "cancel"].includes(action)) {
      await tx.notification.updateMany({ where: { itemId: id, acknowledgedAt: null }, data: { acknowledgedAt: now } });
      // El aviso de un lote («3 platos listos») no lleva plato: se cierra cuando ya no queda nada por recoger.
      if (!items.some(i => i.status === "READY" && !i.acknowledgedAt)) await tx.notification.updateMany({ where: { orderId: order.id, itemId: null, acknowledgedAt: null }, data: { acknowledgedAt: now } });
    }
    await refreshAccountCharges(tx, order.attentionId);
    return viewFor(await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude }), actor);
  };
  return transaction ? work(transaction) : serial(work);
}

/**
 * Cocina marca varios platos a la vez («Iniciar preparación», «Marcar platos listos»): todo o nada en una transacción
 * y un solo aviso por comanda. Antes la pantalla mandaba una solicitud por plato: si una fallaba quedaba a medias y
 * cada plato generaba su propio aviso.
 */
export async function itemsBatch(action: "prepare" | "ready", items: { id: string; version: number }[], actor: Actor) {
  assert(items.length > 0 && items.length <= 100 && new Set(items.map(i => i.id)).size === items.length, 422, "Selecciona entre 1 y 100 platos distintos");
  return serial(async tx => {
    for (const item of [...items].sort((a, b) => a.id.localeCompare(b.id))) await changeItem(item.id, action, item.version, "", actor, tx, false);
    const rows = await tx.orderItem.findMany({ where: { id: { in: items.map(i => i.id) } }, select: { id: true, name: true, quantity: true, order: { select: { id: true, customerId: true, attention: { select: { waiterId: true, table: { select: { name: true } } } } } } } });
    const byOrder = new Map<string, typeof rows>();
    for (const row of rows) byOrder.set(row.order.id, [...(byOrder.get(row.order.id) ?? []), row]);
    for (const [orderId, list] of byOrder) {
      const { order } = list[0];
      const plates = list.reduce((sum, row) => sum + row.quantity, 0);
      const what = list.length === 1 ? list[0].name : `${plates} platos`;
      const recipients = (await itemRecipients(tx, action, order.attention?.waiterId, order.customerId)).filter(v => v !== actor.id);
      await event(tx, `order.item.${action}`, orderId, `Mesa ${order.attention?.table.name || "—"}: ${what} ${action === "ready" ? (list.length === 1 ? "listo para recoger" : "listos para recoger") : "en preparación"}`,
        recipients, list.map(row => `${row.quantity} × ${row.name}`).join(", "), undefined, list.length === 1 ? list[0].id : undefined);
    }
    return { ok: true };
  });
}

export const readyBatch = (items: { id: string; version: number }[], actor: Actor) => itemsBatch("ready", items, actor);
