import { z } from "zod";
import { cents, decimal, orderInput } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { orderInclude, orderView } from "@/modules/pedidos/order-model";
import { type Actor } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";
import { quoteItems } from "@/modules/catalogo/quote";

export async function editPendingOrder(id: string, input: unknown, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "WAITER"].includes(actor.role), 403, "Solo el mozo puede revisar la solicitud");
  const data = z.object({ version: z.number().int().min(0), items: orderInput.shape.items, notes: orderInput.shape.notes }).parse(input);
  return serial(async tx => {
    const order = await tx.order.findUnique({ where: { id }, include: orderInclude });
    assert(order && (actor.role !== "WAITER" || order.attention?.waiterId === actor.id), 404, "Pedido no encontrado");
    assert(order.status === "AWAITING_WAITER" && order.version === data.version && order.attention?.status === "OPEN", 409, "El pedido cambió o ya fue enviado a cocina");
    const ids = data.items.map(i => i.productId);
    assert(new Set(ids).size === ids.length, 422, "Agrupa las cantidades de cada plato");
    const products = await tx.product.findMany({ where: { id: { in: ids }, active: true, available: true, category: { active: true } } });
    assert(products.length === ids.length, 409, "Un plato ya no está disponible");
    const items = await quoteItems(tx, data.items, false);
    const total = decimal(items.reduce((sum, i) => sum + cents(i.price) * i.quantity, 0));
    const updated = await tx.order.updateMany({ where: { id, version: data.version }, data: { total, notes: data.notes, version: { increment: 1 } } });
    assert(updated.count === 1, 409, "El pedido cambió");
    await tx.orderItem.deleteMany({ where: { orderId: id } });
    await tx.orderItem.createMany({ data: items.map(item => ({ ...item, orderId: id })) });
    await tx.orderHistory.create({ data: { orderId: id, actorId: actor.id, status: "EDITED", reason: JSON.stringify({ before: order.items.map(i => ({ name: i.name, quantity: i.quantity, notes: i.notes })), after: items.map(i => ({ name: i.name, quantity: i.quantity, notes: i.notes })) }) } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "order.edit", resource: id } });
    await event(tx, "order.edited", id, `Pedido #${order.number}: solicitud corregida por el mozo`, [order.customerId, ...await staffIds(tx, ["ADMIN"])].filter((v): v is string => Boolean(v) && v !== actor.id));
    return orderView(await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude }), true);
  });
}
