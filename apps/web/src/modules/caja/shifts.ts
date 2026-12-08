import { z } from "zod";
import { db, type Prisma } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";

const amount = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/);
export const methods = ["EFECTIVO", "TARJETA", "YAPE", "PLIN", "TRANSFERENCIA"] as const;
const netAmount = z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/);
const signedCents = (value: string) => value.startsWith("-") ? -cents(value.slice(1)) : cents(value);
const countedInput = z.object({ EFECTIVO: amount.default("0.00"), TARJETA: netAmount.default("0.00"), YAPE: netAmount.default("0.00"), PLIN: netAmount.default("0.00"), TRANSFERENCIA: netAmount.default("0.00") });
const expectedInput = z.partialRecord(z.enum(methods), netAmount);
const authorize = (actor: Actor) => requireRole(actor, ["ADMIN", "SUPERVISOR", "CASHIER"], "No tienes permiso para gestionar turnos");

async function shiftExpected(tx: Prisma.TransactionClient, shift: { id: string; opening: Prisma.Decimal }) {
  const [payments, refunds] = await Promise.all([
    tx.payment.groupBy({ by: ["method"], where: { shiftId: shift.id }, _sum: { amount: true } }),
    tx.refund.findMany({ where: { shiftId: shift.id }, select: { amount: true, payment: { select: { method: true } } } })
  ]);
  const totals = new Map<string, number>(methods.map(method => [method, method === "EFECTIVO" ? cents(shift.opening.toFixed(2)) : 0]));
  for (const { method, _sum } of payments) totals.set(method, (totals.get(method) ?? 0) + cents(_sum.amount?.toFixed(2) ?? "0"));
  for (const { amount, payment } of refunds) totals.set(payment.method, (totals.get(payment.method) ?? 0) - cents(amount.toFixed(2)));
  return Object.fromEntries(methods.map(method => [method, decimal(totals.get(method) ?? 0)]));
}

export async function currentShift(actor: Actor) {
  authorize(actor);
  return db.$transaction(async tx => {
    const shift = await tx.cashShift.findFirst({ where: { actorId: actor.id, closedAt: null }, omit: { idempotencyKey: true } });
    return shift && { ...shift, expected: await shiftExpected(tx, shift) };
  }, { isolationLevel: "RepeatableRead" });
}

export async function shiftHistory(actor: Actor, page: number) {
  authorize(actor);
  const pageSize = 8;
  const where = { actorId: actor.id, closedAt: { not: null } };
  const [total, rows] = await db.$transaction([
    db.cashShift.count({ where }),
    db.cashShift.findMany({ where, orderBy: [{ closedAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      select: { id: true, opening: true, openedAt: true, closedAt: true, expected: true, counted: true, difference: true } })
  ], { isolationLevel: "RepeatableRead" });
  return { total, pageSize, shifts: rows.map(row => {
    const snapshot = expectedInput.safeParse(row.difference);
    const recorded = snapshot.success && methods.some(method => snapshot.data[method] !== undefined);
    const outcome = !recorded ? "UNAVAILABLE" : methods.some(method => signedCents(snapshot.data[method] ?? "0") !== 0) ? "DIFFERENCE" : "BALANCED";
    return { ...row, outcome };
  }) };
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
  const data = z.object({ version: z.number().int().min(0), counted: countedInput, expected: expectedInput.optional() }).parse(input);
  return serial(async tx => {
    const shift = await tx.cashShift.findUnique({ where: { id } });
    assert(shift && shift.actorId === actor.id, 404, "Turno no encontrado");
    assert(!shift.closedAt && shift.version === data.version, 409, "El turno cambió o ya está cerrado");
    const expected = await shiftExpected(tx, shift);
    const preview = data.expected;
    assert(!preview || methods.every(method => signedCents(preview[method] ?? "0") === signedCents(expected[method])), 409, "Los movimientos del turno cambiaron. Revisa el nuevo importe esperado antes de cerrar.");
    const difference = Object.fromEntries(methods.map(method => [method, decimal(signedCents(data.counted[method]) - signedCents(expected[method]))]));
    const closedAt = new Date();
    const updated = await tx.cashShift.updateMany({ where: { id, closedAt: null, version: data.version }, data: { closedAt, expected, counted: data.counted, difference, version: { increment: 1 } } });
    assert(updated.count === 1, 409, "El turno cambió");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "shift.close", resource: id } });
    await event(tx, "shift.close", id, "Turno de caja cerrado con arqueo", []);
    return { id, opening: shift.opening, openedAt: shift.openedAt, closedAt, expected, counted: data.counted, difference, outcome: methods.some(method => signedCents(difference[method]) !== 0) ? "DIFFERENCE" : "BALANCED" };
  });
}
