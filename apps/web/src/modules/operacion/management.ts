import { db, type Prisma } from "@restaurant/database";
import { z } from "zod";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { invalidateMenu } from "@/modules/catalogo/service";
import { operation } from "./idempotency";

const version = z.number().int().min(0);
export async function reorderCategories(input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede ordenar categorías");
  const data = z.array(z.object({ id: z.cuid(), version })).min(1).max(200).parse(input);
  assert(new Set(data.map(c => c.id)).size === data.length, 422, "Categorías repetidas");
  await serial(async tx => {
    assert(await tx.category.count() === data.length, 409, "Las categorías cambiaron; vuelve a cargarlas");
    for (const [position, category] of data.entries()) {
      assert((await tx.category.updateMany({ where: category, data: { position, version: { increment: 1 } } })).count === 1, 409, "La categoría cambió");
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "category.reorder", resource: JSON.stringify(data.map(c => c.id)) } });
    await event(tx, "category.updated", "catalog", "Orden de categorías actualizado", []);
  });
  await invalidateMenu(); return { ok: true };
}
export async function managementData(actor: Actor) {
  assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "No tienes permiso");
  const [zones, stations, suppliers, purchases, ingredients, preparations, categories, products, users, series] = await Promise.all([
    db.diningZone.findMany({ include: { assignments: true }, orderBy: { position: "asc" } }), db.kitchenStation.findMany(), db.supplier.findMany(),
    db.purchase.findMany({ include: { lines: true, supplier: true }, orderBy: { createdAt: "desc" }, take: 100 }), db.ingredient.findMany(), db.preparationRecipe.findMany(),
    db.category.findMany({ orderBy: { position: "asc" } }), db.product.findMany({ include: { groups: { include: { options: true } }, recipe: true } }),
    db.user.findMany({ select: { id: true, name: true, email: true, role: true, active: true } }), db.documentSeries.findMany()
  ]);
  return { zones, stations, suppliers, purchases, ingredients, preparations, categories, products, users, series };
}

