import { db, Prisma } from "@restaurant/database";
import { settings } from "@/modules/configuracion/service";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { paidCents } from "@/modules/pedidos/order-model";
import { type Actor } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";

export async function accountView(id: string, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "WAITER", "CASHIER"].includes(actor.role), 403, "No tienes permiso");
  const account = await db.attention.findUnique({ where: { id }, include: { table: true, orders: { include: { payments: { include: { refunds: true } } } } } });
  assert(account && (actor.role !== "WAITER" || account.waiterId === actor.id), 404, "Cuenta no encontrada");
  const active = account.orders.filter(o => !["AWAITING_WAITER", "REJECTED", "CANCELLED"].includes(o.status));
  const consumption = active.reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0);
  const total = consumption - cents(account.discount.toFixed(2)) + cents(account.tip.add(account.serviceCharge).toFixed(2));
  const paid = account.orders.reduce((sum, o) => sum + paidCents(o), 0);
  // IGV incluido en precios (tasa de Configuración): solo informativo para caja; el documento fiscal lo calcula aparte.
  const { data: config } = await settings();
  const base = new Prisma.Decimal(decimal(Math.max(total, 0))).div(new Prisma.Decimal(1).add(config.taxRate)).toDecimalPlaces(2);
  return { id: account.id, status: account.status, version: account.version, tableName: account.table.name,
    total: decimal(total), paid: decimal(paid),
    // Desglose para la pantalla de caja.
    consumption: decimal(consumption), discount: account.discount.toFixed(2), discountReason: account.discountReason,
    serviceCharge: account.serviceCharge.toFixed(2), tip: account.tip.toFixed(2), due: decimal(Math.max(total - paid, 0)),
    taxRate: config.taxRate, taxableBase: base.toFixed(2), tax: new Prisma.Decimal(decimal(Math.max(total, 0))).sub(base).toFixed(2),
    requestedAt: account.requestedAt, openedAt: account.openedAt,
    payments: account.orders.flatMap(o => o.payments).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(p => ({ id: p.id, amount: p.amount.toFixed(2), method: p.method, reference: p.reference, createdAt: p.createdAt, refunded: decimal(p.refunds.reduce((s, r) => s + cents(r.amount.toFixed(2)), 0)) })) };
}

async function changeAccount(id: string, version: number, reopen: boolean, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "WAITER"].includes(actor.role), 403, "Solo el mozo o supervisión puede cambiar la cuenta");
  return serial(async tx => {
    const account = await tx.attention.findUnique({ where: { id }, include: { table: true } });
    assert(account && (actor.role !== "WAITER" || account.waiterId === actor.id), 404, "Cuenta no encontrada");
    assert(!account.closedAt && account.version === version, 409, "La cuenta cambió. Actualiza antes de continuar.");
    assert(reopen ? account.status === "BILL_REQUESTED" : account.status === "OPEN", 409, "La cuenta no admite esta acción");
    if (!reopen) assert(!await tx.order.count({ where: { attentionId: id, status: "AWAITING_WAITER" } }), 409, "Revisa los pedidos por confirmar antes de emitir la precuenta");
    const updated = await tx.attention.updateMany({ where: { id, version }, data: { status: reopen ? "OPEN" : "BILL_REQUESTED", requestedAt: reopen ? null : new Date(), version: { increment: 1 } } });
    assert(updated.count === 1, 409, "La cuenta cambió");
    await tx.auditLog.create({ data: { actorId: actor.id, action: reopen ? "account.reopen" : "account.request", resource: id } });
    await event(tx, reopen ? "account.reopened" : "account.requested", id, `Mesa ${account.table.name}: ${reopen ? "cuenta reabierta" : "solicita la cuenta"}`,
      (await staffIds(tx, ["ADMIN", "CASHIER"])).filter(userId => userId !== actor.id));
    return tx.attention.findUniqueOrThrow({ where: { id } });
  });
}

export const requestBill = (id: string, version: number, actor: Actor) => changeAccount(id, version, false, actor);
export const reopenAccount = (id: string, version: number, actor: Actor) => changeAccount(id, version, true, actor);
