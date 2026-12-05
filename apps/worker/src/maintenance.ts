import { db, Prisma } from "@restaurant/database";
import { settingsInput } from "@restaurant/contracts";

export async function maintenance(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  if (config.autoReleaseMinutes > 0) {
    const accounts = await db.attention.findMany({ where: { status: "PAID", closedAt: null, paidAt: { lte: new Date(now.getTime() - config.autoReleaseMinutes * 60000) } }, take: 100 });
    for (const account of accounts) await db.$transaction(async tx => {
      const current = await tx.attention.findUnique({ where: { id: account.id }, include: { orders: true } });
      if (current?.status !== "PAID" || current.closedAt || !current.orders.every(o => ["DELIVERED", "CANCELLED", "REJECTED"].includes(o.status))) return;
      if (!(await tx.attention.updateMany({ where: { id: current.id, status: "PAID", version: current.version }, data: { status: "CLOSED", closedAt: now, version: { increment: 1 } } })).count) return;
      await tx.auditLog.create({ data: { actorId: "system", action: "attention.auto-release", resource: current.id } });
      const id = `auto_release_${current.id}`;
      await tx.outboxEvent.create({ data: { id, type: "attention.auto-release", aggregateId: current.id, payload: { recipients: [current.waiterId] } } });
      await tx.notification.createMany({ data: [{ eventId: id, userId: current.waiterId, title: "Mesa liberada automáticamente", body: "Se cumplió el tiempo configurado tras el pago y la entrega." }], skipDuplicates: true });
    }, { isolationLevel: "Serializable" });
  }
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", hour12: false }).format(now));
  if (hour < 3) return;
  const runId = `maintenance_${date}`;
  if (await db.businessOperation.findUnique({ where: { id: runId } })) return;
  await db.$transaction(async tx => {
    const ingredients = await tx.ingredient.findMany();
    const sums = await tx.stockMovement.groupBy({ by: ["ingredientId"], _sum: { quantity: true } });
    const issues: { id: string; kind: string; detail: Prisma.InputJsonValue }[] = [];
    for (const ingredient of ingredients) {
      const expected = ingredient.openingStock.add(sums.find(s => s.ingredientId === ingredient.id)?._sum.quantity ?? 0);
      if (!expected.eq(ingredient.stock)) issues.push({ id: `stock_${ingredient.id}`, kind: "STOCK_MISMATCH", detail: { ingredientId: ingredient.id, expected: expected.toFixed(3), actual: ingredient.stock.toFixed(3) } });
    }
    const since = new Date(now.getTime() - 30 * 86400000);
    const orders = await tx.order.findMany({
      where: { status: { notIn: ["CANCELLED", "REJECTED"] }, OR: [{ createdAt: { gte: since } }, { attention: { closedAt: null } }] },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 2000
    });
    for (const order of orders) {
      const expected = order.items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).reduce((sum, i) => sum.add(i.price.mul(i.quantity)), new Prisma.Decimal(0));
      if (!expected.eq(order.total)) issues.push({ id: `total_${order.id}`, kind: "ORDER_TOTAL_MISMATCH", detail: { orderId: order.id, expected: expected.toFixed(2), actual: order.total.toFixed(2) } });
    }
    const backlog = await tx.outboxEvent.count({ where: { processedAt: null } });
    if (backlog > 100) issues.push({ id: "outbox_backlog", kind: "OUTBOX_BACKLOG", detail: { count: backlog } });
    await tx.operationalAlert.updateMany({ where: { kind: { in: ["STOCK_MISMATCH", "ORDER_TOTAL_MISMATCH", "OUTBOX_BACKLOG"] }, id: { notIn: issues.map(i => i.id) }, resolvedAt: null }, data: { resolvedAt: now } });
    for (const issue of issues) await tx.operationalAlert.upsert({ where: { id: issue.id }, create: issue, update: { detail: issue.detail, resolvedAt: null } });
    await tx.outboxEvent.deleteMany({ where: { processedAt: { lt: new Date(now.getTime() - 7 * 86400000) } } });
    await tx.businessOperation.create({ data: { id: runId, actorId: "system", kind: "maintenance", requestHash: date, result: { checkedAt: now.toISOString(), issues: issues.length, ingredients: ingredients.length, orders: orders.length } } });
  }, { isolationLevel: "Serializable", timeout: 30000 });
}
