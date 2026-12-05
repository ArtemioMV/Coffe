import { expect, it } from "vitest";
import { db } from "@restaurant/database";
import { firstAdmin } from "../../packages/database/scripts/bootstrap-admin.mjs";
import { user } from "./helpers";

it("el alta inicial rechaza una segunda cuenta y conserva el administrador existente", async () => {
  const admin = await user("ADMIN");
  const email = `${admin.id}@it.test`;
  await expect(firstAdmin(db, { name: "QA inicial", email, password: "prueba-temporal-larga" })).rejects.toThrow("Ya existe una cuenta de administración");
  expect(await db.user.findUnique({ where: { email } })).toBeNull();
  expect(await db.user.findUnique({ where: { id: admin.id } })).toMatchObject({ role: "ADMIN", active: true });
});