export async function saveMaster(kind: string, input: unknown, actor: Actor, key?: string | null) {
  assert(actor.role === "ADMIN" || (actor.role === "SUPERVISOR" && ["supplier", "preparation", "assignment"].includes(kind)), 403, "No tienes permiso para este cambio");
  const base = z.object({ id: z.cuid().optional(), version: version.default(0) }).passthrough().parse(input);
  const work = async (tx: Prisma.TransactionClient) => {
    let result: unknown;
    if (kind === "station") {
      const data = z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), name: z.string().trim().min(2).max(80), active: z.boolean().default(true) }).parse(input);
      if (base.id) {
        const old = await tx.kitchenStation.findUnique({ where: { id: base.id } });
        assert(old && old.code === data.code, 409, "El código de estación es permanente");
        assert((await tx.kitchenStation.updateMany({ where: { id: base.id, version: base.version }, data: { ...data, version: { increment: 1 } } })).count, 409, "La estación cambió");
        result = await tx.kitchenStation.findUnique({ where: { id: base.id } });
      } else result = await tx.kitchenStation.create({ data });
    } else if (kind === "zone") {
      const data = z.object({ name: z.string().trim().min(1).max(60), position: z.number().int().min(0).default(0), active: z.boolean().default(true) }).parse(input);
      if (base.id) {
        assert((await tx.diningZone.updateMany({ where: { id: base.id, version: base.version }, data: { ...data, version: { increment: 1 } } })).count, 409, "La zona cambió");
        await tx.diningTable.updateMany({ where: { zoneId: base.id }, data: { zone: data.name } });
        result = await tx.diningZone.findUnique({ where: { id: base.id } });
      } else result = await tx.diningZone.create({ data });
    } else if (kind === "assignment") {
      const data = z.object({ zoneId: z.cuid(), userId: z.cuid(), active: z.boolean().default(true) }).parse(input);
      assert(await tx.user.findFirst({ where: { id: data.userId, role: { in: ["WAITER", "SUPERVISOR"] }, active: true } }), 422, "Elige un mozo activo");
      result = data.active ? await tx.zoneAssignment.upsert({ where: { zoneId_userId: { zoneId: data.zoneId, userId: data.userId } }, create: { zoneId: data.zoneId, userId: data.userId }, update: {} }) : await tx.zoneAssignment.deleteMany({ where: { zoneId: data.zoneId, userId: data.userId } });
    } else if (kind === "supplier") {
      const data = z.object({ name: z.string().trim().min(2).max(160), document: z.string().trim().max(20).default(""), contact: z.string().trim().max(300).default(""), active: z.boolean().default(true) }).parse(input);
      if (base.id) {
        assert((await tx.supplier.updateMany({ where: { id: base.id, version: base.version }, data: { ...data, version: { increment: 1 } } })).count, 409, "El proveedor cambió");
        result = await tx.supplier.findUnique({ where: { id: base.id } });
      } else result = await tx.supplier.create({ data });
    } else if (kind === "category") {
      const clock = z.preprocess(v => v === "" ? null : v, z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()).default(null);
      const data = z.object({ name: z.string().trim().min(2).max(80), position: z.number().int().min(0).default(0), active: z.boolean().default(true), startTime: clock, endTime: clock }).parse(input);
      assert(Boolean(data.startTime) === Boolean(data.endTime), 422, "Indica ambas horas o ninguna");
      if (base.id) {
        assert((await tx.category.updateMany({ where: { id: base.id, version: base.version }, data: { ...data, version: { increment: 1 } } })).count, 409, "La categoría cambió");
        result = await tx.category.findUnique({ where: { id: base.id } });
      } else result = await tx.category.create({ data });
    } else if (kind === "preparation") {
      const data = z.object({ preparationId: z.cuid(), version, items: z.array(z.object({ ingredientId: z.cuid(), quantity: z.string().regex(/^\d{1,7}(\.\d{1,3})?$/).refine(v => Number(v) > 0) })).min(1).max(100) }).parse(input);
      assert(new Set(data.items.map(i => i.ingredientId)).size === data.items.length && data.items.every(i => i.ingredientId !== data.preparationId), 422, "Subreceta inválida");
      assert((await tx.ingredient.updateMany({ where: { id: data.preparationId, version: data.version }, data: { isPreparation: true, version: { increment: 1 } } })).count, 409, "El insumo cambió");
      assert(await tx.ingredient.count({ where: { id: { in: data.items.map(i => i.ingredientId) }, active: true } }) === data.items.length, 422, "Insumo no disponible");
      await tx.preparationRecipe.deleteMany({ where: { preparationId: data.preparationId } });
      await tx.preparationRecipe.createMany({ data: data.items.map(i => ({ ...i, preparationId: data.preparationId })) });
      result = { ok: true };
    } else if (kind === "series") {
      // SUNAT: serie de 4 caracteres; boleta empieza con B, factura con F; la nota de crédito usa la
      // letra del comprobante que anula. El ticket interno no va a SUNAT.
      const data = z.object({ type: z.enum(["TICKET", "BOLETA", "FACTURA", "NOTA_CREDITO"]), series: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{2,9}$/, "Serie inválida") })
        .refine(d => d.type !== "BOLETA" || /^B[A-Z0-9]{3}$/.test(d.series), { message: "La serie de boleta tiene 4 caracteres y empieza con B (ej. B001)", path: ["series"] })
        .refine(d => d.type !== "FACTURA" || /^F[A-Z0-9]{3}$/.test(d.series), { message: "La serie de factura tiene 4 caracteres y empieza con F (ej. F001)", path: ["series"] })
        .refine(d => d.type !== "NOTA_CREDITO" || /^[BF][A-Z0-9]{3}$/.test(d.series), { message: "La serie de nota de crédito tiene 4 caracteres y empieza con B (anula boletas) o F (anula facturas), ej. BC01", path: ["series"] })
        .parse(input);
      result = await tx.documentSeries.create({ data });
    } else throw new HttpError(404, "Recurso de administración no reconocido");
    await tx.auditLog.create({ data: { actorId: actor.id, action: `${kind}.save`, resource: base.id || kind } });
    await event(tx, `${kind}.updated`, base.id || kind, "Registro de operación actualizado", []);
    return result;
  };
  const result = key ? await operation(`${kind}.save`, input, key, actor, work) : await serial(work);
  await invalidateMenu();
  return result;
}
