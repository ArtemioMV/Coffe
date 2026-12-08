import { serial } from "@/lib/transaction";
import type { Actor } from "@/lib/actor";
import { orderInclude, orderView, viewFor, paidCents, orderLabel } from "./order-model";
import { createHmac } from "node:crypto";
import { db, Prisma, OrderStatus } from "@restaurant/database";
import { orderInput, nextStatus, cents, decimal, statusLabels } from "@restaurant/contracts";
import { assert, HttpError } from "@/lib/http";
import { secret } from "@/lib/env";
import { digest } from "@/modules/identidad/service";
import { event, staffIds } from "@/modules/notificaciones/service";
import { deriveOrderStatus } from "./items";
import { guestSession } from "@/modules/cuentas/guest";
import { quoteItems } from "@/modules/catalogo/quote";
import { settings } from "@/modules/configuracion/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";
import { queueKitchenTickets } from "@/modules/impresion/jobs";


/**
 * La atención mantiene una sola cuenta hasta que el mozo la libera.
 */
async function openAccount(tx: Prisma.TransactionClient, attentionId: string) {
  const orders = await tx.order.findMany({ where: { attentionId }, include: { payments: true }, orderBy: { createdAt: "asc" } });
  const root = orders.find(order => !order.parentId);
  if (!root) return null;
  return { root, round: orders.length + 1 };
}
/** Descuenta insumos según receta (agrupados y ordenados por id para evitar deadlocks) y alerta si alguno cae bajo mínimo. */
async function consumeStock(tx: Prisma.TransactionClient, order: { id: string; number: number; items: { id: string; productId: string; name: string; quantity: number; recipeSnapshot?: Prisma.JsonValue }[] }, actorId: string) {
  const config = await settings(tx);
  const aggregated = new Map<string, { quantity: Prisma.Decimal; itemName: string; allocations: { itemId: string; quantity: Prisma.Decimal }[] }>();
  for (const item of order.items) {
    const product = await tx.product.findUnique({ where: { id: item.productId }, include: { recipe: true, category: true } });
    assert(product?.active && product.available && product.category.active, 409, `${item.name} no está disponible`);
    const snapshot = item.recipeSnapshot as { version?: number; items?: { ingredientId: string; quantity: string }[] } | undefined;
    const recipes = snapshot?.version === 1 && snapshot.items ? snapshot.items.map(r => ({ ...r, quantity: new Prisma.Decimal(r.quantity) })) : product.recipe;
    for (const recipe of recipes) {
      const qty = recipe.quantity.mul(item.quantity);
      const prev = aggregated.get(recipe.ingredientId);
      aggregated.set(recipe.ingredientId, {
        quantity: prev ? prev.quantity.add(qty) : qty,
        itemName: prev ? prev.itemName : item.name,
        allocations: [...(prev?.allocations ?? []), { itemId: item.id, quantity: qty }]
      });
    }
  }
  const lowAlerts: string[] = [];
  for (const [ingredientId, entry] of [...aggregated.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const updated = await tx.ingredient.updateMany({
      where: { id: ingredientId, active: true, ...(!config.data.allowNegativeStock ? { stock: { gte: entry.quantity } } : {}) },
      data: { stock: { decrement: entry.quantity }, version: { increment: 1 } }
    });
    assert(updated.count === 1, 409, `Insumos insuficientes para ${entry.itemName}`);
    await tx.stockMovement.createMany({
      data: entry.allocations.map(allocation => ({ ingredientId, orderId: order.id, itemId: allocation.itemId, actorId, quantity: allocation.quantity.negated(), kind: "CONSUMO", reason: `Confirmación pedido #${order.number}` }))
    });
    const current = await tx.ingredient.findUnique({ where: { id: ingredientId }, select: { name: true, stock: true, minimum: true, unit: true } });
    if (current && current.stock.lte(current.minimum)) {
      lowAlerts.push(`${current.name} (${current.stock.toFixed(2)} ${current.unit})`);
    }
  }
  if (lowAlerts.length) {
    await event(tx, "stock.low", order.id, "Stock bajo mínimo", await staffIds(tx, ["ADMIN"]), lowAlerts.join(", "));
  }
}
/**
 * Crea un pedido para una mesa con atención abierta.
 * - Cliente por QR: queda «Por confirmar» y avisa al mozo de la mesa.
 * - Mozo de la mesa (o administración) tomando el pedido: ya está confirmado, descuenta insumos y va directo a cocina.
 */
export async function createOrder(input: unknown, key: string | null, customerId?: string, taker?: Actor | null) {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta una clave de idempotencia válida");
  const data = orderInput.parse(input);
  const requestHash = digest(JSON.stringify({ ...data, customerId: customerId || null }));
  const token = createHmac("sha256", secret()).update(`order:${key}`).digest("base64url");
  return serial(async tx => {
    const previous = await tx.order.findUnique({ where: { idempotencyKey: key }, include: orderInclude });
    if (previous) {
      assert(previous.requestHash === requestHash, 409, "La clave ya corresponde a otro pedido");
      return { order: orderView(previous), token };
    }
    const table = await tx.diningTable.findUnique({ where: { qrToken: data.tableToken } });
    assert(table?.active, 404, "Esta mesa no está disponible");
    const attention = await tx.attention.findFirst({ where: { tableId: table.id, closedAt: null } });
    assert(attention, 409, "Pide al mozo que abra la atención de tu mesa");
    const session = data.accountSession ? await guestSession(tx, data.accountSession) : null;
    if (session) assert(session.attentionId === attention.id, 409, "La sesión corresponde a otra atención. Escanea el QR nuevamente.");
    assert(attention.status === "OPEN", 409, "La cuenta está bloqueada. Pide al mozo que la reabra antes de agregar platos.");
    if (taker?.role === "WAITER") assert(attention.waiterId === taker.id, 403, "Esta mesa la atiende otro mozo");
    const staff = taker && ["ADMIN", "SUPERVISOR", "WAITER"].includes(taker.role) ? taker : null;
    // Autovalidación: solo para una sesión que el personal ya verificó (le confirmó un pedido). Antes bastaba con que
    // la mesa tuviera alguna comanda confirmada, así que un QR copiado podía mandar pedidos directo a cocina.
    const trusted = !staff && Boolean(session?.verifiedAt) && (await settings(tx)).data.autoValidateTrusted;
    const confirmed = Boolean(staff || trusted);
    const ids = data.items.map(i => i.productId);
    assert(new Set(ids).size === ids.length, 422, "Agrupa las cantidades de cada plato");
    const items = await quoteItems(tx, data.items, !staff);
    const total = items.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0);
    const history = confirmed
      ? { actorId: staff?.id, status: "PENDING", reason: staff ? "Pedido tomado por el mozo; enviado a cocina" : "Autovalidación configurada para esta visita" }
      : { status: "AWAITING_WAITER", reason: "Pedido por QR; pendiente de confirmación" };
    const account = await openAccount(tx, attention.id);
    const order = await tx.order.create({ data: { attentionId: attention.id, guestSessionId: session?.id, mode: table.type === "DELIVERY" ? "delivery" : table.type === "PARA_LLEVAR" ? "recojo" : "mesa", parentId: account?.root.id, round: account?.round ?? 1, customerId, guestName: data.guestName, notes: data.notes, total: decimal(total), idempotencyKey: key, requestHash, trackingHash: digest(token), status: confirmed ? "PENDING" : "AWAITING_WAITER", items: { create: items.map(item => ({ ...item, status: confirmed ? "PENDING" : "AWAITING_WAITER" })) }, history: { create: history } }, include: orderInclude });
    await tx.auditLog.create({ data: { actorId: staff?.id ?? customerId ?? "guest", action: "order.create", resource: order.id } });
    if (confirmed) {
      await consumeStock(tx, order, staff?.id ?? "system");
      await queueKitchenTickets(tx, order.id);
      // Cocina recibe la comanda; si la tomó administración, también se entera el mozo de la mesa. Nadie se avisa a sí mismo.
      const recipients = [attention.waiterId, ...await staffIds(tx, ["ADMIN", "KITCHEN"])].filter(id => id !== staff?.id);
      await event(tx, "order.confirm", order.id, `Pedido ${orderLabel(order)}: comanda nueva`, recipients, `Mesa ${table.name}`);
    } else {
      await event(tx, "order.created", order.id, `Mesa ${table.name}: pedido ${orderLabel(order)} por confirmar`, [attention.waiterId, ...await staffIds(tx, ["ADMIN"])], "Revisa el pedido antes de enviarlo a cocina.");
    }
    await refreshAccountCharges(tx, attention.id);
    return { order: orderView(await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude }), Boolean(staff)), token };
  });
}
export async function listPanelOrders(actor: Actor) {
  const where: Prisma.OrderWhereInput = actor.role === "CUSTOMER" ? { customerId: actor.id } : actor.role === "WAITER" ? { attention: { waiterId: actor.id } } : actor.role === "KITCHEN" ? { OR: [
    { status: { in: ["PENDING", "PREPARING", "READY"] } },
    { status: "DELIVERED", attention: { closedAt: null } }
  ] } : {};
  // Una atención abierta debe seguir visible aunque haya cien comandas posteriores.
  const staffHistory = ["ADMIN", "SUPERVISOR", "WAITER", "CASHIER"].includes(actor.role);
  let scope = where;
  if (staffHistory) {
    const recent = await db.order.findMany({ where, select: { id: true, parentId: true }, orderBy: { number: "desc" }, take: 100 });
    const accounts = recent.map(order => order.parentId ?? order.id);
    scope = { AND: [where, { OR: [{ attention: { closedAt: null } }, { id: { in: accounts } }, { parentId: { in: accounts } }] }] };
  }
  return db.order.findMany({ where: scope, include: orderInclude, orderBy: { number: "desc" }, take: actor.role === "CUSTOMER" ? 100 : undefined });
}

