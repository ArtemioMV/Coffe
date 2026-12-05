import { Prisma } from "@restaurant/database";
import { z } from "zod";
import { assert } from "@/lib/http";
import type { Actor } from "@/lib/actor";
import { operation } from "@/modules/operacion/idempotency";
import { moveStock } from "./operations";
import { event } from "@/modules/notificaciones/service";
export async function physicalCount(input: unknown, key: string | null, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "No tienes permiso para ajustar el conteo");
  const data = z.object({ ingredientId: z.cuid(), version: z.number().int().min(0), counted: z.string().regex(/^\d{1,7}(\.\d{1,3})?$/), reason: z.string().trim().min(5).max(300) }).parse(input);
  return operation("inventory.count", data, key, actor, async tx => {
    const ingredient = await tx.ingredient.findUnique({ where: { id: data.ingredientId } });
    assert(ingredient?.active && ingredient.version === data.version, 409, "El insumo no está disponible o cambió. Repite el conteo actualizado.");
    const difference = new Prisma.Decimal(data.counted).sub(ingredient.stock);
    if (!difference.isZero()) await moveStock(tx, { ingredientId: ingredient.id, quantity: difference, kind: "CONTEO", reason: data.reason, actorId: actor.id, referenceId: key! });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "inventory.count", resource: JSON.stringify({ id: ingredient.id, before: ingredient.stock.toFixed(3), counted: data.counted, reason: data.reason }) } });
    await event(tx, "inventory.count", ingredient.id, "Conteo físico registrado", []);
    return { id: ingredient.id, difference: difference.toFixed(3), counted: data.counted };
  });
}
