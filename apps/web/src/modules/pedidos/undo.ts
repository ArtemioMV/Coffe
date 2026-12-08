import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { orderInclude, viewFor } from "@/modules/pedidos/order-model";
import { type Actor, requireRole } from "@/lib/actor";
import { deriveOrderStatus } from "./items";
import { event } from "@/modules/notificaciones/service";

export async function undoItem(id: string, version: number, actor: Actor) {
  requireRole(actor, ["ADMIN", "KITCHEN"], "Solo cocina puede corregir un marcado inmediato");
  return serial(async tx => {
    const item = await tx.orderItem.findUnique({ where: { id }, include: { order: { include: { attention: true } } } });
    assert(item && !item.order.attention?.closedAt, 404, "Plato no encontrado");
    const since = item.status === "READY" ? item.readyAt : item.status === "PREPARING" ? item.preparedAt : null;
    assert(item.version === version && since && Date.now() - since.getTime() <= 10000 && !item.acknowledgedAt, 409, "Solo puedes deshacer en los primeros 10 segundos y antes del recojo");
    const status = item.status === "READY" ? "PREPARING" : "PENDING";
    assert((await tx.orderItem.updateMany({ where: { id, version }, data: { status, version: { increment: 1 }, ...(status === "PENDING" ? { preparedAt: null } : { readyAt: null }) } })).count, 409, "El plato cambió");
    const items = await tx.orderItem.findMany({ where: { orderId: item.orderId } });
    await tx.order.update({ where: { id: item.orderId }, data: { status: deriveOrderStatus(items), version: { increment: 1 } } });
    await tx.orderHistory.create({ data: { orderId: item.orderId, actorId: actor.id, status: `ITEM_UNDO_${status}`, reason: `Corrección inmediata de ${item.name}` } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "item.undo", resource: id } });
    await tx.notification.updateMany({ where: { itemId: id, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
    await event(tx, "order.item.corrected", item.orderId, `${item.name}: cocina corrigió el marcado`, // Solo importa al mozo si el plato ya figuraba listo para recoger; deshacer «en preparación» no cambia nada para él.
      [item.status === "READY" ? item.order.attention?.waiterId : null].filter((u): u is string => Boolean(u) && u !== actor.id));
    return viewFor(await tx.order.findUniqueOrThrow({ where: { id: item.orderId }, include: orderInclude }), actor);
  });
}