export async function accessibleOrder(id: string, actor: Actor | null, token: string | null) {
  const order = await db.order.findUnique({ where: { id }, include: orderInclude });
  assert(order, 404, "Pedido no encontrado");
  const guest = token && digest(token) === order.trackingHash;
  const owner = actor?.role === "CUSTOMER" && actor.id === order.customerId;
  const staff = actor && actor.role !== "CUSTOMER" && (actor.role !== "WAITER" || order.attention?.waiterId === actor.id);
  assert(guest || owner || staff, 404, "Pedido no encontrado");
  if (!guest && !owner && actor?.role === "KITCHEN") assert(["PENDING", "PREPARING", "READY", "DELIVERED"].includes(order.status), 404, "Pedido no encontrado");
  return order;
}
export async function changeOrder(id: string, action: string, version: number, reason: string, actor: Actor) {
  return serial(async tx => {
    const order = await tx.order.findUnique({ where: { id }, include: orderInclude });
    assert(order, 404, "Pedido no encontrado");
    if (actor.role === "WAITER") assert(order.attention?.waiterId === actor.id, 404, "Pedido no encontrado");
    assert(order.version === version, 409, "El pedido cambió. Actualiza antes de continuar.");
    let status: string;
    try { status = nextStatus(order.status, action, actor.role); } catch (e) { throw new HttpError(409, (e as Error).message); }
    if (["reject", "cancel"].includes(action)) assert(reason.trim().length >= 5, 422, "Indica el motivo");
    if (action === "cancel") assert(paidCents(order) === 0, 409, "Resuelve el pago antes de cancelar");
    if (action === "acknowledge") assert(!order.acknowledgedAt, 409, "La recogida ya fue confirmada");
    if (action === "acknowledge") await tx.orderItem.updateMany({ where: { orderId: id, status: "READY", acknowledgedAt: null }, data: { acknowledgedAt: new Date(), version: { increment: 1 } } });
    if (action === "confirm") assert(order.attention?.status === "OPEN", 409, "La cuenta no está abierta");
    if (action === "cancel") assert(new Set(order.items.map(i => i.status)).size === 1, 409, "Anula los platos individualmente cuando tienen estados distintos");
    // El consumo se descuenta al confirmar, nunca al enviar una solicitud por QR.
    if (action === "confirm") await consumeStock(tx, order, actor.id);
    // El personal confirmó un pedido de esta sesión QR: el cliente está en la mesa. Desde ahora ve su cuenta y puede pedirla.
    if (action === "confirm" && order.guestSessionId) await tx.guestSession.updateMany({ where: { id: order.guestSessionId, verifiedAt: null }, data: { verifiedAt: new Date() } });
    // Antes de comenzar la preparación se pueden devolver los insumos reservados (en orden determinista por insumo).
    if (action === "cancel" && order.status === "PENDING") {
      const movements = await tx.stockMovement.findMany({ where: { orderId: id, kind: "CONSUMO" }, orderBy: { ingredientId: "asc" } });
      for (const movement of movements) {
        await tx.ingredient.update({ where: { id: movement.ingredientId }, data: { stock: { increment: movement.quantity.abs() }, version: { increment: 1 } } });
        await tx.stockMovement.create({ data: { ingredientId: movement.ingredientId, orderId: id, actorId: actor.id, quantity: movement.quantity.abs(), kind: "DEVOLUCION", reason: `Cancelación antes de preparar #${order.number}` } });
      }
    }
    if (action !== "acknowledge") {
      const from = action === "confirm" || action === "reject" ? "AWAITING_WAITER" : action === "prepare" ? "PENDING" : action === "ready" ? "PREPARING" : action === "deliver" ? "READY" : undefined;
      const moved = await tx.orderItem.updateMany({ where: { orderId: id, ...(from ? { status: from as OrderStatus } : { status: { notIn: ["CANCELLED", "REJECTED", "DELIVERED"] } }) }, data: {
        status: status as OrderStatus, version: { increment: 1 },
        ...(action === "prepare" ? { preparedAt: new Date() } : action === "ready" ? { readyAt: new Date() } : action === "deliver" ? { deliveredAt: new Date() } : action === "cancel" ? { cancelledAt: new Date(), cancelReason: reason } : {})
      } });
      assert(moved.count > 0, 409, "No hay platos en la etapa requerida para esta acción");
      status = deriveOrderStatus(await tx.orderItem.findMany({ where: { orderId: id }, select: { status: true } }));
    }
    const updated = await tx.order.updateMany({ where: { id, version }, data: { status: status as OrderStatus, version: { increment: 1 }, ...(action === "acknowledge" ? { acknowledgedAt: new Date() } : {}) } });
    assert(updated.count === 1, 409, "El pedido cambió");
    // La comanda sale por las impresoras de cocina y barra con los platos ya confirmados (por eso va tras moverlos).
    if (action === "confirm") await queueKitchenTickets(tx, id);
    await tx.orderHistory.create({ data: { orderId: id, actorId: actor.id, status: action === "acknowledge" ? "ACKNOWLEDGED" : status, reason } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: `order.${action}`, resource: id } });
    // Confirmar o rechazar resuelve la solicitud «por confirmar»: ese aviso se cierra antes de crear los nuevos (la comanda de cocina queda abierta).
    if (["confirm", "reject"].includes(action)) await tx.notification.updateMany({ where: { orderId: id, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
    // Aviso con sonido solo para quien tiene que actuar: cocina al confirmar, el mozo cuando está listo, y todos ante un
    // rechazo o cancelación. Los pasos intermedios refrescan los paneles por el canal silencioso.
    const waiterId = order.attention?.waiterId;
    const people = action === "confirm" ? await staffIds(tx, ["ADMIN", "KITCHEN"])
      : action === "reject" ? [waiterId, ...await staffIds(tx, ["ADMIN"])]
      : action === "cancel" ? [waiterId, ...await staffIds(tx, ["ADMIN", "KITCHEN"])]
      : action === "ready" ? [waiterId]
      : [];
    const recipients = [...new Set([...people, order.customerId])].filter((v): v is string => !!v && v !== actor.id); // nadie recibe aviso de su propia acción
    // Antes el título usaba el estado interno en inglés («Pedido #12: preparing»).
    const title = action === "ready" ? `Mesa ${order.attention?.table.name}: pedido ${orderLabel(order)} listo` : `Pedido ${orderLabel(order)}: ${action === "confirm" ? "comanda nueva" : (statusLabels[status] ?? status).toLocaleLowerCase("es")}`;
    await event(tx, `order.${action}`, id, title, recipients, reason);
    if (["acknowledge", "deliver", "reject", "cancel"].includes(action)) await tx.notification.updateMany({ where: { orderId: id, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
    await refreshAccountCharges(tx, order.attentionId);
    const fresh = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return viewFor(fresh, actor);
  });
}
