import { db } from "@restaurant/database";
import Redis from "ioredis";
let cache: Redis | undefined, queue: Redis | undefined;
export async function readiness() {
  const database = await db.$queryRaw`SELECT 1`.then(() => "ok", () => "unavailable");
  async function ping(kind: "cache" | "queue", url: string | undefined) {
    if (!url) return "disabled";
    let client = kind === "cache" ? cache : queue;
    if (!client || client.status === "end") {
      client = new Redis(url, { connectTimeout: 1000, commandTimeout: 1500, maxRetriesPerRequest: 1, retryStrategy: times => times < 3 ? 300 : null });
      client.on("error", () => {});
      if (kind === "cache") cache = client; else queue = client;
    }
    try { await client.ping(); return "ok"; } catch { return "unavailable"; }
  }
  const [cacheState, queueState] = await Promise.all([ping("cache", process.env.REDIS_CACHE_URL), ping("queue", process.env.REDIS_QUEUE_URL)]);
  const ready = database === "ok" && cacheState !== "unavailable" && queueState !== "unavailable";
  return { ready, database, redis: { cache: cacheState, queue: queueState }, status: ready ? "ready" : "degraded" };
}
