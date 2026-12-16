import { z } from "zod";
import { productInput } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor, requireRole } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { invalidateMenu } from "./service";

/**
 * Ficha avanzada: solo lo que Carta no edita (minutos, alérgenos, características y visibilidad en la carta QR).
 * Nombre, precio, categoría, estación, foto, descripción y publicación se editan únicamente en Carta.
 */
const advancedInput = productInput.pick({ estimatedMinutes: true, allergens: true, tags: true, visibleQR: true }).extend({ version: z.number().int().min(0) });

export async function saveAdvancedProduct(id: string, input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede editar la carta");
  const { version, ...values } = advancedInput.parse(input);
  const result = await serial(async tx => {
    assert((await tx.product.updateMany({ where: { id, version }, data: { ...values, version: { increment: 1 } } })).count, 409, "El producto cambió");
    await tx.auditLog.create({ data: { actorId: actor.id, action: "product.advanced", resource: id } });
    await event(tx, "product.updated", id, "Carta actualizada", []);
    return tx.product.findUniqueOrThrow({ where: { id } });
  });
  await invalidateMenu(); return result;
}

export async function saveModifiers(productId: string, input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede editar opciones");
  const option = z.object({ name: z.string().trim().min(1).max(100), priceExtra: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).default("0.00"), ingredientId: z.cuid().nullable().default(null), quantity: z.string().regex(/^-?\d{1,7}(\.\d{1,3})?$/).nullable().default(null), componentProductId: z.cuid().nullable().default(null) });
  const data = z.object({ version: z.number().int().min(0), groups: z.array(z.object({ name: z.string().trim().min(1).max(100), minimum: z.number().int().min(0).max(20), maximum: z.number().int().min(1).max(20), options: z.array(option).min(1).max(40) })).max(20) }).parse(input);
  assert(data.groups.every(g => g.minimum <= g.maximum && g.maximum <= g.options.length), 422, "Límites de selección inválidos");
  await serial(async tx => {
    assert((await tx.product.updateMany({ where: { id: productId, version: data.version }, data: { version: { increment: 1 } } })).count, 409, "El producto cambió");
    const groups = await tx.modifierGroup.findMany({ where: { productId } });
    await tx.modifierOption.deleteMany({ where: { groupId: { in: groups.map(g => g.id) } } });
    await tx.modifierGroup.deleteMany({ where: { productId } });
    for (const [position, group] of data.groups.entries()) {
      for (const opt of group.options) {
        assert(!opt.ingredientId || await tx.ingredient.findFirst({ where: { id: opt.ingredientId, active: true } }), 422, "Insumo no disponible");
        assert(Boolean(opt.ingredientId) === Boolean(opt.quantity), 422, "Define insumo y ajuste de cantidad juntos");
        assert(!opt.componentProductId || (opt.componentProductId !== productId && await tx.product.findFirst({ where: { id: opt.componentProductId, active: true } })), 422, "Componente de combo inválido");
      }
      await tx.modifierGroup.create({ data: { productId, name: group.name, minimum: group.minimum, maximum: group.maximum, position, options: { create: group.options } } });
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "product.modifiers", resource: productId } });
    await event(tx, "product.options", productId, "Opciones del producto actualizadas", []);
  });
  await invalidateMenu(); return { ok: true };
}

export async function exhaustProduct(id: string, input: unknown, actor: Actor) {
  requireRole(actor, ["ADMIN", "KITCHEN"], "Solo cocina o administración puede marcar agotado");
  const data = z.object({ available: z.boolean() }).parse(input);
  const result = await serial(async tx => {
    await tx.product.update({ where: { id }, data: { available: data.available, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "product.availability", resource: id } });
    await event(tx, "product.availability", id, "Disponibilidad de producto actualizada", []);
    return { ok: true };
  });
  await invalidateMenu(); return result;
}
