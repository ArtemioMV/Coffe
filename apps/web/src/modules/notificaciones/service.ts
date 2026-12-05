import { Prisma, db } from "@restaurant/database";

export async function event(tx: Prisma.TransactionClient, type: string, aggregateId: string, title: string, recipientIds: string[], body = "", eventId?: string, itemId?: string) {
  const record = await tx.outboxEvent.create({ data: { id: eventId, type, aggregateId, payload: { title, body, recipients: recipientIds } } });
  if (/^(inventory|product|category|stock)\.|^order\.(confirm|cancel|item.cancel)$/.test(type)) await tx.notification.createMany({ data: [{ eventId: record.id, userId: "public:menu", title: "Disponibilidad de la carta actualizada", body: "" }], skipDuplicates: true });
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
