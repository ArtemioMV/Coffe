import { z } from "zod";
import { cents, decimal } from "@restaurant/contracts";
import { db, Prisma } from "@restaurant/database";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole, CASH_DESK } from "@/lib/actor";
import { accessibleOrder } from "@/modules/pedidos/service";
import { orderView, viewFor, orderInclude, BILLABLE, paidCents } from "@/modules/pedidos/order-model";
import { assert } from "@/lib/http";
import { event } from "@/modules/notificaciones/service";
import { settings, configuredBusiness } from "@/modules/configuracion/service";
import { accountBalance } from "@/modules/cuentas/balance";

/** Comandas del pedido de la mesa (la primera y las que se le sumaron), en orden. */
async function accountOrders(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, parentId: true, attentionId: true } });
  assert(order, 404, "Pedido no encontrado");
  const rootId = order.parentId ?? order.id;
  return tx.order.findMany({ where: order.attentionId ? { attentionId: order.attentionId } : { OR: [{ id: rootId }, { parentId: rootId }] }, include: orderInclude, orderBy: { number: "asc" } });
}

export async function paymentBalance(orderId: string, actor: Actor) {
  requireRole(actor, CASH_DESK, "Solo caja o administración puede consultar el saldo de cobro");
  return db.$transaction(async tx => {
    const group = await accountOrders(tx, orderId);
    return { due: decimal(accountBalance(group, group[0]?.attention).due) };
  }, { isolationLevel: "RepeatableRead" });
}

/** Datos del ticket/comanda/precuenta. Lo usan la API y la página de impresión (render en servidor). */
export async function ticketData(id: string, actor: Actor) {
  requireRole(actor, ["ADMIN", "SUPERVISOR", "WAITER", "CASHIER", "KITCHEN"], "No tienes permiso para esta operación");
  const order = await accessibleOrder(id, actor, null);
  if (actor.role === "KITCHEN") assert(!["AWAITING_WAITER", "REJECTED", "CANCELLED"].includes(order.status), 403, "Comanda aún no confirmada");
  // Precuenta y ticket son del pedido completo de la mesa: todas sus comandas confirmadas. Cocina solo ve su comanda.
  const group = actor.role === "KITCHEN" ? [] : (await accountOrders(db, id)).filter(o => BILLABLE.includes(o.status));
  const total = group.reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0) - cents(order.attention?.discount.toFixed(2) || "0") + cents(order.attention ? order.attention.tip.add(order.attention.serviceCharge).toFixed(2) : "0");
  const paid = group.reduce((sum, o) => sum + paidCents(o), 0);
  return {
    order: viewFor(order, actor),
    account: actor.role === "KITCHEN" ? null : {
      number: group[0]?.number ?? order.parent?.number ?? order.number,
      orders: group.map(o => orderView(o, true)),
      total: decimal(total),
      paid: decimal(paid)
    },
    business: await configuredBusiness(),
    payments: actor.role === "KITCHEN" ? [] : group.flatMap(o => o.payments).flatMap(p => [{ amount: p.amount.toFixed(2), method: p.method, reference: p.reference, createdAt: p.createdAt }, ...p.refunds.map(r => ({ amount: r.amount.negated().toFixed(2), method: `REEMBOLSO ${p.method}`, reference: r.id, createdAt: r.createdAt }))]),
    fiscal: { enabled: false, message: "Documento interno. No es comprobante de pago electrónico." }
  };
}

/**
 * Cobro sobre el pedido completo de la mesa: el importe se reparte entre sus comandas confirmadas, de la más antigua a la más nueva.
 * Un pedido de una sola comanda se comporta igual que antes. La clave de idempotencia identifica el cobro entero.
 */
