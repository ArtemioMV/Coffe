import { z } from "zod";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";

export async function saveTableLayout(input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede editar el plano");
  const data = z.array(z.object({ id: z.cuid(), version: z.number().int().min(0), x: z.number().int().min(0).max(2000), y: z.number().int().min(0).max(2000), zoneId: z.cuid().nullable(), type: z.enum(["SALON", "PARA_LLEVAR", "DELIVERY"]) })).max(300).parse(input);
  assert(new Set(data.map(t => t.id)).size === data.length, 422, "Hay mesas repetidas");
  return serial(async tx => {
    for (const table of data) {
      const zone = table.zoneId ? await tx.diningZone.findUnique({ where: { id: table.zoneId } }) : null;
      assert(!table.zoneId || zone?.active, 422, "Zona no disponible");
      assert((await tx.diningTable.updateMany({ where: { id: table.id, version: table.version }, data: { x: table.x, y: table.y, type: table.type, zoneId: table.zoneId, ...(zone ? { zone: zone.name } : {}), version: { increment: 1 } } })).count, 409, "Una mesa cambió. Vuelve a cargar el plano.");
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "tables.layout", resource: "layout" } });
    await event(tx, "tables.layout", "layout", "Plano de mesas actualizado", []);
    return { ok: true };
  });
}
