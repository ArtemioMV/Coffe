import { db } from "@restaurant/database";
import { assert } from "@/lib/http";
import { MENU_CHANNEL, STAFF_CHANNEL } from "@/modules/notificaciones/service";

/**
 * Vigila un canal de avisos (filas de `Notification` con un `userId` que no es una persona).
 * Una sola consulta cada 3 s por proceso y canal, compartida por todas las conexiones, y solo mientras haya alguien
 * conectado. Antes cada conexión consultaba PostgreSQL cada 1,5 s: muchas pestañas abiertas degradaban
 * carta, pedidos y caja.
 */
export const MAX_PUBLIC_STREAMS = 400;
const POLL_MS = 3000;

type Listener = (sequence: number) => void;

function channelWatch(channel: string, limit: number, full: string) {
  const listeners = new Set<Listener>();
  let latest = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const current = async () => (await db.notification.aggregate({ where: { userId: channel }, _max: { sequence: true } }))._max.sequence ?? 0;

  async function poll() {
    try {
      const sequence = await current();
      if (sequence <= latest) return;
      latest = sequence;
      for (const listener of listeners) listener(sequence);
    } catch { /* La próxima vuelta lo intenta de nuevo; los navegadores además recargan cada 15 s. */ }
  }

  return {
    /** Suscribe una conexión. Devuelve la última secuencia conocida y la función para darse de baja. */
    async watch(listener: Listener) {
      assert(listeners.size < limit, 503, full);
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
    },
    size: () => listeners.size
  };
}

const catalog = channelWatch(MENU_CHANNEL, MAX_PUBLIC_STREAMS, "Hay demasiadas conexiones abiertas. La carta se actualizará al recargar.");
/** Cualquier cambio de negocio: refresca los paneles del personal sin aviso ni sonido. El personal está limitado por sesión. */
const staff = channelWatch(STAFF_CHANNEL, Number.MAX_SAFE_INTEGER, "");

export const watchCatalog = catalog.watch;
export const watchStaff = staff.watch;

/** Solo para pruebas. */
export const catalogWatchers = catalog.size;
