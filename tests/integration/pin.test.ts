import { describe, expect, it, vi } from "vitest";
import { hash } from "bcryptjs";
import { db } from "@restaurant/database";
import { expectStatus, user } from "./helpers";

// setSessionCookie() escribe la cookie con next/headers, que solo existe dentro de una petición de Next.js.
// Se reemplaza solo esa función; el resto del módulo es el real (la fila de sesión se crea de verdad).
// bcryptjs: compare es el real, pero puede ejecutar un gancho justo después (para simular un cambio de PIN en ese lapso).
const sessions: string[] = [];
let duringCompare: (() => Promise<unknown>) | null = null;
vi.doMock("bcryptjs", async original => {
  const real = await original<typeof import("bcryptjs")>();
  return { ...real, compare: async (value: string, hashed: string) => { console.log("MOCKCOMPARE", Boolean(duringCompare)); const result = await real.compare(value, hashed); const hook = duringCompare; duringCompare = null; if (hook) await hook(); return result; } };
});
vi.doMock("@/modules/identidad/service", async original => ({ ...(await original<object>()), setSessionCookie: async ({ token }: { token: string }) => { sessions.push(token); } }));
const { loginPin, setPin } = await import("@/modules/identidad/staff");
const { login } = await import("@/modules/identidad/service");

async function withPin(role: "WAITER" | "ADMIN", pin = "4821") {
  const u = await user(role);
  const saved = await db.user.update({ where: { id: u.id }, data: { pinHash: await hash(pin, 4) } });
  return { id: saved.id, email: saved.email };
}

describe("ingreso por PIN: protección contra fuerza bruta", () => {
  it("tras 5 fallos seguidos bloquea el PIN aunque luego se acierte, y lo audita", async () => {
    const waiter = await withPin("WAITER");
    for (let i = 0; i < 5; i++) await expectStatus(loginPin({ email: waiter.email, pin: "0000" }), 401);
    await expectStatus(loginPin({ email: waiter.email, pin: "4821" }), 429);
    const saved = await db.user.findUniqueOrThrow({ where: { id: waiter.id } });
    expect(saved.pinLockedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(await db.auditLog.count({ where: { resource: waiter.id, action: "staff.pin.locked" } })).toBe(1);
  });

  it("intentos simultáneos no se escapan del conteo: de 12 a la vez, solo 5 llegan a comparar", async () => {
    const waiter = await withPin("WAITER");
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => loginPin({ email: waiter.email, pin: "0000" })));
    const statuses = results.map(r => (r.status === "rejected" ? (r.reason as { status?: number }).status : 200));
    expect(statuses.filter(s => s === 401)).toHaveLength(5);
    expect(statuses.filter(s => s === 429)).toHaveLength(7);
    await expectStatus(loginPin({ email: waiter.email, pin: "4821" }), 429);
    expect(await db.auditLog.count({ where: { resource: waiter.id, action: "staff.pin.locked" } })).toBe(1);
  });

  it("vencido el bloqueo, un acierto entra y reinicia el contador", async () => {
    const waiter = await withPin("WAITER");
    await expectStatus(loginPin({ email: waiter.email, pin: "0000" }), 401);
    await db.user.update({ where: { id: waiter.id }, data: { pinLockedUntil: new Date(Date.now() - 1000) } });
    await expect(loginPin({ email: waiter.email, pin: "4821" })).resolves.toMatchObject({ id: waiter.id });
    expect(await db.session.count({ where: { userId: waiter.id } })).toBe(1);
    expect(await db.user.findUniqueOrThrow({ where: { id: waiter.id } })).toMatchObject({ pinFailures: 0, pinLockedUntil: null });
  });

  it("el administrador no entra por PIN ni se le puede asignar uno", async () => {
    const admin = await withPin("ADMIN");
    await expectStatus(loginPin({ email: admin.email, pin: "4821" }), 401);
    await expectStatus(setPin(admin.id, { pin: "1234" }, { id: admin.id, role: "ADMIN" } as never), 404);
  });
});

describe("credencial cambiada durante el ingreso: no queda sesión con la credencial revocada", () => {
  it("si administración cambia el PIN mientras se compara el anterior, el ingreso falla y no se crea sesión", async () => {
    const waiter = await withPin("WAITER");
    const admin = await user("ADMIN");
    const before = sessions.length;
    duringCompare = () => setPin(waiter.id, { pin: "9999" }, { id: admin.id, role: "ADMIN" } as never);
    await expectStatus(loginPin({ email: waiter.email, pin: "4821" }), 401);
    expect(await db.session.count({ where: { userId: waiter.id } })).toBe(0);
    expect(sessions.length).toBe(before);
    // El PIN nuevo sí funciona.
    await expect(loginPin({ email: waiter.email, pin: "9999" })).resolves.toMatchObject({ id: waiter.id });
  });

  it("si desactivan la cuenta mientras se compara el PIN, tampoco entra", async () => {
    const waiter = await withPin("WAITER");
    duringCompare = () => db.user.update({ where: { id: waiter.id }, data: { active: false } });
    await expectStatus(loginPin({ email: waiter.email, pin: "4821" }), 401);
    expect(await db.session.count({ where: { userId: waiter.id } })).toBe(0);
  });

  it("lo mismo con la contraseña: si cambia mientras se compara la anterior, no se crea sesión", async () => {
    const waiter = await user("WAITER");
    const saved = await db.user.update({ where: { id: waiter.id }, data: { passwordHash: await hash("clave-anterior-123", 4) } });
    duringCompare = async () => db.user.update({ where: { id: waiter.id }, data: { passwordHash: await hash("clave-nueva-456", 4) } });
    await expectStatus(login({ email: saved.email, password: "clave-anterior-123" }), 401);
    expect(await db.session.count({ where: { userId: waiter.id } })).toBe(0);
  });
});
