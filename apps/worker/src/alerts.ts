import { db } from "@restaurant/database";
import { claimDeadline, holidayList, settingsInput } from "@restaurant/contracts";

const BATCH = 100;
/** Pedidos sin atención (recojo) o con la atención todavía abierta: los de mesas cerradas no necesitan aviso. */
const openAttention = { OR: [{ attentionId: null }, { attention: { is: { closedAt: null } } }] };

/**
 * Recorre todos los candidatos por lotes con cursor. Antes se tomaban solo los 100 más antiguos: si esos ya
 * tenían aviso y seguían abiertos, ocupaban el lote en cada ciclo y los casos nuevos nunca se avisaban.
 */
async function eachBatch<T extends { id: string }>(load: (cursor: string | undefined) => Promise<T[]>, handle: (row: T) => Promise<void>) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await load(cursor);
    for (const row of rows) await handle(row);
    if (rows.length < BATCH) return;
    cursor = rows[rows.length - 1]!.id;
  }
}
const page = (cursor: string | undefined) => ({ take: BATCH, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}), orderBy: { id: "asc" as const } });

/** Avisos durables: el ID por pedido/umbral impide duplicados tras reinicios. */
export async function validationAlerts(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  await eachBatch(cursor => db.order.findMany({ where: { status: "AWAITING_WAITER", createdAt: { lte: new Date(now.getTime() - config.validationSeconds * 1000) }, ...openAttention },
    select: { id: true, createdAt: true }, ...page(cursor) }), async order => {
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
  });
}

export async function pickupAlerts(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  await eachBatch(cursor => db.orderItem.findMany({ where: { status: "READY", acknowledgedAt: null, readyAt: { lte: new Date(now.getTime() - config.pickupSeconds * 1000) }, order: openAttention },
    select: { id: true, readyAt: true }, ...page(cursor) }), async item => {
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
  });
}

/**
 * Libro de Reclamaciones: avisa a administración cuando a una hoja sin responder le quedan 3 días hábiles
 * o menos, y otra vez si vence. Un aviso por hoja y etapa (ID durable).
 */
export async function claimAlerts(now = new Date()) {
  const config = settingsInput.parse((await db.restaurantSettings.findUnique({ where: { id: 1 } }))?.data ?? {});
  const holidays = holidayList(config.claimHolidays);
  await eachBatch(cursor => db.claim.findMany({ where: { respondedAt: null }, select: { id: true, number: true, createdAt: true }, ...page(cursor) }), async claim => {
    const deadline = claimDeadline(claim.createdAt, now, holidays);
    const stage = deadline.overdue ? "overdue" : deadline.businessDaysLeft <= 3 ? "soon" : null;
    if (!stage) return;
    await db.$transaction(async tx => {
      const id = `claim_${stage}_${claim.id}`;
      if (await tx.outboxEvent.findUnique({ where: { id } })) return;
      const recipients = (await tx.user.findMany({ where: { active: true, role: "ADMIN" }, select: { id: true } })).map(u => u.id);
      const title = stage === "overdue"
        ? `Libro de Reclamaciones: la hoja #${claim.number} ${deadline.calendarMissing ? "pasó la fecha estimada" : "venció"} sin respuesta`
        : `Libro de Reclamaciones: la hoja #${claim.number} vence en ${deadline.businessDaysLeft} día(s) hábil(es)`;
      await tx.outboxEvent.create({ data: { id, type: "alert.claim.deadline", aggregateId: claim.id, payload: { title, recipients } } });
      await tx.notification.createMany({ data: recipients.map(userId => ({ eventId: id, userId, title, body: `Plazo: ${deadline.dueDate}${deadline.calendarMissing ? " (sin feriados registrados en Configuración: puede ser algo después)" : ""}. Responde desde Atención al cliente.` })), skipDuplicates: true });
    }, { isolationLevel: "Serializable" });
  });
}
