import { afterAll, describe, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { claimAlerts, validationAlerts } from "../../apps/worker/src/alerts";
import { createGuestSession, guestAccount, guestAction, guestVisitCode, verifyGuestVisit } from "@/modules/cuentas/guest";
import { createOrder, changeOrder, listPanelOrders } from "@/modules/pedidos/service";
import { viewFor } from "@/modules/pedidos/order-model";
import { tableList } from "@/modules/mesas/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());

describe("QR permanente: la sesión de la mesa se verifica con un pedido confirmado", () => {
  it("el mozo habilita la cuenta de una visita aunque haya tomado el pedido directamente", async () => {
    const waiter = await user("WAITER"), other = await user("WAITER"), table = await openTable(waiter.id);
    const p = await product("12.00");
    const { order } = await createOrder(orderBody(table.qrToken, [p]), key(), undefined, waiter);
    const { token } = await createGuestSession(table.qrToken, key());
    await expectStatus(guestVisitCode(order.accountId, other), 404);
    await expectStatus(guestAction(token, "bill", key()), 403);
    const { code } = await guestVisitCode(order.accountId, waiter);
    const anotherTable = await openTable(waiter.id);
    const unrelated = (await createGuestSession(anotherTable.qrToken, key())).token;
    await expectStatus(verifyGuestVisit(unrelated, { code }), 422);
    await verifyGuestVisit(token, { code });
    expect(await guestAccount(token)).toMatchObject({ verified: true, total: "12.00" });
    await expect(guestAction(token, "bill", key())).resolves.toEqual({ ok: true });
  });
  it("una sesión nueva solo ve la mesa; al confirmar su pedido ve la cuenta y puede pedirla", async () => {
    const waiter = await user("WAITER"), table = await openTable(waiter.id);
    const { token } = await createGuestSession(table.qrToken, key());
    expect(await guestAccount(token)).toMatchObject({ verified: false, total: "0.00", orders: [] });
    await expectStatus(guestAction(token, "bill", key()), 403);
    await expect(guestAction(token, "call", key())).resolves.toEqual({ ok: true });

    const { order } = await createOrder({ ...orderBody(table.qrToken, [await product("12.00")]), accountSession: token }, key());
    expect(order.status).toBe("AWAITING_WAITER");
    await changeOrder(order.id, "confirm", order.version, "", waiter);
    expect(await guestAccount(token)).toMatchObject({ verified: true, total: "12.00" });
    await expect(guestAction(token, "bill", key())).resolves.toEqual({ ok: true });
  });

  it("con autovalidación activa, un QR copiado no manda pedidos directo a cocina aunque la mesa ya tenga comandas", async () => {
    await db.restaurantSettings.upsert({ where: { id: 1 }, create: { id: 1, data: { autoValidateTrusted: true } }, update: { data: { autoValidateTrusted: true } } });
    try {
      const waiter = await user("WAITER"), table = await openTable(waiter.id);
      const real = (await createGuestSession(table.qrToken, key())).token;
      const first = (await createOrder({ ...orderBody(table.qrToken, [await product()]), accountSession: real }, key())).order;
      await changeOrder(first.id, "confirm", first.version, "", waiter);
      // Otra persona con el QR copiado: sesión propia, nunca verificada.
      const copied = (await createGuestSession(table.qrToken, key())).token;
      expect((await createOrder({ ...orderBody(table.qrToken, [await product()]), accountSession: copied }, key())).order.status).toBe("AWAITING_WAITER");
      // La sesión verificada sí se autovalida.
      expect((await createOrder({ ...orderBody(table.qrToken, [await product()]), accountSession: real }, key())).order.status).toBe("PENDING");
    } finally {
      await db.restaurantSettings.update({ where: { id: 1 }, data: { data: {} } });
    }
  });

  it("el listado de mesas no entrega el token del QR", async () => {
    const admin = await user("ADMIN"), table = await openTable(admin.id);
    const listed = (await tableList(admin)).find(t => t.id === table.id)!;
    expect(listed).toBeDefined();
    expect("qrToken" in listed).toBe(false);
  });
});

describe("cocina recibe una proyección sin datos de caja", () => {
  it("sin nombre del cliente ni importes", async () => {
    const waiter = await user("WAITER"), kitchen = await user("KITCHEN"), table = await openTable(waiter.id);
    const created = (await createOrder({ ...orderBody(table.qrToken, [await product("25.00")]), guestName: "Ana Torres" }, key(), undefined, waiter)).order;
    const order = (await listPanelOrders(kitchen)).find(o => o.id === created.id)!;
    const view = viewFor(order, kitchen);
    expect(view).toMatchObject({ guestName: "", total: "0.00", paid: "0.00" });
    expect(view.items.every(i => i.price === "0.00")).toBe(true);
    expect(viewFor(order, waiter)).toMatchObject({ guestName: "Ana Torres", total: "25.00" });
  });
});

describe("avisos del worker", () => {
  it("los pedidos de mesas cerradas no tapan a los nuevos (más de un lote)", async () => {
    const waiter = await user("WAITER");
    const stale = await openTable(waiter.id);
    const p = await product();
    const old = new Date(Date.now() - 600_000);
    // 101 pedidos «por confirmar» en una mesa ya cerrada: antes ocupaban todo el lote de 100.
    for (let i = 0; i < 101; i++) {
      const { order } = await createOrder(orderBody(stale.qrToken, [p]), key());
      await db.order.update({ where: { id: order.id }, data: { createdAt: old } });
    }
    await db.attention.updateMany({ where: { tableId: stale.id }, data: { closedAt: new Date(), status: "CLOSED" } });
    const fresh = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(fresh.qrToken, [p]), key());
    await db.order.update({ where: { id: order.id }, data: { createdAt: old } });
    await validationAlerts();
    expect(await db.notification.count({ where: { userId: waiter.id, orderId: order.id } })).toBeGreaterThan(0);
  });

  it("Libro de Reclamaciones: avisa a administración cuando una hoja está por vencer y cuando vence, una vez cada una", async () => {
    const admin = await user("ADMIN");
    const base = { kind: "RECLAMO", name: "QA", document: "12345678", email: "qa@ejemplo.invalid", phone: "", address: "", representative: "", service: "Atención", detail: "Detalle de prueba", request: "Pedido de prueba", provider: {} };
    const soon = await db.claim.create({ data: { ...base, accessHash: `qa-${key()}`, createdAt: new Date(Date.now() - 20 * 86_400_000) } });
    const late = await db.claim.create({ data: { ...base, accessHash: `qa-${key()}`, createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    await claimAlerts(); await claimAlerts();
    expect(await db.notification.count({ where: { userId: admin.id, eventId: `claim_overdue_${late.id}` } })).toBe(1);
    expect(await db.notification.count({ where: { userId: admin.id, eventId: { in: [`claim_soon_${soon.id}`, `claim_overdue_${soon.id}`] } } })).toBe(1);
    // El aviso interno nunca dispara el correo al consumidor.
    expect(await db.outboxEvent.findUnique({ where: { id: `claim_overdue_${late.id}` } })).toMatchObject({ type: "alert.claim.deadline" });
  });
});
