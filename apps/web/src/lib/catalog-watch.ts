import { db } from "@restaurant/database";
import { assert } from "@/lib/http";

/**
 * Cambios de la carta para visitantes anónimos (canal público de avisos).
 * Una sola consulta cada 3 s por proceso, compartida por todas las conexiones, y solo mientras haya alguien
 * conectado. Antes cada conexión consultaba PostgreSQL cada 1,5 s: muchas pestañas abiertas degradaban
 * carta, pedidos y caja.
 */
export const MAX_PUBLIC_STREAMS = 400;
const POLL_MS = 3000;

type Listener = (sequence: number) => void;
const listeners = new Set<Listener>();
let latest = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const current = async () => (await db.notification.aggregate({ where: { userId: "public:menu" }, _max: { sequence: true } }))._max.sequence ?? 0;

async function poll() {
  try {
    const sequence = await current();
    if (sequence <= latest) return;
    latest = sequence;
    for (const listener of listeners) listener(sequence);
  } catch { /* La próxima vuelta lo intenta de nuevo; los navegadores además recargan la carta cada 15 s. */ }
}

/** Suscribe una conexión. Devuelve la última secuencia conocida y la función para darse de baja. */
export async function watchCatalog(listener: Listener) {
  assert(listeners.size < MAX_PUBLIC_STREAMS, 503, "Hay demasiadas conexiones abiertas. La carta se actualizará al recargar.");
  if (!timer) {
    latest = Math.max(latest, await current());
    timer ??= setInterval(() => void poll(), POLL_MS);
  }
  listeners.add(listener);
  return {
    latest,
    stop() {
      listeners.delete(listener);
      if (!listeners.size && timer) { clearInterval(timer); timer = undefined; }
    }
  };
}

/** Solo para pruebas. */
export const catalogWatchers = () => listeners.size;
