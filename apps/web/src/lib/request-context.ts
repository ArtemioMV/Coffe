import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { PanelArea } from "@restaurant/contracts";

/** `area`: sección del panel de la ruta en curso; `requireUser` la compara con los permisos del rol. */
export const requestContext = new AsyncLocalStorage<{ id: string; actorId?: string; area?: PanelArea | null }>();
export async function withRequest(request: Request, work: () => Promise<Response>) {
  const context = { id: randomUUID(), actorId: undefined as string | undefined };
  return requestContext.run(context, async () => {
    const started = Date.now(), response = await work();
    response.headers.set("X-Request-ID", context.id);
    if (process.env.RESTAURANT_E2E !== "true") console.info(JSON.stringify({ event: "http_request", requestId: context.id, userId: context.actorId, method: request.method, resource: new URL(request.url).pathname.split("/").slice(0, 4).join("/"), status: response.status, durationMs: Date.now() - started }));
    return response;
  });
}

/** Marca la sección de la ruta en curso (la decide `apiArea`). */
export function setRequestArea(area: PanelArea | null) {
  const context = requestContext.getStore();
  if (context) context.area = area;
}
