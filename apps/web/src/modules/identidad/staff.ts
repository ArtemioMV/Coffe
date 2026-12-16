import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@restaurant/database";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { issueSession, safeUser, setSessionCookie } from "./service";

/** Fallos de PIN seguidos antes de bloquear y duración del bloqueo. */
export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MS = 15 * 60_000;

async function lockPin(id: string, pinHash: string | null) {
  const now = new Date();
  await db.$transaction(async tx => {
    const locked = await tx.user.updateMany({
      where: { id, active: true, pinHash, pinFailures: { gte: PIN_MAX_FAILURES }, OR: [{ pinLockedUntil: null }, { pinLockedUntil: { lte: now } }] },
      data: { pinFailures: 0, pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MS) }
    });
    if (locked.count) {
      await tx.auditLog.create({ data: { actorId: id, action: "staff.pin.locked", resource: id, detail: { failures: PIN_MAX_FAILURES } } });
    }
  });
}

/**
 * Ingreso rápido por PIN para el personal de turno. El PIN es corto (4–6 dígitos), así que:
 * - no vale para ADMIN (entra con contraseña), y
 * - tras 5 fallos seguidos la cuenta bloquea el PIN 15 minutos, venga de la IP que venga.
 */
export async function loginPin(input: unknown) {
  const data = z.object({ email: z.email().transform(v => v.toLowerCase()), pin: z.string().regex(/^\d{4,6}$/) }).parse(input);
  const user = await db.user.findUnique({ where: { email: data.email } });
  const allowed = Boolean(user?.active && user.pinHash && !["CUSTOMER", "ADMIN"].includes(user.role));
  // Cada intento reserva su lugar en el contador ANTES de comparar, en una sola sentencia (UPDATE … SET n = n + 1 WHERE n < 5).
  // Así los intentos simultáneos no se pisan: el sexto, aunque llegue a la vez, ya no encuentra lugar y recibe 429.
  let failures = 0;
  if (user && allowed) {
    const now = new Date();
    const reserved = await db.user.updateMany({ where: { id: user.id, active: true, pinHash: user.pinHash, pinFailures: { lt: PIN_MAX_FAILURES }, OR: [{ pinLockedUntil: null }, { pinLockedUntil: { lte: now } }] }, data: { pinFailures: { increment: 1 } } });
    if (!reserved.count) {
      // Si el intento que llenó el contador no llegó a fijar el bloqueo (p. ej. se cayó el proceso), se fija aquí.
      await lockPin(user.id, user.pinHash);
      await compare(data.pin, DUMMY_HASH);
      throw new HttpError(429, "PIN bloqueado por intentos fallidos. Espera 15 minutos o ingresa con tu contraseña.");
    }
    failures = (await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { pinFailures: true } })).pinFailures;
  }
  // Se compara siempre (también si la cuenta no existe) para no revelar nada por el tiempo de respuesta.
  const valid = await compare(data.pin, user?.pinHash || DUMMY_HASH);
  if (user && allowed && !valid && failures >= PIN_MAX_FAILURES) {
    // Solo el intento que llena el contador aplica el bloqueo y lo audita (updateMany condicionado: uno gana).
    await lockPin(user.id, user.pinHash);
  }
  assert(user && allowed && valid, 401, "Correo o PIN inválidos");
  // La comparación se hizo con el PIN leído al inicio. Si administración lo cambió (o desactivó la cuenta) mientras
  // tanto, setPin ya borró las sesiones: no se debe crear una nueva con el PIN revocado. Se vuelve a leer dentro de
  // la misma transacción serializable que crea la sesión; si setPin se cruza, una de las dos se reintenta y la
  // relectura ve el cambio. La cookie se escribe solo después del commit.
  const issued = await serial(async tx => {
    const fresh = await tx.user.findUnique({ where: { id: user.id }, select: { active: true, role: true, pinHash: true } });
    assert(fresh?.active && fresh.pinHash === user.pinHash && !["CUSTOMER", "ADMIN"].includes(fresh.role), 401, "Correo o PIN inválidos");
    await tx.user.update({ where: { id: user.id }, data: { pinFailures: 0, pinLockedUntil: null } });
    return issueSession(tx, user.id);
  });
  await setSessionCookie(issued);
  return safeUser(user);
}
/** Hash de relleno para comparar con el mismo costo cuando no hay PIN real que comparar. */
const DUMMY_HASH = "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYH.jhSu7mMbn5W4KNc9UGcGfk5vPf2a";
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
