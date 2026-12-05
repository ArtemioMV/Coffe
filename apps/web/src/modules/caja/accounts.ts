import { z } from "zod";
import { cents, decimal } from "@restaurant/contracts";
import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";
import { activeRedemptions } from "./redemptions";
import { paidCents } from "@/modules/pedidos/order-model";

export async function setDiscount(id: string, input: unknown, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "El descuento requiere autorización de supervisión");
  const data = z.object({ version: z.number().int().min(0), amount: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/), reason: z.string().trim().min(5).max(300) }).parse(input);
  return serial(async tx => {
    const account = await tx.attention.findUnique({ where: { id }, include: { orders: { include: { payments: { include: { refunds: true } } } } } });
    assert(account, 404, "Cuenta no encontrada");
    assert(!account.closedAt && account.status !== "PAID" && account.version === data.version, 409, "La cuenta cambió o ya está pagada");
    assert(account.orders.every(o => paidCents(o) === 0 && o.status !== "AWAITING_WAITER"), 409, "Resuelve las solicitudes y los pagos antes del descuento");
    const total = account.orders.filter(o => !["CANCELLED", "REJECTED"].includes(o.status)).reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0);
    assert(cents(data.amount) <= total, 422, "El descuento excede el consumo");
    const protectedDiscount = (await activeRedemptions(tx, id)).reduce((sum, e) => sum + e.discountCents, 0);
    assert(cents(data.amount) >= protectedDiscount, 409, "El descuento incluye puntos canjeados y no puede reducirse por debajo de ese beneficio.");
    const result = await tx.attention.updateMany({ where: { id, version: data.version }, data: { discount: data.amount, discountReason: data.reason, version: { increment: 1 } } });
    assert(result.count === 1, 409, "La cuenta cambió");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "account.discount", resource: JSON.stringify({ id, before: account.discount.toFixed(2), after: data.amount, reason: data.reason }) } });
    await event(tx, "account.discount", id, "Descuento autorizado en la cuenta", [account.waiterId].filter(u => u !== actor.id), data.reason);
    await refreshAccountCharges(tx, id);
    return { id, discount: data.amount };
  });
}

export async function splitAccount(id: string, input: unknown, actor: Actor) {
  assert(["ADMIN", "CASHIER", "SUPERVISOR"].includes(actor.role), 403, "No tienes permiso para dividir cuentas");
  const data = z.object({ groups: z.array(z.object({ name: z.string().trim().min(1).max(60), itemIds: z.array(z.cuid()).min(1).max(200) })).min(1).max(30) }).parse(input);
  const account = await db.attention.findUnique({ where: { id }, include: { orders: { orderBy: { number: "asc" }, include: { items: true, payments: { include: { refunds: true } } } } } });
  assert(account && !account.closedAt, 404, "Cuenta no encontrada");
  assert(account.orders.every(o => o.status !== "AWAITING_WAITER" && paidCents(o) === 0), 409, "Divide la cuenta sin pagos vigentes y tras confirmar los pedidos");
  const items = account.orders.flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).sort((a, b) => a.id.localeCompare(b.id));
  const ids = data.groups.flatMap(g => g.itemIds);
  assert(ids.length === items.length && new Set(ids).size === ids.length && ids.every(id => items.some(i => i.id === id)), 422, "Asigna cada plato una sola vez");
  const gross = items.reduce((sum, i) => sum + cents(i.price.toFixed(2)) * i.quantity, 0);
  const net = gross - cents(account.discount.toFixed(2)) + cents(account.tip.add(account.serviceCharge).toFixed(2));
  let assigned = 0;
  const shares = new Map(items.map((item, index) => {
    const part = index === items.length - 1 ? net - assigned : gross ? Math.floor(net * cents(item.price.toFixed(2)) * item.quantity / gross) : 0;
    assigned += part; return [item.id, part];
  }));
  return { groups: data.groups.map((g, index) => {
    const amount = g.itemIds.reduce((sum, id) => sum + shares.get(id)!, 0);
    return { ...g, amount: decimal(amount) };
  }), total: decimal(net) };
}
