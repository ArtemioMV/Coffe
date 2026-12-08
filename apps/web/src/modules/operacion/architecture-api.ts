import { z } from "zod";
import { db } from "@restaurant/database";
import { assert, body, json } from "@/lib/http";
import { requireUser } from "@/modules/identidad/service";
import { openTable, closeTable } from "@/modules/mesas/service";
import { moveAttention } from "@/modules/mesas/transfers";
import { changeOrder, listPanelOrders } from "@/modules/pedidos/service";
import { orderView, viewFor } from "@/modules/pedidos/order-model";
import { changeItem, itemsBatch } from "@/modules/pedidos/items";
import { accountView, requestBill, reopenAccount } from "@/modules/cuentas/service";
import { openShift, closeShift, currentShift } from "@/modules/caja/shifts";
import { payOrder } from "@/modules/caja/service";
import { setDiscount, splitAccount } from "@/modules/caja/accounts";
import { issueDocument } from "@/modules/caja/documents";
import { exhaustProduct } from "@/modules/catalogo/advanced";

const transition = z.object({ version: z.number().int().min(0), reason: z.string().trim().max(300).default("") });
export async function architectureApi(request: Request, parts: string[]) {
  const [area, resource, rawId, action] = parts, method = request.method, key = request.headers.get("idempotency-key");
  if (!["mozo", "kds", "caja"].includes(area)) return null;
  if (area === "mozo" && resource === "pedidos" && !rawId && method === "POST") await requireUser(["ADMIN", "WAITER"]);
  if (area === "mozo" && parts.join("/") === "mozo/pedidos/pendientes" && method === "GET") {
    const actor = await requireUser(["ADMIN", "WAITER"]);
    return json({ orders: (await listPanelOrders(actor)).filter(o => o.status === "AWAITING_WAITER").map(o => orderView(o, true)) });
  }
  if (area === "mozo" && resource === "mesas" && rawId && method === "POST") {
    const actor = await requireUser(["ADMIN", "WAITER"]), id = z.cuid().parse(rawId);
    if (action === "abrir") return json(await openTable(id, actor), 201);
    if (action === "liberar") return json(await closeTable(id, actor));
    if (action === "mover") {
      const account = await db.attention.findFirst({ where: { tableId: id, closedAt: null } });
      assert(account, 404, "Cuenta no encontrada");
      return json(await moveAttention(account.id, await body(request), actor));
    }
  }
  if (area === "mozo" && resource === "pedidos" && ["validar", "rechazar"].includes(action) && method === "POST") {
    const data = transition.parse(await body(request));
    return json({ order: await changeOrder(z.cuid().parse(rawId), action === "validar" ? "confirm" : "reject", data.version, data.reason, await requireUser(["ADMIN", "WAITER"])) });
  }
  if (area === "mozo" && resource === "cuentas" && ["precuenta", "reabrir"].includes(action) && method === "POST") {
    const data = transition.parse(await body(request)), actor = await requireUser(["ADMIN", "WAITER", "CASHIER"]);
    return json(await (action === "reabrir" ? reopenAccount : requestBill)(z.cuid().parse(rawId), data.version, actor));
  }
  if (resource === "items" && method === "POST") {
    const actor = await requireUser(area === "kds" ? ["ADMIN", "KITCHEN"] : ["ADMIN", "WAITER"]);
    if (area === "kds" && rawId === "lote" && (action === "listo" || action === "preparar")) return json(await itemsBatch(action === "listo" ? "ready" : "prepare", z.object({ items: z.array(z.object({ id: z.cuid(), version: z.number().int().min(0) })).min(1).max(100) }).parse(await body(request)).items, actor));
    const actions: Record<string, string> = area === "kds" ? { preparar: "prepare", listo: "ready" } : { entregar: "deliver", anular: "cancel" };
    if (actions[action]) { const data = transition.parse(await body(request)); return json({ order: await changeItem(z.cuid().parse(rawId), actions[action], data.version, data.reason, actor) }); }
  }
  if (area === "kds" && resource === "estaciones" && action === "items" && method === "GET") {
    const actor = await requireUser(["ADMIN", "KITCHEN"]);
    const station = await db.kitchenStation.findFirst({ where: { OR: [{ id: rawId }, { code: rawId }], active: true } });
    assert(station, 404, "Estación no encontrada");
    const orders = await listPanelOrders(actor);
    return json({ station, orders: orders.map(o => viewFor(o, actor)).map(o => ({ ...o, items: o.items.filter(i => i.station === station.code && ["PENDING", "PREPARING", "READY"].includes(i.status)) })).filter(o => o.items.length) });
  }
  if (area === "kds" && resource === "productos" && action === "agotar" && method === "POST") return json(await exhaustProduct(z.cuid().parse(rawId), { ...transition.parse(await body(request)), available: false }, await requireUser(["ADMIN", "KITCHEN"])));
  if (area === "caja" && resource === "turnos" && method === "POST") {
    const actor = await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"]);
    if (rawId === "abrir") return json(await openShift(await body(request), key, actor), 201);
    if (rawId === "cerrar") { const shift = await currentShift(actor); assert(shift, 409, "No hay turno abierto"); return json(await closeShift(shift.id, await body(request), actor)); }
  }
  if (area === "caja" && resource === "cuentas") {
    const actor = await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"]);
    if (!rawId && method === "GET") return json({ accounts: await db.attention.findMany({ where: { closedAt: null, status: "BILL_REQUESTED" }, include: { table: true }, orderBy: { requestedAt: "asc" } }) });
    const id = z.cuid().parse(rawId);
    if (!action && method === "GET") return json(await accountView(id, actor));
    if (method === "POST") {
      if (action === "dividir") return json(await splitAccount(id, await body(request), actor));
      if (action === "descuento") return json(await setDiscount(id, await body(request), actor));
      if (action === "comprobante") return json(await issueDocument(id, await body(request), key, actor), 201);
      if (action === "pagos") { const order = await db.order.findFirst({ where: { attentionId: id }, orderBy: { number: "asc" } }); assert(order, 404, "Cuenta sin pedidos"); return json(await payOrder(order.id, await body(request), key, actor), 201); }
    }
  }
  return null;
}
