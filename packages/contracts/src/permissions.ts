import { z } from "zod";

/** Secciones del panel. */
export const PANEL_AREAS = ["orders", "cash", "tables", "catalog", "inventory", "operations", "feedback", "social", "users", "reports", "profile"] as const;
export type PanelArea = (typeof PANEL_AREAS)[number];
export type RoleName = "ADMIN" | "SUPERVISOR" | "WAITER" | "KITCHEN" | "CASHIER" | "CUSTOMER";

/**
 * Secciones de cada rol, en el orden del menú (la primera es la que abre el panel).
 * Es el máximo que el sistema permite a cada rol: los permisos administrables solo pueden quitar, nunca ampliar.
 */
export const ROLE_AREAS: Record<RoleName, readonly PanelArea[]> = {
  ADMIN: ["orders", "cash", "tables", "catalog", "inventory", "operations", "feedback", "social", "users", "reports", "profile"],
  SUPERVISOR: ["orders", "cash", "tables", "inventory", "reports", "operations", "profile"],
  WAITER: ["orders", "tables", "profile"],
  KITCHEN: ["orders", "inventory", "profile"],
  CASHIER: ["cash", "orders", "tables", "reports", "profile"],
  CUSTOMER: ["orders", "profile"]
};

/**
 * Lo que administración puede quitar a cada rol. Solo secciones cuyas rutas del servidor son exclusivas
 * (ver `apiArea` en la web): así quitar una sección la bloquea de verdad y no solo la oculta del menú.
 * Pedidos, mesas y perfil no se pueden quitar: son el trabajo principal del rol y otras pantallas los usan.
 */
export const ADJUSTABLE_AREAS = {
  SUPERVISOR: ["cash", "inventory", "reports", "operations"],
  KITCHEN: ["inventory"],
  CASHIER: ["reports"]
} as const satisfies Partial<Record<RoleName, readonly PanelArea[]>>;
export type AdjustableRole = keyof typeof ADJUSTABLE_AREAS;

/** Secciones quitadas por rol (lo que no aparece queda permitido; una sección nueva nace permitida). */
export const roleRestrictionsInput = z.object({
  SUPERVISOR: z.array(z.enum(ADJUSTABLE_AREAS.SUPERVISOR)).max(10).default([]),
  KITCHEN: z.array(z.enum(ADJUSTABLE_AREAS.KITCHEN)).max(10).default([]),
  CASHIER: z.array(z.enum(ADJUSTABLE_AREAS.CASHIER)).max(10).default([])
});
export type RoleRestrictions = z.infer<typeof roleRestrictionsInput>;

/** Secciones que ve un rol con las restricciones vigentes. ADMIN y CLIENTE no se restringen. */
export function allowedAreas(role: RoleName, restrictions: RoleRestrictions): PanelArea[] {
  const removed: readonly PanelArea[] = role in restrictions ? restrictions[role as AdjustableRole] : [];
  return ROLE_AREAS[role].filter(area => !removed.includes(area));
}
