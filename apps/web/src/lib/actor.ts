import type { Role } from "@restaurant/database";
import { HttpError } from "./http";

export type Actor = { id: string; role: Role };

/** Caja: emitir y consultar comprobantes, cobrar, consultar DNI/RUC. */
export const CASH_DESK = ["ADMIN", "CASHIER"] as const satisfies readonly Role[];

/** Corta con 403 si el rol de quien actúa no está entre los permitidos (además, cada servicio valida la propiedad del recurso). */
export function requireRole(actor: Actor, roles: readonly Role[], message = "No tienes permiso") {
  if (!roles.includes(actor.role)) throw new HttpError(403, message);
}
