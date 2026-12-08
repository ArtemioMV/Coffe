import { db } from "@restaurant/database";
import { currentUser } from "@/modules/identidad/service";
import { failure, assert } from "@/lib/http";
import { watchCatalog, watchStaff } from "@/lib/catalog-watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" };
/** Cada conexión dura como máximo 60 s; al reconectar se vuelve a validar la sesión. */
const MAX_AGE_MS = 60_000;

function startCursor(request: Request) {
  const cursor = Number(request.headers.get("last-event-id") || new URL(request.url).searchParams.get("after") || 0);
  return Number.isSafeInteger(cursor) && cursor > 0 ? cursor : 0;
}

/** Carta pública (anónima): sin consultas propias; recibe los cambios del vigilante compartido. */
async function catalogStream(request: Request) {
  const encoder = new TextEncoder();
  const cursor = startCursor(request);
  let close = () => {};
  let send = (_text: string) => {};
  // Se suscribe antes de abrir el flujo: si se alcanzó el tope, responde 503 en vez de cortar a medias.
  const watch = await watchCatalog(sequence => send(`id: ${sequence}\ndata: {"type":"catalog.changed"}\n\n`));
  const stream = new ReadableStream({
    start(controller) {
      send = (text: string) => { try { controller.enqueue(encoder.encode(text)); } catch { close(); } };
      const heartbeat = setInterval(() => send(": heartbeat\n\n"), 20_000);
      const limit = setTimeout(() => close(), MAX_AGE_MS);
      close = () => { watch.stop(); clearInterval(heartbeat); clearTimeout(limit); try { controller.close(); } catch {} };
      request.signal.addEventListener("abort", () => close(), { once: true });
      // Si la carta cambió mientras el navegador reconectaba, se avisa de inmediato.
      if (cursor && watch.latest > cursor) send(`id: ${watch.latest}\ndata: {"type":"catalog.changed"}\n\n`);
      else send(`id: ${watch.latest}\n: conectado\n\n`);
    },
    cancel() { close(); }
  });
  return new Response(stream, { headers: HEADERS });
}

/**
 * Avisos del personal: cada usuario lee sus propias notificaciones (pocas conexiones, siempre con sesión).
 * El personal recibe además `{"type":"refresh"}` (sin `id`, para no mover el cursor de sus avisos) cuando cambia
 * algo del negocio: su pantalla se actualiza sin aviso ni sonido.
 */
async function staffStream(request: Request, userId: string, staff: boolean) {
  const encoder = new TextEncoder();
  let cursor = startCursor(request);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh = () => {};
  const watch = staff ? await watchStaff(() => refresh()) : undefined;
  const started = Date.now();
  const stream = new ReadableStream({
    async start(controller) {
      refresh = () => { if (!stopped) try { controller.enqueue(encoder.encode(`data: {"type":"refresh"}\n\n`)); } catch {} };
      const stop = () => { stopped = true; watch?.stop(); if (timer) clearTimeout(timer); };
      request.signal.addEventListener("abort", stop, { once: true });
      const tick = async () => {
        if (stopped) { try { controller.close(); } catch {} return; }
        try {
          if (Date.now() - started > MAX_AGE_MS) { stop(); controller.close(); return; }
          const records = await db.notification.findMany({ where: { userId, sequence: { gt: cursor } }, orderBy: { sequence: "asc" }, take: 100 });
          for (const record of records) {
            cursor = record.sequence;
            controller.enqueue(encoder.encode(`id: ${cursor}\ndata: ${JSON.stringify(record)}\n\n`));
          }
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
          timer = setTimeout(tick, 1500);
        } catch { stop(); try { controller.close(); } catch {} }
      };
      await tick();
    },
    cancel() { stopped = true; watch?.stop(); if (timer) clearTimeout(timer); }
  });
  return new Response(stream, { headers: HEADERS });
}

export async function GET(request: Request) {
  try {
    if (new URL(request.url).searchParams.get("catalog") === "1") return await catalogStream(request);
    const user = await currentUser();
    assert(user, 401, "Inicia sesión");
    return await staffStream(request, user.id, user.role !== "CUSTOMER");
  } catch (e) { return failure(e); }
}
