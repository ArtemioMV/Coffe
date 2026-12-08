import { z } from "zod";
export { settingsInput, type RestaurantSettings } from "./settings";
export { claimDeadline, holidayList, CLAIM_BUSINESS_DAYS } from "./claims";
export { BOLETA_ID_THRESHOLD_CENTS, customerProblem, validDni, validRuc } from "./fiscal";
export { PAYMENT_METHODS, type PaymentMethod } from "./payments";
export { ADJUSTABLE_AREAS, PANEL_AREAS, ROLE_AREAS, allowedAreas, roleRestrictionsInput, type AdjustableRole, type PanelArea, type RoleName, type RoleRestrictions } from "./permissions";
export { SLIDE_TONES, homeContentInput, slideInput, type HomeContent, type SlideContent } from "./home";

export const orderInput = z.object({
  accountSession: z.string().min(32).max(100).optional(),
  tableToken: z.string().min(16).max(150),
  guestName: z.string().trim().max(80).default(""),
  notes: z.string().trim().max(500).default(""),
  items: z.array(z.object({ productId: z.string().cuid(), quantity: z.number().int().min(1).max(30), expectedPrice: z.string().regex(/^\d+(\.\d{1,2})?$/), notes: z.string().trim().max(200).default(""), optionIds: z.array(z.string().cuid()).max(40).default([]) })).min(1).max(50)
});
export const transitionInput = z.object({ action: z.enum(["confirm", "reject", "prepare", "ready", "acknowledge", "deliver", "cancel"]), version: z.number().int().min(0), reason: z.string().trim().max(500).default("") });
export const productInput = z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(1000).default(""), price: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/), categoryId: z.string().cuid(), station: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), active: z.boolean().default(true), available: z.boolean().default(true), imageUrl: z.string().max(500).refine(v => !v || /^\/(?!\/)/.test(v) || /^https:\/\//.test(v), "Usa una imagen local o HTTPS").default(""), estimatedMinutes: z.number().int().min(1).max(240).nullable().default(null), allergens: z.array(z.string().trim().min(1).max(60)).max(30).default([]), tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]), visibleQR: z.boolean().default(true) });
export const tableInput = z.object({ name: z.string().trim().min(1).max(40), zone: z.string().trim().min(1).max(60), seats: z.number().int().min(1).max(50), active: z.boolean().default(true) });
export const feedbackInput = z.object({ message: z.string().trim().min(10).max(4000), contact: z.union([z.email(), z.literal("")]).default("") });
export const claimInput = z.object({ kind: z.enum(["RECLAMO", "QUEJA"]), name: z.string().trim().min(3).max(150), document: z.string().trim().min(5).max(20), email: z.email(), phone: z.string().trim().max(30).default(""), address: z.string().trim().min(5).max(300), representative: z.string().trim().max(300).default(""), service: z.string().trim().min(3).max(1000), amount: z.union([z.string().regex(/^\d{1,8}(\.\d{1,2})?$/), z.literal("")]).default(""), detail: z.string().trim().min(10).max(4000), request: z.string().trim().min(5).max(4000) });

export const statusLabels: Record<string, string> = { AWAITING_WAITER: "Por confirmar", PENDING: "Confirmado", PREPARING: "En preparación", READY: "Listo para recoger", DELIVERED: "Entregado", REJECTED: "Rechazado", CANCELLED: "Cancelado" };
export const money = (value: number | string) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(Number(value));

/**
 * Edición parcial (PATCH) sin efectos de los valores por defecto.
 * En Zod 4, `schema.partial()` sigue aplicando `.default()`: un PATCH con solo `{ description }`
 * devolvería también `available: true`, `active: true`, `imageUrl: ""`… y pisaría lo guardado.
 * Esta función valida con el esquema parcial y conserva solo las claves que llegaron en el cuerpo.
 */
export function parsePatch<T extends z.ZodObject>(schema: T, raw: unknown): Partial<z.infer<T>> {
  const parsed = schema.partial().parse(raw) as Record<string, unknown>;
  const sent = raw && typeof raw === "object" ? new Set(Object.keys(raw)) : new Set<string>();
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => sent.has(key))) as Partial<z.infer<T>>;
}

export function cents(value: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error("Importe inválido");
  const [whole, fraction = ""] = value.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("Importe fuera de rango");
  return result;
}
export const decimal = (value: number) => (value / 100).toFixed(2);

export const rolesForAction: Record<string, string[]> = {
  confirm: ["ADMIN", "SUPERVISOR", "WAITER"], reject: ["ADMIN", "SUPERVISOR", "WAITER"],
  prepare: ["ADMIN", "KITCHEN"], ready: ["ADMIN", "KITCHEN"],
  acknowledge: ["ADMIN", "SUPERVISOR", "WAITER"], deliver: ["ADMIN", "SUPERVISOR", "WAITER"], cancel: ["ADMIN", "SUPERVISOR"]
};
const transitions: Record<string, Record<string, string>> = {
  AWAITING_WAITER: { confirm: "PENDING", reject: "REJECTED", cancel: "CANCELLED" },
  PENDING: { prepare: "PREPARING", cancel: "CANCELLED" },
  PREPARING: { ready: "READY", cancel: "CANCELLED" },
  READY: { acknowledge: "READY", deliver: "DELIVERED", cancel: "CANCELLED" }
};
export function nextStatus(status: string, action: string, role: string): string {
  if (!rolesForAction[action]?.includes(role)) throw new Error("No tienes permiso para esta acción");
  const next = transitions[status]?.[action];
  if (!next) throw new Error("Transición no permitida");
  return next;
}
