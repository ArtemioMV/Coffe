import type { PanelArea } from "@restaurant/contracts";
/** `areas`: secciones del panel que puede abrir (permisos por rol); sin ellas se usan las del rol. */
export type User = { id: string; name: string; email: string; role: "ADMIN" | "SUPERVISOR" | "WAITER" | "KITCHEN" | "CASHIER" | "CUSTOMER"; points: number; areas?: PanelArea[] };
export type Product = { id: string; name: string; description: string; price: string; available: boolean; active?: boolean; categoryId?: string; station: string; stationName?: string; imageUrl?: string; allergens?: string[]; tags?: string[]; estimatedMinutes?: number | null; groups?: { id: string; name: string; minimum: number; maximum: number; options: { id: string; name: string; priceExtra: string }[] }[]; recipe?: { ingredientId: string; quantity: string }[] };
export type Category = { id: string; name: string; products: Product[] };
/** Una comanda. accountId/accountNumber: el pedido de la mesa al que pertenece; round: 1 la primera, 2… las que se sumaron. */
export type Order = { id: string; number: number; accountId: string; accountNumber: number; round: number; tableName: string; attentionId?: string | null; accountStatus?: string; accountVersion?: number; accountDiscount?: string; accountTip?: string; status: string; version: number; total: string; paid: string; rated?: boolean; createdAt: string; guestName: string; notes: string; acknowledgedAt: string | null; items: { id: string; productId: string; name: string; price: string; basePrice?: string; modifiers?: { id: string; name: string; priceExtra: string }[]; quantity: number; notes: string; station: string; status: string; version: number; acknowledgedAt?: string | null }[] };
export type Table = { id: string; name: string; zone: string; seats: number; active: boolean; recentAttentions: { id: string; openedAt: string; closedAt: string; waiter: { name: string } }[]; attentions: { id: string; waiterId: string; status: string; version: number; waiter: { id: string; name: string } }[] };
export type Notice = { id: string; sequence: number; orderId: string | null; title: string; body: string; readAt: string | null; acknowledgedAt: string | null; createdAt: string };
/** Acción del panel: ejecuta, recarga y avisa. `success` = texto del aviso al terminar bien; `false` = sin aviso. */
export type Run = (task: () => Promise<unknown>, success?: string | false) => Promise<void>;
/** Error de la API con el código HTTP, para distinguir sesión vencida (401) de otros fallos. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
/** Evento de ventana para avisar a la cabecera que la sesión cambió (ingreso, salida o vencimiento). */
export const SESSION_EVENT = "restaurant:session";
export const sessionExpired = (error: unknown) => error instanceof ApiError && error.status === 401;
export async function api<T = Record<string, unknown>>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, { ...options, headers: { ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...options.headers }, cache: "no-store" });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new ApiError(result?.error || (response.status === 413 ? "El archivo supera el tamaño permitido" : "No se pudo completar la operación"), response.status);
  }
  return await response.json() as T;
}
export function mutation<T = Record<string, unknown>>(path: string, data: unknown, method = "POST", extra: Record<string, string> = {}) {
  return api<T>(path, { method, body: JSON.stringify(data), headers: extra });
}
export const dateTime = (value: string) => new Date(value).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" });
