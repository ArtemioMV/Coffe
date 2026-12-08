import Redis from "ioredis";

let client: Redis | undefined;

/**
 * Conexión compartida a Redis para caché y límites de solicitudes (una por proceso).
 * Sin `REDIS_CACHE_URL` devuelve `undefined` y todo sigue funcionando sin caché.
 */
export function cacheClient() {
  if (!process.env.REDIS_CACHE_URL) return undefined;
  if (!client) {
    client = new Redis(process.env.REDIS_CACHE_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000, retryStrategy: times => Math.min(times * 500, 10000) });
    client.on("error", () => {});
  }
  return client;
}

/** Clave con el espacio de nombres del proyecto: `restaurant:menu:v2`. */
export const cacheKey = (...parts: string[]) => [process.env.REDIS_NAMESPACE || "restaurant", ...parts].join(":");

/** Lee una entrada JSON; si Redis falla o no está, responde `undefined` (la caché nunca rompe una consulta). */
export async function cacheRead<T>(key: string): Promise<T | undefined> {
  try {
    const value = await cacheClient()?.get(key);
    return value ? JSON.parse(value) as T : undefined;
  } catch { return undefined; }
}

/** Guarda una entrada JSON con caducidad (toda clave de caché lleva TTL: comparte instancia con la cola). */
export async function cacheWrite(key: string, value: unknown, seconds: number) {
  try { await cacheClient()?.set(key, JSON.stringify(value), "EX", seconds); } catch { /* sin caché */ }
}

export async function cacheDelete(key: string) {
  try { await cacheClient()?.del(key); } catch { /* sin caché */ }
}
