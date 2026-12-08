import { db, Prisma } from "@restaurant/database";
import { settings } from "@/modules/configuracion/service";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { accountBalance } from "./balance";
import { type Actor, requireRole } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";

export async function accountView(id: string, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER", "CASHIER"]);
  const account = await db.attention.findUnique({ where: { id }, include: { table: true, orders: { include: { payments: { include: { refunds: true } } } } } });
  assert(account && (actor.role !== "WAITER" || account.waiterId === actor.id), 404, "Cuenta no encontrada");
  const documents = ["ADMIN", "CASHIER", "SUPERVISOR"].includes(actor.role)
    ? await db.issuedDocument.findMany({ where: { attentionId: id, type: { not: "NOTA_CREDITO" } }, orderBy: { createdAt: "asc" },
        select: { id: true, type: true, series: true, number: true, status: true, environment: true, creditNotes: { where: { status: "ISSUED" }, select: { id: true } } } })
    : [];
  const { consumption, discount, total, paid, due } = accountBalance(account.orders, account);
  // IGV incluido en precios (tasa de Configuración), informativo para caja. Igual que el comprobante: grava solo la
  // venta (consumo − descuento); el recargo de servicio y la propina no forman parte de la base.
  const { data: config } = await settings();
  const sale = Math.max(consumption - discount, 0);
  const base = new Prisma.Decimal(decimal(sale)).div(new Prisma.Decimal(1).add(config.taxRate)).toDecimalPlaces(2);
  return { id: account.id, status: account.status, version: account.version, tableName: account.table.name,
    total: decimal(total), paid: decimal(paid),
    // Desglose para la pantalla de caja.
    consumption: decimal(consumption), discount: decimal(discount), discountReason: account.discountReason,
    serviceCharge: account.serviceCharge.toFixed(2), tip: account.tip.toFixed(2), due: decimal(due),
    taxRate: config.taxRate, taxableBase: base.toFixed(2), tax: new Prisma.Decimal(decimal(sale)).sub(base).toFixed(2),
    requestedAt: account.requestedAt, openedAt: account.openedAt,
    documents: documents.map(({ creditNotes, ...d }) => ({ ...d, annulled: creditNotes.length > 0 })),
    payments: account.orders.flatMap(o => o.payments).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(p => ({ id: p.id, amount: p.amount.toFixed(2), method: p.method, reference: p.reference, createdAt: p.createdAt, refunded: decimal(p.refunds.reduce((s, r) => s + cents(r.amount.toFixed(2)), 0)) })) };
}

async function changeAccount(id: string, version: number, reopen: boolean, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER"], "Solo el mozo o supervisión puede cambiar la cuenta");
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
