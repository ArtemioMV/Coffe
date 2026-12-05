import { z } from "zod";
import { db } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";

const amount = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/);
export const methods = ["EFECTIVO", "TARJETA", "YAPE", "PLIN", "TRANSFERENCIA"] as const;
const countedInput = z.object(Object.fromEntries(methods.map(method => [method, amount.default("0.00")])) as Record<typeof methods[number], z.ZodDefault<typeof amount>>);
const authorize = (actor: Actor) => assert(["ADMIN", "SUPERVISOR", "CASHIER"].includes(actor.role), 403, "No tienes permiso para gestionar turnos");

export async function currentShift(actor: Actor) {
  authorize(actor);
  return db.cashShift.findFirst({ where: { actorId: actor.id, closedAt: null }, omit: { idempotencyKey: true } });
}

export async function openShift(input: unknown, key: string | null, actor: Actor) {
  authorize(actor);
  const data = z.object({ opening: amount }).parse(input);
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  return serial(async tx => {
    const previous = await tx.cashShift.findUnique({ where: { idempotencyKey: key } });
    if (previous) {
      assert(previous.actorId === actor.id && cents(previous.opening.toFixed(2)) === cents(data.opening), 409, "La clave corresponde a otra apertura");
      const { idempotencyKey: _, ...view } = previous;
      return view;
    }
    assert(!await tx.cashShift.findFirst({ where: { actorId: actor.id, closedAt: null } }), 409, "Ya tienes un turno abierto");
    const shift = await tx.cashShift.create({ data: { actorId: actor.id, opening: data.opening, idempotencyKey: key } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "shift.open", resource: shift.id } });
    await event(tx, "shift.open", shift.id, "Turno de caja abierto", []);
    const { idempotencyKey: _, ...view } = shift;
    return view;
  });
}

export async function closeShift(id: string, input: unknown, actor: Actor) {
  authorize(actor);
  const data = z.object({ version: z.number().int().min(0), counted: countedInput }).parse(input);
  return serial(async tx => {
    const shift = await tx.cashShift.findUnique({ where: { id }, include: { payments: true } });
    const refunds = await tx.refund.findMany({ where: { shiftId: id }, include: { payment: true } });
    assert(shift && shift.actorId === actor.id, 404, "Turno no encontrado");
    assert(!shift.closedAt && shift.version === data.version, 409, "El turno cambió o ya está cerrado");
    const expected: Record<string, string> = {}, difference: Record<string, string> = {};
    for (const method of methods) {
      const sum = shift.payments.filter(p => p.method === method).reduce((total, p) => total + cents(p.amount.toFixed(2)), method === "EFECTIVO" ? cents(shift.opening.toFixed(2)) : 0) - refunds.filter(r => r.payment.method === method).reduce((s, r) => s + cents(r.amount.toFixed(2)), 0);
      expected[method] = decimal(sum);
      difference[method] = decimal(cents(data.counted[method]) - sum);
    }
    const updated = await tx.cashShift.updateMany({ where: { id, closedAt: null, version: data.version }, data: { closedAt: new Date(), expected, counted: data.counted, difference, version: { increment: 1 } } });
    assert(updated.count === 1, 409, "El turno cambió");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "shift.close", resource: id } });
    await event(tx, "shift.close", id, "Turno de caja cerrado con arqueo", []);
    return { id, expected, counted: data.counted, difference };
  });
}
