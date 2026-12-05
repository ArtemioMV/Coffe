import { db, type Prisma } from "@restaurant/database";
import { z } from "zod";
import { settingsInput } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event } from "@/modules/notificaciones/service";
import { business, whatsappNumber } from "@/lib/env";

export async function settings(tx: Prisma.TransactionClient = db) {
  const row = await tx.restaurantSettings.findUnique({ where: { id: 1 } });
  return { version: row?.version ?? 0, data: settingsInput.parse(row?.data ?? {}) };
}
export async function configuredBusiness(tx: Prisma.TransactionClient = db) {
  const { data } = await settings(tx);
  const base = business();
  return { ...base, name: data.businessName || base.name, ruc: data.ruc || base.ruc, address: data.address || base.address };
}
/** Contacto público: WhatsApp de la configuración del panel o, si está vacío, de BUSINESS_WHATSAPP. */
export async function publicContact(tx: Prisma.TransactionClient = db) {
  const { data } = await settings(tx);
  return { whatsapp: whatsappNumber(data.whatsapp) || whatsappNumber() };
}
export async function saveSettings(input: unknown, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede configurar el restaurante");
  const data = z.object({ version: z.number().int().min(0), data: settingsInput }).parse(input);
  return serial(async tx => {
    const previous = await tx.restaurantSettings.findUnique({ where: { id: 1 } });
    assert((previous?.version ?? 0) === data.version, 409, "La configuración cambió");
    const result = await tx.restaurantSettings.upsert({ where: { id: 1 }, create: { id: 1, version: 1, data: data.data }, update: { data: data.data, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "settings.save", resource: "restaurant" } });
    await event(tx, "settings.updated", "restaurant", "Configuración actualizada", []);
    return { version: result.version, data: result.data };
  });
}
