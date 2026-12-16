import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { saveAdvancedProduct } from "@/modules/catalogo/advanced";
import { product, user, expectStatus } from "./helpers";

afterAll(() => db.$disconnect());

// Cada dato de un plato se edita en un solo lugar: nombre, precio, categoría, estación, foto, descripción y
// publicación en Carta; minutos, alérgenos, características y visibilidad QR en Catálogo avanzado.
it("la ficha avanzada solo cambia sus propios campos y no pisa lo que se edita en Carta", async () => {
  const admin = await user("ADMIN");
  const created = await product("18.50");
  await db.product.update({ where: { id: created.id }, data: { imageUrl: "/fotos/plato.webp", available: false } });
  const before = await db.product.findUniqueOrThrow({ where: { id: created.id } });

  await saveAdvancedProduct(created.id, { version: before.version, estimatedMinutes: 25, allergens: ["Lácteos"], tags: ["Picante"], visibleQR: false }, admin);
  const after = await db.product.findUniqueOrThrow({ where: { id: created.id } });

  expect({ minutes: after.estimatedMinutes, allergens: after.allergens, tags: after.tags, visibleQR: after.visibleQR })
    .toEqual({ minutes: 25, allergens: ["Lácteos"], tags: ["Picante"], visibleQR: false });
  expect({ name: after.name, price: after.price.toFixed(2), categoryId: after.categoryId, station: after.station, imageUrl: after.imageUrl, description: after.description, active: after.active, available: after.available })
    .toEqual({ name: before.name, price: "18.50", categoryId: before.categoryId, station: before.station, imageUrl: "/fotos/plato.webp", description: before.description, active: before.active, available: false });
  expect(after.version).toBe(before.version + 1);
});

it("la ficha avanzada rechaza una versión vieja (otro la guardó antes)", async () => {
  const admin = await user("ADMIN");
  const created = await product("10.00");
  const { version } = await db.product.findUniqueOrThrow({ where: { id: created.id } });
  await saveAdvancedProduct(created.id, { version, estimatedMinutes: 10, allergens: [], tags: [], visibleQR: true }, admin);
  await expectStatus(saveAdvancedProduct(created.id, { version, estimatedMinutes: 12, allergens: [], tags: [], visibleQR: true }, admin), 409);
});
