import { Prisma, db } from "@restaurant/database";

/** Canales que no son personas: la carta pública y el refresco silencioso de los paneles del personal. */
export const MENU_CHANNEL = "public:menu";
export const STAFF_CHANNEL = "staff:ops";

/**
 * Registra un evento de negocio. `recipientIds` son las personas que reciben un aviso visible y con sonido: solo quien
 * tiene que hacer algo. Todo evento deja además una marca en `STAFF_CHANNEL`, que refresca los paneles abiertos sin
 * avisar a nadie (antes se avisaba a medio personal solo para que su pantalla se actualizara).
 */
export async function event(tx: Prisma.TransactionClient, type: string, aggregateId: string, title: string, recipientIds: string[], body = "", eventId?: string, itemId?: string) {
  const record = await tx.outboxEvent.create({ data: { id: eventId, type, aggregateId, payload: { title, body, recipients: recipientIds } } });
  const channels = [{ eventId: record.id, userId: STAFF_CHANNEL, title: type, body: "" }];
  if (/^(inventory|product|category|stock)\.|^order\.(confirm|cancel|item.cancel)$/.test(type)) channels.push({ eventId: record.id, userId: MENU_CHANNEL, title: "Disponibilidad de la carta actualizada", body: "" });
  await tx.notification.createMany({ data: channels, skipDuplicates: true });
  if (recipientIds.length) await tx.notification.createMany({ data: [...new Set(recipientIds)].map(userId => ({ eventId: record.id, userId, itemId, orderId: type.startsWith("order.") ? aggregateId : null, title, body })), skipDuplicates: true });
  return record;
}
export async function staffIds(tx: Prisma.TransactionClient, roles: ("ADMIN" | "WAITER" | "KITCHEN" | "CASHIER")[]) {
  return (await tx.user.findMany({ where: { active: true, role: { in: roles } }, select: { id: true } })).map(u => u.id);
}
export async function notifications(userId: string) {
  const [pending, resolved] = await Promise.all([
    db.notification.findMany({ where: { userId, readAt: null, acknowledgedAt: null }, orderBy: { sequence: "desc" } }),
    db.notification.findMany({ where: { userId, OR: [{ readAt: { not: null } }, { acknowledgedAt: { not: null } }] }, orderBy: { sequence: "desc" }, take: 100 })
  ]);
  return [...pending, ...resolved].sort((a, b) => b.sequence - a.sequence);
}
