import { db } from "@restaurant/database";
import Redis from "ioredis";
import { inSchedule } from "./quote";
import { settings } from "@/modules/configuracion/service";
import type { Product } from "@/lib/client";
type CachedCategory = { id: string; name: string; startTime: string | null; endTime: string | null; products: (Product & { recipe: { ingredientId: string; quantity: string }[] })[] };
let redis: Redis | undefined;
function cache() {
  if (!process.env.REDIS_CACHE_URL) return undefined;
  if (!redis) {
    redis = new Redis(process.env.REDIS_CACHE_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000, retryStrategy: times => Math.min(times * 500, 10000) });
    redis.on("error", () => {});
  }
  return redis;
}
export async function menu() {
  const key = `${process.env.REDIS_NAMESPACE || "restaurant"}:menu:v2`;
  let metadata: CachedCategory[] | undefined;
  try { const value = await cache()?.get(key); if (value) { const parsed = JSON.parse(value); if (Array.isArray(parsed)) metadata = parsed; } } catch {}
  if (!metadata) {
    const categories = await db.category.findMany({ where: { active: true }, orderBy: { position: "asc" }, include: { products: { where: { active: true, visibleQR: true }, include: { recipe: true, groups: { orderBy: { position: "asc" }, include: { options: { where: { active: true } } } } }, orderBy: { name: "asc" } } } });
    metadata = categories.map(c => ({ id: c.id, name: c.name, startTime: c.startTime, endTime: c.endTime, products: c.products.map(p => ({ id: p.id, name: p.name, description: p.description, price: p.price.toFixed(2), available: p.available, station: p.station, imageUrl: p.imageUrl, allergens: p.allergens, tags: p.tags, estimatedMinutes: p.estimatedMinutes, recipe: p.recipe.map(r => ({ ingredientId: r.ingredientId, quantity: r.quantity.toFixed(3) })), groups: p.groups.map(g => ({ id: g.id, name: g.name, minimum: g.minimum, maximum: g.maximum, options: g.options.map(o => ({ id: o.id, name: o.name, priceExtra: o.priceExtra.toFixed(2) })) })) })) }));
    try { await cache()?.set(key, JSON.stringify(metadata), "EX", 60); } catch {}
  }
  const [ingredients, stations, config] = await Promise.all([db.ingredient.findMany({ where: { active: true }, select: { id: true, stock: true } }), db.kitchenStation.findMany({ where: { active: true } }), settings()]);
  const stock = new Map(ingredients.map(i => [i.id, i.stock]));
  return metadata.filter(c => inSchedule(c.startTime, c.endTime)).map(c => ({ id: c.id, name: c.name, products: c.products.map(({ recipe, ...p }) => ({ ...p, stationName: stations.find(s => s.code === p.station)?.name || p.station,
    available: p.available && stations.some(s => s.code === p.station) && recipe.every(r => stock.has(r.ingredientId) && (config.data.allowNegativeStock || stock.get(r.ingredientId)!.gte(r.quantity))) })) }));
}
export async function invalidateMenu() { try { await cache()?.del(`${process.env.REDIS_NAMESPACE || "restaurant"}:menu:v2`); } catch {} }
