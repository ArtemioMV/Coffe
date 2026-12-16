import { db, type Prisma } from "@restaurant/database";
import { assert } from "@/lib/http";

/** Zonas que se ofrecen al crear o editar una mesa. Se crean, renombran y desactivan solo en Gestión → Zonas. */
export const activeZones = () =>
  db.diningZone.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: [{ position: "asc" }, { name: "asc" }] });

/**
 * Zona registrada para una mesa. El panel solo ofrece zonas existentes; si llega un nombre nuevo por la API
 * (semilla, scripts, pruebas) se registra para que aparezca en Gestión. Una zona desactivada no recibe mesas.
 */
export async function tableZone(tx: Prisma.TransactionClient, name: string) {
  const zone = await tx.diningZone.findUnique({ where: { name } })
    ?? await tx.diningZone.create({ data: { name, position: await tx.diningZone.count() } });
  assert(zone.active, 422, `La zona «${name}» está desactivada. Actívala en Gestión del restaurante → Zonas, estaciones y plano.`);
  return zone;
}
