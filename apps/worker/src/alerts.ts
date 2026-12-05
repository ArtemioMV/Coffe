import { db } from "@restaurant/database";
import { settingsInput } from "@restaurant/contracts";

/** Avisos durables: el ID por pedido/umbral impide duplicados tras reinicios. */
export async function validationAlerts(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  const pending = await db.order.findMany({ where: { status: "AWAITING_WAITER", createdAt: { lte: new Date(now.getTime() - config.validationSeconds * 1000) } },
    select: { id: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 100 });
  for (const order of pending) {
    for (const seconds of [...new Set([config.validationSeconds, config.escalationSeconds])]) {
      if (now.getTime() - order.createdAt.getTime() < seconds * 1000) continue;
      await db.$transaction(async tx => {
        const current = await tx.order.findUnique({ where: { id: order.id }, include: { attention: { include: { table: true } } } });
        if (current?.status !== "AWAITING_WAITER" || current.attention?.closedAt) return;
        const id = `validation_${order.id}_${seconds}`;
        if (await tx.outboxEvent.findUnique({ where: { id } })) return;
        const admins = seconds === config.escalationSeconds ? await tx.user.findMany({ where: { active: true, role: { in: ["ADMIN", "SUPERVISOR"] } }, select: { id: true } }) : [];
        const recipients = [...new Set([current.attention?.waiterId, ...admins.map(u => u.id)].filter((v): v is string => Boolean(v)))];
        const waitLabel = seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
        const title = `Mesa ${current.attention?.table.name || "—"}: pedido #${current.number} lleva ${waitLabel} por confirmar`;
        await tx.outboxEvent.create({ data: { id, type: "order.validation.sla", aggregateId: order.id, payload: { title, recipients } } });
        await tx.notification.createMany({ data: recipients.map(userId => ({ eventId: id, userId, orderId: order.id, title, body: "Revisa el pedido QR pendiente." })), skipDuplicates: true });
      }, { isolationLevel: "Serializable" });
    }
  }
}

export async function pickupAlerts(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  const ready = await db.orderItem.findMany({ where: { status: "READY", acknowledgedAt: null, readyAt: { lte: new Date(now.getTime() - config.pickupSeconds * 1000) } },
    select: { id: true, readyAt: true }, orderBy: { readyAt: "asc" }, take: 100 });
  for (const item of ready) {
    for (const seconds of [...new Set([config.pickupSeconds, config.pickupEscalationSeconds])]) {
      if (!item.readyAt || now.getTime() - item.readyAt.getTime() < seconds * 1000) continue;
      await db.$transaction(async tx => {
        const current = await tx.orderItem.findUnique({ where: { id: item.id }, include: { order: { include: { attention: { include: { table: true } } } } } });
        if (current?.status !== "READY" || current.acknowledgedAt || current.order.attention?.closedAt) return;
        const id = `pickup_${item.id}_${seconds}`;
        if (await tx.outboxEvent.findUnique({ where: { id } })) return;
        const admins = seconds === config.pickupEscalationSeconds ? await tx.user.findMany({ where: { active: true, role: { in: ["ADMIN", "SUPERVISOR"] } }, select: { id: true } }) : [];
        const recipients = [...new Set([current.order.attention?.waiterId, ...admins.map(u => u.id)].filter((v): v is string => Boolean(v)))];
        const title = `Mesa ${current.order.attention?.table.name || "—"}: ${current.name} sigue listo para recoger`;
        await tx.outboxEvent.create({ data: { id, type: "order.item.pickup.sla", aggregateId: current.orderId, payload: { title, recipients, itemId: item.id } } });
        await tx.notification.createMany({ data: recipients.map(userId => ({ eventId: id, userId, orderId: current.orderId, itemId: item.id, title, body: "Confirma que vas a recoger el plato." })), skipDuplicates: true });
      }, { isolationLevel: "Serializable" });
    }
  }
}
