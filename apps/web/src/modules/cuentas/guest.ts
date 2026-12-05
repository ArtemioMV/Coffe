import { createHmac } from "node:crypto";
import { db, type Prisma } from "@restaurant/database";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { secret } from "@/lib/env";
import { digest } from "@/modules/identidad/service";
import { serial } from "@/lib/transaction";
import { orderInclude, orderView } from "@/modules/pedidos/order-model";
import { event, staffIds } from "@/modules/notificaciones/service";

export async function createGuestSession(qrToken: string, key: string | null) {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  const token = createHmac("sha256", secret()).update(`guest:${qrToken}:${key}`).digest("base64url");
  return serial(async tx => {
    const table = await tx.diningTable.findUnique({ where: { qrToken } });
    assert(table?.active, 404, "Mesa no disponible");
    let attention = await tx.attention.findFirst({ where: { tableId: table.id, closedAt: null } });
    if (!attention && table.zoneId) {
      const assignment = await tx.zoneAssignment.findFirst({ where: { zoneId: table.zoneId, user: { active: true, role: { in: ["WAITER", "SUPERVISOR"] } } }, orderBy: { userId: "asc" } });
      if (assignment) {
        attention = await tx.attention.create({ data: { tableId: table.id, waiterId: assignment.userId } });
        await tx.auditLog.create({ data: { actorId: "qr", action: "attention.open", resource: attention.id } });
        await event(tx, "attention.open", attention.id, `Mesa ${table.name}: visita iniciada desde QR`, [assignment.userId]);
      }
    }
    assert(attention, 409, "Pide al mozo que abra la atención de tu mesa");
    const session = await tx.guestSession.upsert({ where: { tokenHash: digest(token) }, create: { tokenHash: digest(token), attentionId: attention.id, expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000) }, update: {} });
    assert(session.attentionId === attention.id && session.expiresAt > new Date(), 409, "La sesión anterior terminó. Escanea el QR nuevamente.");
    return { token, expiresAt: session.expiresAt };
  });
}

export async function guestSession(tx: Prisma.TransactionClient, token: string) {
  const session = await tx.guestSession.findUnique({ where: { tokenHash: digest(token) }, include: { attention: { include: { table: true } } } });
  assert(session && session.expiresAt > new Date() && !session.attention.closedAt && session.attention.table.active, 404, "La sesión de tu mesa terminó. Escanea nuevamente el QR.");
  return session;
}

/**
 * Cuenta de la mesa vista por el cliente. El QR de la mesa es permanente y puede copiarse: hasta que el personal
 * confirme un pedido de esta sesión (verifiedAt) solo se muestra la mesa, sin importes ni comandas.
 */
export async function guestAccount(token: string) {
  const session = await guestSession(db, token);
  if (!session.verifiedAt) return { id: session.attentionId, verified: false, status: session.attention.status, version: session.attention.version, tableName: session.attention.table.name, total: "0.00", paid: "0.00", orders: [] };
  const orders = await db.order.findMany({ where: { attentionId: session.attentionId }, include: orderInclude, orderBy: { number: "asc" } });
  const billable = orders.filter(o => !["AWAITING_WAITER", "REJECTED", "CANCELLED"].includes(o.status));
  return { id: session.attentionId, verified: true, status: session.attention.status, version: session.attention.version, tableName: session.attention.table.name,
    total: decimal(billable.reduce((sum, o) => sum + cents(o.total.toFixed(2)), 0) - cents(session.attention.discount.toFixed(2)) + cents(session.attention.tip.add(session.attention.serviceCharge).toFixed(2))),
    paid: decimal(orders.flatMap(o => o.payments).reduce((sum, p) => sum + cents(p.amount.toFixed(2)) - p.refunds.reduce((s, r) => s + cents(r.amount.toFixed(2)), 0), 0)),
    orders: orders.map(o => ({ ...orderView(o), guestName: "", notes: "" })) };
}

export async function guestAction(token: string, action: "call" | "bill", key: string | null) {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  return serial(async tx => {
    const session = await guestSession(tx, token);
    const eventId = `guest_${digest(key)}`;
    const previous = await tx.outboxEvent.findUnique({ where: { id: eventId } });
    if (previous) {
      assert(previous.aggregateId === session.attentionId && previous.type === `account.guest.${action}`, 409, "La clave corresponde a otra solicitud");
      return { ok: true };
    }
    const account = session.attention;
    // Pedir la cuenta bloquea nuevos pedidos de la mesa: solo una sesión verificada (con un pedido confirmado por el personal).
    // Llamar al mozo sí se permite a cualquiera que escaneó el QR: solo genera un aviso.
    assert(action === "call" || session.verifiedAt, 403, "Podrás pedir la cuenta desde aquí cuando el mozo confirme tu primer pedido. Mientras tanto, usa «Llamar al mozo».");
    assert(account.status === "OPEN" || (action === "call" && account.status !== "CLOSED"), 409, "La cuenta ya fue solicitada o pagada");
    if (action === "bill") {
      assert(!await tx.order.count({ where: { attentionId: account.id, status: "AWAITING_WAITER" } }), 409, "El mozo debe revisar los pedidos pendientes antes de preparar la cuenta");
      await tx.attention.update({ where: { id: account.id }, data: { status: "BILL_REQUESTED", requestedAt: new Date(), version: { increment: 1 } } });
    }
    await event(tx, `account.guest.${action}`, account.id, `Mesa ${account.table.name}: ${action === "call" ? "solicita al mozo" : "solicita la cuenta"}`,
      [account.waiterId, ...await staffIds(tx, action === "bill" ? ["ADMIN", "CASHIER"] : ["ADMIN"])], "Solicitud desde el QR de la mesa", eventId);
    await tx.auditLog.create({ data: { actorId: session.id, action: `account.guest.${action}`, resource: account.id } });
    return { ok: true };
  });
}
