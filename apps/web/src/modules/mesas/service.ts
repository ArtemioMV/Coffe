import { db, Role } from "@restaurant/database";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole } from "@/lib/actor";
import { paidCents } from "@/modules/pedidos/order-model";
import { cents } from "@restaurant/contracts";
import { event, staffIds } from "@/modules/notificaciones/service";

export async function openTable(tableId: string, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER"], "No tienes permiso para abrir atención");
  return serial(async tx => {
    const table = await tx.diningTable.findUnique({ where: { id: tableId } });
    assert(table?.active, 409, "Mesa desactivada o inexistente");
    const existing = await tx.attention.findFirst({ where: { tableId, closedAt: null } });
    assert(!existing, 409, "La mesa ya tiene una atención abierta");
    const attention = await tx.attention.create({ data: { tableId, waiterId: actor.id } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "attention.open", resource: attention.id } });
    await event(tx, "attention.open", attention.id, `Mesa ${table.name}: atención abierta`, (await staffIds(tx, ["ADMIN"])).filter(id => id !== actor.id));
    return attention;
  });
}
export async function closeTable(tableId: string, actor: Actor, expectedAttentionId?: string) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "CASHIER", "WAITER"], "No tienes permiso para liberar la mesa");
  return serial(async tx => {
    const attention = await tx.attention.findFirst({ where: { tableId, closedAt: null }, include: { table: { select: { name: true } }, orders: { include: { payments: { include: { refunds: true } } } } } });
    assert(attention, 404, "La mesa no tiene atención abierta");
    assert(actor.role !== "WAITER" || attention.waiterId === actor.id, 404, "Atención no encontrada");
    assert(!expectedAttentionId || attention.id === expectedAttentionId, 409, "La atención de esta mesa cambió");
    const billable = attention.orders.filter(o => !["REJECTED", "CANCELLED"].includes(o.status));
    const total = billable.reduce((s, o) => s + cents(o.total.toFixed(2)), 0) - cents(attention.discount.toFixed(2)) + cents(attention.tip.add(attention.serviceCharge).toFixed(2));
    const paid = attention.orders.reduce((s, o) => s + paidCents(o), 0);
    const complete = billable.every(o => o.status === "DELIVERED") && paid === total;
    assert(complete, 409, "Hay pedidos pendientes de entrega o pago");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "attention.close", resource: attention.id } });
    const recipients = [attention.waiterId, ...await staffIds(tx, ["ADMIN", "CASHIER", "KITCHEN"])].filter(id => id !== actor.id);
    await event(tx, "attention.close", attention.id, `Mesa ${attention.table.name}: atención cerrada`, recipients);
    return tx.attention.update({ where: { id: attention.id }, data: { closedAt: new Date(), status: "CLOSED", version: { increment: 1 } } });
  });
}
export async function tableList(actor: Actor) {
  const [tables, histories] = await db.$transaction([
    // Sin qrToken: el QR funciona como llave de la mesa y no debe viajar en listados (ver tables/:id/take-order).
    db.diningTable.findMany({ omit: { qrToken: true }, orderBy: [{ zone: "asc" }, { name: "asc" }], include: { attentions: { where: { closedAt: null }, include: { waiter: { select: { id: true, name: true } } } } } }),
    db.diningTable.findMany({ select: { id: true, attentions: {
      where: { closedAt: { not: null }, ...(actor.role === Role.WAITER ? { waiterId: actor.id } : {}) },
      orderBy: { closedAt: "desc" }, take: 5,
      select: { id: true, openedAt: true, closedAt: true, waiter: { select: { name: true } } }
    } } })
  ]);
  const byTable = new Map(histories.map(table => [table.id, table.attentions]));
  return tables.map(table => ({ ...table, recentAttentions: byTable.get(table.id) ?? [] }));
}
