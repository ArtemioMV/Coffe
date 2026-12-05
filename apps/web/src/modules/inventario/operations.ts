import { z } from "zod";
import { Prisma } from "@restaurant/database";
import { assert } from "@/lib/http";
import { type Actor } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";
import { operation } from "@/modules/operacion/idempotency";
import { settings } from "@/modules/configuracion/service";

const quantity = z.string().regex(/^\d{1,7}(\.\d{1,3})?$/).refine(v => new Prisma.Decimal(v).gt(0), "La cantidad debe ser positiva");
const cost = z.string().regex(/^\d{1,7}(\.\d{1,4})?$/);
const manage = (actor: Actor) => assert(["ADMIN", "SUPERVISOR"].includes(actor.role), 403, "No tienes permiso para modificar inventario");

export async function moveStock(tx: Prisma.TransactionClient, data: { ingredientId: string; quantity: Prisma.Decimal; kind: string; reason: string; actorId: string; referenceId: string; cost?: Prisma.Decimal }) {
  const current = await tx.ingredient.findUnique({ where: { id: data.ingredientId } });
  assert(current?.active, 404, "Insumo no disponible");
  const balance = current.stock.add(data.quantity);
  assert(balance.gte(0) || (await settings(tx)).data.allowNegativeStock, 409, `Stock insuficiente de ${current.name}`);
  const nextCost = data.quantity.gt(0) && data.cost ? current.stock.lte(0) ? data.cost : current.stock.mul(current.averageCost).add(data.quantity.mul(data.cost)).div(balance).toDecimalPlaces(4) : current.averageCost;
  const updated = await tx.ingredient.updateMany({ where: { id: current.id, version: current.version }, data: { stock: balance, averageCost: nextCost, version: { increment: 1 } } });
  assert(updated.count === 1, 409, "El insumo cambió");
  await tx.stockMovement.create({ data: { ...data, balance, cost: data.cost ?? current.averageCost } });
  if (data.quantity.lt(0) && balance.lte(current.minimum)) {
    await event(tx, "stock.low", current.id, "Stock bajo mínimo", await staffIds(tx, ["ADMIN"]), `${current.name} (${balance.toFixed(2)} ${current.unit})`);
  }
}

export async function createPurchase(input: unknown, key: string | null, actor: Actor) {
  manage(actor);
  const data = z.object({ supplierId: z.cuid(), lines: z.array(z.object({ ingredientId: z.cuid(), quantity, unitCost: cost })).min(1).max(100) }).parse(input);
  assert(new Set(data.lines.map(i => i.ingredientId)).size === data.lines.length, 422, "Agrupa los insumos repetidos");
  return operation("purchase.create", data, key, actor, async tx => {
    assert(await tx.supplier.findFirst({ where: { id: data.supplierId, active: true } }), 404, "Proveedor no disponible");
    assert(await tx.ingredient.count({ where: { id: { in: data.lines.map(i => i.ingredientId) }, active: true } }) === data.lines.length, 404, "Insumo no disponible");
    const result = await tx.purchase.create({ data: { supplierId: data.supplierId, lines: { create: data.lines } }, include: { lines: true } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "purchase.create", resource: result.id } });
    await event(tx, "purchase.created", result.id, "Compra registrada", []);
    return result;
  });
}

export async function receivePurchase(id: string, input: unknown, key: string | null, actor: Actor) {
  manage(actor);
  const data = z.object({ version: z.number().int().min(0), lines: z.array(z.object({ id: z.cuid(), quantity })).min(1).max(100) }).parse(input);
  assert(new Set(data.lines.map(i => i.id)).size === data.lines.length, 422, "Hay líneas repetidas");
  return operation("purchase.receive", { id, ...data }, key, actor, async tx => {
    const purchase = await tx.purchase.findUnique({ where: { id }, include: { lines: true } });
    assert(purchase, 404, "Compra no encontrada");
    assert(purchase.version === data.version && ["DRAFT", "SENT", "PARTIAL"].includes(purchase.status), 409, "La compra cambió o ya está recibida");
    const lines = data.lines.map(received => {
      const line = purchase.lines.find(l => l.id === received.id);
      assert(line && line.received.add(received.quantity).lte(line.quantity), 422, "La recepción excede lo pendiente");
      return { line, amount: new Prisma.Decimal(received.quantity) };
    }).sort((a, b) => a.line.ingredientId.localeCompare(b.line.ingredientId));
    for (const { line, amount } of lines) {
      await moveStock(tx, { ingredientId: line.ingredientId, quantity: amount, cost: line.unitCost, kind: "COMPRA", reason: "Recepción de compra", actorId: actor.id, referenceId: id });
      await tx.purchaseLine.update({ where: { id: line.id }, data: { received: { increment: amount } } });
    }
    const updatedLines = await tx.purchaseLine.findMany({ where: { purchaseId: id } });
    await tx.purchase.update({ where: { id }, data: { status: updatedLines.every(l => l.received.eq(l.quantity)) ? "RECEIVED" : "PARTIAL", version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "purchase.receive", resource: id } });
    await event(tx, "inventory.received", id, "Compra recibida: inventario actualizado", await staffIds(tx, ["ADMIN"]));
    return tx.purchase.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  });
}

export async function produce(input: unknown, key: string | null, actor: Actor) {
  manage(actor);
  const data = z.object({ preparationId: z.cuid(), quantity, reason: z.string().trim().min(5).max(300) }).parse(input);
  return operation("production", data, key, actor, async tx => {
    const preparation = await tx.ingredient.findUnique({ where: { id: data.preparationId } });
    assert(preparation?.active && preparation.isPreparation, 404, "Preparación no disponible");
    const recipe = await tx.preparationRecipe.findMany({ where: { preparationId: preparation.id }, orderBy: { ingredientId: "asc" } });
    assert(recipe.length && recipe.every(r => r.ingredientId !== preparation.id), 422, "Define una subreceta válida");
    let totalCost = new Prisma.Decimal(0);
    const output = new Prisma.Decimal(data.quantity);
    for (const item of recipe) {
      const ingredient = await tx.ingredient.findUniqueOrThrow({ where: { id: item.ingredientId } });
      const amount = item.quantity.mul(output);
      totalCost = totalCost.add(amount.mul(ingredient.averageCost));
      await moveStock(tx, { ingredientId: ingredient.id, quantity: amount.negated(), kind: "PRODUCCION_SALIDA", reason: data.reason, actorId: actor.id, referenceId: key! });
    }
    await moveStock(tx, { ingredientId: preparation.id, quantity: output, cost: totalCost.div(output), kind: "PRODUCCION_ENTRADA", reason: data.reason, actorId: actor.id, referenceId: key! });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "production.create", resource: preparation.id } });
    await event(tx, "inventory.produced", preparation.id, "Lote de preparación registrado", []);
    return { preparationId: preparation.id, quantity: data.quantity, totalCost: totalCost.toFixed(4) };
  });
}
