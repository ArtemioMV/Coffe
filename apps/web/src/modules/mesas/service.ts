import { db, Role } from "@restaurant/database";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { accountBalance } from "@/modules/cuentas/balance";

export async function openTable(tableId: string, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER"], "No tienes permiso para abrir atención");
  return serial(async tx => {
    const table = await tx.diningTable.findUnique({ where: { id: tableId } });
    assert(table?.active, 409, "Mesa desactivada o inexistente");
    const existing = await tx.attention.findFirst({ where: { tableId, closedAt: null } });
    assert(!existing, 409, "La mesa ya tiene una atención abierta");
    const attention = await tx.attention.create({ data: { tableId, waiterId: actor.id } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "attention.open", resource: attention.id } });
    // Abrir una mesa no pide nada a nadie: los paneles la ven por el canal silencioso (antes sonaba en administración cada vez).
    await event(tx, "attention.open", attention.id, `Mesa ${table.name}: atención abierta`, []);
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
    // Todo entregado (sin comandas por confirmar ni en cocina) y saldo exacto, con la misma cuenta que usa caja.
    const live = attention.orders.filter(o => !["REJECTED", "CANCELLED"].includes(o.status));
    const balance = accountBalance(attention.orders, attention);
    const complete = live.every(o => o.status === "DELIVERED") && balance.due === 0 && balance.paid === balance.total;
    assert(complete, 409, "Hay pedidos pendientes de entrega o pago");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "attention.close", resource: attention.id } });
    // Solo el mozo de la mesa necesita saberlo (si la cerró otra persona); cocina y caja se actualizan sin aviso.
    const recipients = [attention.waiterId].filter(id => id !== actor.id);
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
