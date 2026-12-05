import { type Prisma } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";

export function inSchedule(start: string | null, end: string | null, date = new Date()) {
  if (!start || !end || start === end) return true;
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export async function quoteItems(tx: Prisma.TransactionClient, input: { productId: string; quantity: number; expectedPrice: string; notes: string; optionIds?: string[] }[], publicMenu: boolean) {
  const products = await tx.product.findMany({ where: { id: { in: input.map(i => i.productId) } }, include: { category: true, recipe: true, groups: { include: { options: true } } } });
  const items = [];
  for (const line of input) {
    const product = products.find(p => p.id === line.productId);
    assert(product?.active && product.available && product.category.active && (!publicMenu || product.visibleQR) && inSchedule(product.category.startTime, product.category.endTime), 409, "Un plato ya no está disponible");
    assert(await tx.kitchenStation.findFirst({ where: { code: product.station, active: true } }), 409, "La estación del plato está desactivada");
    assert(cents(line.expectedPrice) === cents(product.price.toFixed(2)), 409, `Cambió el precio de ${product.name}. Actualiza la carta.`);
    const ids = line.optionIds ?? [];
    assert(new Set(ids).size === ids.length, 422, "Hay opciones repetidas");
    const selected = product.groups.flatMap(g => g.options).filter(o => ids.includes(o.id) && o.active);
    assert(selected.length === ids.length, 422, "Opción no disponible para este plato");
    for (const group of product.groups) {
      const count = selected.filter(o => o.groupId === group.id).length;
      assert(count >= group.minimum && count <= group.maximum, 422, `Selecciona entre ${group.minimum} y ${group.maximum} opciones de ${group.name}`);
    }
    const quantities = new Map(product.recipe.map(r => [r.ingredientId, r.quantity]));
    for (const option of selected) {
      if (option.ingredientId && option.quantity) quantities.set(option.ingredientId, (quantities.get(option.ingredientId) ?? product.price.mul(0)).add(option.quantity));
      if (option.componentProductId) {
        const component = await tx.product.findUnique({ where: { id: option.componentProductId }, include: { recipe: true } });
        assert(component?.active && component.available, 409, "Una opción del combo ya no está disponible");
        for (const recipe of component.recipe) quantities.set(recipe.ingredientId, (quantities.get(recipe.ingredientId) ?? product.price.mul(0)).add(recipe.quantity));
      }
    }
    const recipes = [...quantities].map(([ingredientId, amount]) => ({ ingredientId, quantity: amount.toFixed(3) }));
    assert(recipes.every(r => Number(r.quantity) >= 0), 422, "El modificador deja una receta inválida");
    const ingredients = await tx.ingredient.findMany({ where: { id: { in: recipes.map(r => r.ingredientId) }, active: true } });
    assert(ingredients.length === recipes.length, 409, "Un insumo de la receta está desactivado");
    const cost = recipes.reduce((sum, r) => sum.add(ingredients.find(i => i.id === r.ingredientId)!.averageCost.mul(r.quantity)), product.price.mul(0));
    const price = cents(product.price.toFixed(2)) + selected.reduce((sum, o) => sum + cents(o.priceExtra.toFixed(2)), 0);
    items.push({ productId: product.id, name: product.name, price: decimal(price), quantity: line.quantity, notes: line.notes, station: product.station, cost,
      modifiers: selected.map(o => ({ id: o.id, name: o.name, priceExtra: o.priceExtra.toFixed(2) })), recipeSnapshot: { version: 1, items: recipes } });
  }
  return items;
}
