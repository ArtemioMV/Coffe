import { db } from "@restaurant/database";
import { inSchedule } from "./quote";
import { settings } from "@/modules/configuracion/service";
import { cacheDelete, cacheKey, cacheRead, cacheWrite } from "@/lib/cache";
import type { Product } from "@/lib/client";
type CachedCategory = { id: string; name: string; startTime: string | null; endTime: string | null; products: (Product & { recipe: { ingredientId: string; quantity: string }[] })[] };
const menuKey = () => cacheKey("menu", "v2");
export async function menu() {
  const cachedMenu = await cacheRead<CachedCategory[]>(menuKey());
  let metadata = Array.isArray(cachedMenu) ? cachedMenu : undefined;
  if (!metadata) {
    const categories = await db.category.findMany({ where: { active: true }, orderBy: { position: "asc" }, include: { products: { where: { active: true, visibleQR: true }, include: { recipe: true, groups: { orderBy: { position: "asc" }, include: { options: { where: { active: true } } } } }, orderBy: { name: "asc" } } } });
    metadata = categories.map(c => ({ id: c.id, name: c.name, startTime: c.startTime, endTime: c.endTime, products: c.products.map(p => ({ id: p.id, name: p.name, description: p.description, price: p.price.toFixed(2), available: p.available, station: p.station, imageUrl: p.imageUrl, allergens: p.allergens, tags: p.tags, estimatedMinutes: p.estimatedMinutes, recipe: p.recipe.map(r => ({ ingredientId: r.ingredientId, quantity: r.quantity.toFixed(3) })), groups: p.groups.map(g => ({ id: g.id, name: g.name, minimum: g.minimum, maximum: g.maximum, options: g.options.map(o => ({ id: o.id, name: o.name, priceExtra: o.priceExtra.toFixed(2) })) })) })) }));
    await cacheWrite(menuKey(), metadata, 60);
  }
  const [ingredients, stations, config] = await Promise.all([db.ingredient.findMany({ where: { active: true }, select: { id: true, stock: true } }), db.kitchenStation.findMany({ where: { active: true } }), settings()]);
  const stock = new Map(ingredients.map(i => [i.id, i.stock]));
  return metadata.filter(c => inSchedule(c.startTime, c.endTime)).map(c => ({ id: c.id, name: c.name, products: c.products.map(({ recipe, ...p }) => ({ ...p, stationName: stations.find(s => s.code === p.station)?.name || p.station,
    available: p.available && stations.some(s => s.code === p.station) && recipe.every(r => stock.has(r.ingredientId) && (config.data.allowNegativeStock || stock.get(r.ingredientId)!.gte(r.quantity))) })) }));
}
export const invalidateMenu = () => cacheDelete(menuKey());