export async function payOrder(orderId: string, input: unknown, key: string | null, actor: Actor) {
  requireRole(actor, CASH_DESK, "Solo caja o administración puede registrar pagos");
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  const data = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/), expectedDue: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).optional(), method: z.enum(["EFECTIVO", "TARJETA", "YAPE", "PLIN", "TRANSFERENCIA"]), reference: z.string().trim().max(100).default(""), itemIds: z.array(z.cuid()).max(200).optional() }).parse(input);
  assert(cents(data.amount) > 0, 422, "El importe debe ser positivo");
  assert(data.method === "EFECTIVO" || data.reference.length >= 3, 422, "Indica referencia del cobro conciliado");
  return serial(async tx => {
    const group = await accountOrders(tx, orderId);
    const previous = await tx.payment.findMany({ where: { OR: [{ idempotencyKey: key }, { idempotencyKey: { startsWith: `${key}#` } }] }, orderBy: { createdAt: "asc" } });
    if (previous.length) {
      const ids = new Set(group.map(o => o.id));
      const same = previous.every(p => ids.has(p.orderId) && p.actorId === actor.id && p.method === data.method && p.reference === data.reference)
        && previous.reduce((sum, p) => sum + cents(p.amount.toFixed(2)), 0) === cents(data.amount)
        && JSON.stringify(previous.flatMap(p => Array.isArray(p.allocation) ? p.allocation : []).sort()) === JSON.stringify([...(data.itemIds ?? [])].sort());
      assert(same, 409, "La clave corresponde a otro cobro");
      return previous[0];
    }
    const shift = await tx.cashShift.findFirst({ where: { actorId: actor.id, closedAt: null } });
    assert(shift, 409, "Abre tu turno de caja antes de registrar cobros");
    const { billable, discount: accountDiscount, charges, due: totalDueBefore } = accountBalance(group, group[0].attention);
    assert(billable.length, 409, "Pedido no habilitado para cobro");
    assert(data.expectedDue === undefined || cents(data.expectedDue) === totalDueBefore, 409, `El saldo cambió a S/ ${decimal(totalDueBefore)}. Revisa el importe antes de cobrar.`);
    let discount = accountDiscount;
    const net = new Map(billable.map((order, index) => {
      const gross = cents(order.total.toFixed(2)), cut = Math.min(gross, discount);
      discount -= cut;
      return [order.id, gross - cut + (index === billable.length - 1 ? charges : 0)];
    }));
    const due = (o: (typeof billable)[number]) => net.get(o.id)! - paidCents(o);
    assert(cents(data.amount) <= totalDueBefore, 409, `El cobro excede el saldo de S/ ${decimal(totalDueBefore)}`);
    const fullyPaid = cents(data.amount) === totalDueBefore && !group.some(o => o.status === "AWAITING_WAITER");
    if (data.itemIds) {
      const selected = new Set(data.itemIds);
      assert(selected.size === data.itemIds.length && selected.size > 0, 422, "Selecciona platos distintos");
      const transactions = new Map<string, { net: number; itemIds: string[] }>();
      for (const payment of group.flatMap(o => o.payments)) {
        const transactionId = payment.idempotencyKey.split("#")[0];
        const previous = transactions.get(transactionId) ?? { net: 0, itemIds: [] };
        previous.net += cents(payment.amount.toFixed(2)) - payment.refunds.reduce((sum, r) => sum + cents(r.amount.toFixed(2)), 0);
        if (Array.isArray(payment.allocation)) previous.itemIds.push(...payment.allocation as string[]);
        transactions.set(transactionId, previous);
      }
      const previousIds = [...transactions.values()].filter(t => t.net > 0).flatMap(t => t.itemIds);
      assert(!data.itemIds.some(id => previousIds.includes(id)), 409, "Un plato seleccionado ya fue cobrado");
      const items = billable.flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).sort((a, b) => a.id.localeCompare(b.id));
      const gross = items.reduce((sum, i) => sum + cents(i.price.toFixed(2)) * i.quantity, 0);
      const netTotal = [...net.values()].reduce((sum, value) => sum + value, 0);
      let allocated = 0, selectedTotal = 0;
      for (const [index, item] of items.entries()) {
        const part = index === items.length - 1 ? netTotal - allocated : gross ? Math.floor(netTotal * cents(item.price.toFixed(2)) * item.quantity / gross) : 0;
        allocated += part;
        if (selected.has(item.id)) selectedTotal += part;
      }
      assert(data.itemIds.every(id => items.some(i => i.id === id)) && selectedTotal === cents(data.amount), 422, "El importe no coincide con los platos seleccionados");
    }
    const config = await settings(tx);

    let remaining = cents(data.amount);
    const payments: Prisma.PaymentGetPayload<object>[] = [];
    const customers = new Set<string>();
    for (const order of billable) {
      const part = Math.min(due(order), remaining);
      if (part <= 0) continue;
      const payment = await tx.payment.create({ data: { orderId: order.id, actorId: actor.id, shiftId: shift.id, amount: decimal(part), method: data.method, reference: data.reference, allocation: payments.length === 0 && data.itemIds ? data.itemIds : undefined, idempotencyKey: payments.length ? `${key}#${payments.length + 1}` : key } });
      payments.push(payment);
      if (order.customerId) {
        customers.add(order.customerId);
        // Puntos una sola vez por comanda, al quedar saldada.
        if (part === due(order)) {
          const points = Math.floor(net.get(order.id)! / 100) * config.data.pointsPerSol;
          const prior = await tx.pointEntry.findMany({ where: { orderId: order.id, OR: [{ kind: { startsWith: "EARNED" } }, { kind: { startsWith: "REFUND_" } }] } });
          const earned = prior.reduce((sum, e) => sum + e.points, 0), award = Math.max(0, points - earned);
          if (award || !prior.length) await tx.pointEntry.create({ data: { userId: order.customerId, orderId: order.id, points: award, kind: prior.length ? `EARNED_${payment.id}` : "EARNED" } });
          if (award) await tx.user.update({ where: { id: order.customerId }, data: { points: { increment: award } } });
        }
      }
      remaining -= part;
      if (!remaining) break;
    }
    assert(remaining === 0, 409, "No se pudo asignar el cobro completo a las comandas");
    const root = group[0];
    if (fullyPaid && root.attentionId) await tx.attention.update({ where: { id: root.attentionId }, data: { status: "PAID", paidAt: new Date(), version: { increment: 1 } } });
    const recipients = [...customers];
    // Al saldar el pedido completo, avisamos al mozo de la mesa para que pueda verificar y liberar la atención.
    if (fullyPaid && root.attention?.waiterId && root.attention.waiterId !== actor.id) {
      recipients.push(root.attention.waiterId);
    }
    const tableTag = root.attention?.table.name ? `Mesa ${root.attention.table.name}: ` : "";
    await event(
      tx,
      "payment.confirmed",
      root.id,
      `${tableTag}pago de pedido #${root.number} ${fullyPaid ? "saldado" : "registrado"}`,
      recipients,
      fullyPaid ? "Cuenta pagada por completo." : undefined
    );
    for (const payment of payments) await tx.auditLog.create({ data: { actorId: actor.id, action: "payment.create", resource: payment.id } });
    return payments[0];
  });
}
