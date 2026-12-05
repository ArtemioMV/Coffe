import { describe, expect, it } from "vitest";
import { db } from "@restaurant/database";

// La suite corre con el rol de ejecución (global-setup.ts). Aquí se comprueba lo que ese rol NO puede hacer.
describe("rol de ejecución de PostgreSQL (mínimo privilegio)", () => {
  it("no es la cuenta de migraciones ni superusuario", async () => {
    const [row] = await db.$queryRaw<{ user: string; superuser: boolean }[]>`SELECT current_user AS user, rolsuper AS superuser FROM pg_roles WHERE rolname = current_user`;
    expect(row).toEqual({ user: "restaurant_app", superuser: false });
  });

  it("no puede cambiar el esquema", async () => {
    await expect(db.$executeRawUnsafe('DROP TABLE "Rating"')).rejects.toThrow();
    await expect(db.$executeRawUnsafe('ALTER TABLE "Claim" ADD COLUMN x TEXT')).rejects.toThrow();
    await expect(db.$executeRawUnsafe("CREATE TABLE intrusa (id INT)")).rejects.toThrow();
  });

  it("no toca el historial de migraciones", async () => {
    await expect(db.$queryRawUnsafe('SELECT 1 FROM "_prisma_migrations" LIMIT 1')).rejects.toThrow();
  });

  it("la auditoría es de solo inserción", async () => {
    const log = await db.auditLog.create({ data: { actorId: "qa", action: "qa.permisos", resource: "qa" } });
    await expect(db.auditLog.update({ where: { id: log.id }, data: { action: "alterado" } })).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: log.id } })).rejects.toThrow();
  });
});
