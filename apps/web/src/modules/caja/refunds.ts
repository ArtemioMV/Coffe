import { z } from "zod";
import { cents } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { operation } from "@/modules/operacion/idempotency";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";

export async function refundPayment(paymentId: string, input: unknown, key: string | null, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "El reembolso requiere autorización de supervisión");
  const data = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/), reason: z.string().trim().min(5).max(300), reduceCharge: z.boolean().default(true) }).parse(input);
  assert(cents(data.amount) > 0, 422, "El importe debe ser positivo");
  return operation("payment.refund", { paymentId, ...data }, key, actor, async tx => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { refunds: true, order: { include: { payments: { include: { refunds: true } } } } } });
    assert(payment, 404, "Pago no encontrado");
    const already = payment.refunds.reduce((sum, r) => sum + cents(r.amount.toFixed(2)), 0);
    assert(already + cents(data.amount) <= cents(payment.amount.toFixed(2)), 409, "El reembolso excede el pago pendiente de devolución");
    const shift = await tx.cashShift.findFirst({ where: { actorId: actor.id, closedAt: null } });
    assert(shift, 409, "Abre un turno para registrar la devolución");
    const refund = await tx.refund.create({ data: { paymentId, actorId: actor.id, shiftId: shift.id, amount: data.amount, reason: data.reason } });
    if (payment.order.attentionId) {
      const account = await tx.attention.findUniqueOrThrow({ where: { id: payment.order.attentionId } });
      await tx.attention.update({ where: { id: account.id }, data: { ...(data.reduceCharge ? { discount: { increment: data.amount } } : account.closedAt ? { paidAt: null } : { status: "BILL_REQUESTED", paidAt: null }), version: { increment: 1 } } });
      if (data.reduceCharge) await refreshAccountCharges(tx, account.id);
    }
    if (payment.order.customerId) {
      const entries = await tx.pointEntry.findMany({ where: { orderId: payment.orderId, kind: { startsWith: "EARNED" } } });
      const earned = entries.reduce((sum, entry) => sum + entry.points, 0);
      if (earned > 0) {
        const originalPaid = payment.order.payments.reduce((sum, p) => sum + cents(p.amount.toFixed(2)), 0);
        const previousRefunds = payment.order.payments.flatMap(p => p.refunds);
        const refunded = previousRefunds.reduce((sum, r) => sum + cents(r.amount.toFixed(2)), 0) + cents(data.amount);
        const reversed = previousRefunds.reduce((sum, r) => sum + r.pointsReversed, 0);
        const desired = Math.max(0, Math.floor(earned * refunded / originalPaid) - reversed);
        const customer = await tx.user.findUniqueOrThrow({ where: { id: payment.order.customerId } });
        const points = Math.min(customer.points, desired);
        await tx.user.update({ where: { id: customer.id }, data: { points: { decrement: points } } });
        await tx.pointEntry.create({ data: { userId: customer.id, orderId: payment.orderId, points: -points, kind: `REFUND_${refund.id}` } });
        await tx.refund.update({ where: { id: refund.id }, data: { pointsReversed: points } });
        if (points < desired) await tx.operationalAlert.create({ data: { id: `points_${refund.id}`, kind: "POINTS_ALREADY_REDEEMED", detail: { orderId: payment.orderId, pendingPoints: desired - points } } });
      }
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "payment.refund", resource: refund.id } });
    await event(tx, "payment.refunded", payment.orderId, "Reembolso registrado con autorización", payment.order.customerId ? [payment.order.customerId] : [], data.reason);
    return { id: refund.id, paymentId, amount: data.amount };
  });
}
