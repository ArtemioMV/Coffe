import { db } from "@restaurant/database";
import { z } from "zod";
import { ADJUSTABLE_AREAS, allowedAreas, roleRestrictionsInput, type AdjustableRole, type PanelArea, type RoleName, type RoleRestrictions } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { requireRole, type Actor } from "@/lib/actor";
import { cacheDelete, cacheKey, cacheRead, cacheWrite } from "@/lib/cache";
import { event } from "@/modules/notificaciones/service";

type Stored = { version: number; data: RoleRestrictions };
const permissionsKey = () => cacheKey("permissions", "v1");

/** Permisos vigentes. Se consultan en cada ruta con sección: van en caché (5 min) y se borran al guardar. */
export async function roleRestrictions(): Promise<Stored> {
  const cached = await cacheRead<Stored>(permissionsKey());
  if (cached) return cached;
  const row = await db.rolePermissions.findUnique({ where: { id: 1 } });
  // Un dato guardado que ya no cumple el esquema (p. ej. una sección retirada) vuelve a los permisos completos.
  const parsed = roleRestrictionsInput.safeParse(row?.data ?? {});
  const value = { version: row?.version ?? 0, data: parsed.success ? parsed.data : roleRestrictionsInput.parse({}) };
  await cacheWrite(permissionsKey(), value, 300);
  return value;
}

export const areasFor = async (role: RoleName) => allowedAreas(role, (await roleRestrictions()).data);

/** ¿Administración quitó esta sección a este rol? Sin nada quitado, todo sigue como siempre (sin consultar). */
export async function areaRemoved(role: RoleName, area: PanelArea) {
  if (!(role in ADJUSTABLE_AREAS)) return false;
  const removed: readonly PanelArea[] = (await roleRestrictions()).data[role as AdjustableRole];
  return removed.includes(area);
}

/** Usuario para el navegador con las secciones que puede abrir (el menú del panel sale de aquí). */
export async function withAreas<T extends { role: RoleName }>(user: T | null) {
  return user && { ...user, areas: await areasFor(user.role) };
}

export async function saveRoleRestrictions(input: unknown, actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración cambia los permisos");
  const data = z.object({ version: z.number().int().min(0), data: roleRestrictionsInput }).parse(input);
  const saved = await serial(async tx => {
    const previous = await tx.rolePermissions.findUnique({ where: { id: 1 } });
    assert((previous?.version ?? 0) === data.version, 409, "Otra sesión cambió los permisos. Vuelve a abrir esta sección antes de guardar.");
    const row = await tx.rolePermissions.upsert({ where: { id: 1 }, create: { id: 1, version: 1, data: data.data }, update: { data: data.data, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "permissions.save", resource: "roles", detail: data.data } });
    await event(tx, "permissions.updated", "roles", "Permisos por rol actualizados", []);
    return { version: row.version, data: data.data };
  });
  await cacheDelete(permissionsKey());
  return saved;
}

/**
 * Sección del panel a la que pertenece una ruta de la API, solo para las rutas exclusivas de una sección que se
 * puede quitar (ver ADJUSTABLE_AREAS). `requireUser` la compara con los permisos del rol: quitar una sección la
 * bloquea en el servidor, no solo en el menú. Las rutas compartidas (pedidos, mesas, cuentas) devuelven null.
 * `scope`: «api» para /api/v1/…, «operations» para /api/v1/operations/….
 */
export function apiArea(scope: "api" | "operations", parts: string[]): PanelArea | null {
  const [first = "", , third] = parts;
  if (scope === "api") {
    if (first === "reports") return "reports";
    if (first === "inventory") return "inventory";
    if (first === "cash" || first === "caja") return "cash";
    if (first === "orders" && (third === "payments" || third === "payment-balance")) return "cash";
    return null;
  }
  if (first === "reports" || first === "reports.csv") return "reports";
  if (first === "count") return "inventory";
  if (["finance", "document-series", "lookup", "payments", "documents", "accounts"].includes(first)) return "cash";
  // `printers/available` lo usa cualquier pantalla con impresión (cocina, mozo, caja): no es exclusiva de Gestión.
  if (first === "printers" && parts[1] === "available") return null;
  if (["metadata", "purchases", "production", "staff", "layout", "settings", "diagnostics", "outbox", "audit", "master", "printers", "print-jobs"].includes(first)) return "operations";
  return null;
}
