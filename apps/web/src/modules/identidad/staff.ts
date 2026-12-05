import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { safeUser, session } from "./service";

/** Fallos de PIN seguidos antes de bloquear y duración del bloqueo. */
export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MS = 15 * 60_000;

/**
 * Ingreso rápido por PIN para el personal de turno. El PIN es corto (4–6 dígitos), así que:
 * - no vale para ADMIN (entra con contraseña), y
 * - tras 5 fallos seguidos la cuenta bloquea el PIN 15 minutos, venga de la IP que venga.
 */
export async function loginPin(input: unknown) {
  const data = z.object({ email: z.email().transform(v => v.toLowerCase()), pin: z.string().regex(/^\d{4,6}$/) }).parse(input);
  const user = await db.user.findUnique({ where: { email: data.email } });
  const locked = Boolean(user?.pinLockedUntil && user.pinLockedUntil > new Date());
  // Se compara siempre (también si no existe o está bloqueada) para no revelar nada por el tiempo de respuesta.
  const valid = await compare(data.pin, user?.pinHash || "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYH.jhSu7mMbn5W4KNc9UGcGfk5vPf2a");
  const allowed = Boolean(user?.active && user.pinHash && !["CUSTOMER", "ADMIN"].includes(user.role));
  assert(!(allowed && locked), 429, "PIN bloqueado por intentos fallidos. Espera 15 minutos o ingresa con tu contraseña.");
  if (user && allowed && !valid) {
    const failures = user.pinFailures + 1;
    const lock = failures >= PIN_MAX_FAILURES;
    await db.user.update({ where: { id: user.id }, data: lock ? { pinFailures: 0, pinLockedUntil: new Date(Date.now() + PIN_LOCK_MS) } : { pinFailures: failures } });
    if (lock) await db.auditLog.create({ data: { actorId: user.id, action: "staff.pin.locked", resource: user.id, detail: { failures } } });
  }
  assert(user && allowed && valid, 401, "Correo o PIN inválidos");
  if (user.pinFailures || user.pinLockedUntil) await db.user.update({ where: { id: user.id }, data: { pinFailures: 0, pinLockedUntil: null } });
  await session(user.id); return safeUser(user);
}
export async function setPin(id: string, input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede asignar PIN de personal");
  const { pin } = z.object({ pin: z.string().regex(/^\d{4,6}$/) }).parse(input);
  const pinHash = await hash(pin, 12);
  return serial(async tx => {
    // ADMIN no usa PIN: su cuenta controla todo el sistema y un PIN corto no la protege bien.
    assert(await tx.user.findFirst({ where: { id, active: true, role: { notIn: ["CUSTOMER", "ADMIN"] } } }), 404, "Personal no encontrado (el administrador ingresa con contraseña)");
    await tx.user.update({ where: { id }, data: { pinHash, pinFailures: 0, pinLockedUntil: null } });
    await tx.session.deleteMany({ where: { userId: id } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "staff.pin", resource: id } });
    return { ok: true };
  });
}
export async function createStaff(input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede crear personal");
  const data = z.object({ name: z.string().trim().min(2).max(120), email: z.email().transform(v => v.toLowerCase()), password: z.string().min(10).max(100), role: z.enum(["SUPERVISOR", "WAITER", "KITCHEN", "CASHIER", "ADMIN"]) }).parse(input);
  const passwordHash = await hash(data.password, 12);
  return serial(async tx => {
    const user = await tx.user.create({ data: { name: data.name, email: data.email, role: data.role, passwordHash } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "staff.create", resource: user.id } });
    return safeUser(user);
  });
}
