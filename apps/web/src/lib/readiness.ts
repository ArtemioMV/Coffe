import { db } from "@restaurant/database";
import Redis from "ioredis";
let redis: Redis | undefined;
/** Salud de la base y del Redis único (caché, límites y cola del worker). Sin `REDIS_URL`: «disabled», no cuenta como fallo. */
export async function readiness() {
  const database = await db.$queryRaw`SELECT 1`.then(() => "ok", () => "unavailable");
  async function ping(url: string | undefined) {
    if (!url) return "disabled";
    if (!redis || redis.status === "end") {
      redis = new Redis(url, { connectTimeout: 1000, commandTimeout: 1500, maxRetriesPerRequest: 1, retryStrategy: times => times < 3 ? 300 : null });
      redis.on("error", () => {});
    }
    try { await redis.ping(); return "ok"; } catch { return "unavailable"; }
  }
  const redisState = await ping(process.env.REDIS_URL);
  const ready = database === "ok" && redisState !== "unavailable";
  return { ready, database, redis: redisState, status: ready ? "ready" : "degraded" };
}
