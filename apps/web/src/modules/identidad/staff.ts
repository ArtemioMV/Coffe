import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { safeUser, session } from "./service";

export async function loginPin(input: unknown) {
  const data = z.object({ email: z.email().transform(v => v.toLowerCase()), pin: z.string().regex(/^\d{4,6}$/) }).parse(input);
  const user = await db.user.findUnique({ where: { email: data.email } });
  const valid = await compare(data.pin, user?.pinHash || "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYH.jhSu7mMbn5W4KNc9UGcGfk5vPf2a");
  assert(user?.active && user.role !== "CUSTOMER" && valid, 401, "Correo o PIN inválidos");
  await session(user.id); return safeUser(user);
}
export async function setPin(id: string, input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede asignar PIN de personal");
  const { pin } = z.object({ pin: z.string().regex(/^\d{4,6}$/) }).parse(input);
  const pinHash = await hash(pin, 12);
  return serial(async tx => {
    assert(await tx.user.findFirst({ where: { id, active: true, role: { not: "CUSTOMER" } } }), 404, "Personal no encontrado");
    await tx.user.update({ where: { id }, data: { pinHash } });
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
