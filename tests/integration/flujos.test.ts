import { afterAll, describe, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { createOrder } from "@/modules/pedidos/service";
import { requestBill, reopenAccount } from "@/modules/cuentas/service";
import { changeItem } from "@/modules/pedidos/items";
import { editPendingOrder } from "@/modules/pedidos/edit";
import { expectStatus, key, openTable, orderBody, product, user, ingredient, statusOf } from "./helpers";

afterAll(() => db.$disconnect());

describe("cuenta de mesa y platos independientes", () => {
  it("bloquea comandas al pedir cuenta y admite ampliación tras reapertura", async () => {
    const waiter = await user("WAITER");
    const table = await openTable(waiter.id);
    const attention = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
    const body = orderBody(table.qrToken, [await product()]);
    await createOrder(body, key(), undefined, waiter);
    await requestBill(attention.id, 0, waiter);
    await expectStatus(createOrder(body, key(), undefined, waiter), 409);
    await reopenAccount(attention.id, 1, waiter);
    expect((await createOrder(body, key(), undefined, waiter)).order.round).toBe(2);
    await expectStatus(requestBill(attention.id, 0, waiter), 409);
    await expectStatus(requestBill(attention.id, 2, await user("WAITER")), 404);
  });

  it("avisa por plato listo aunque la otra estación siga en preparación", async () => {
    const waiter = await user("WAITER"), kitchen = await user("KITCHEN");
    const table = await openTable(waiter.id);
    const food = await product(), drink = await product();
    await db.product.update({ where: { id: drink.id }, data: { station: "BAR" } });
    const { order } = await createOrder(orderBody(table.qrToken, [food, drink]), key(), undefined, waiter);
    const [a, b] = order.items;
    await changeItem(a.id, "prepare", 0, "", kitchen);
    await changeItem(b.id, "prepare", 0, "", kitchen);
    await changeItem(b.id, "ready", 1, "", kitchen);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PREPARING");
    const notices = await db.notification.findMany({ where: { userId: waiter.id, orderId: order.id, itemId: b.id } });
    // El mozo solo recibe lo que le toca hacer (recoger); «en preparación» le llega como refresco silencioso.
    expect(notices.map(notice => notice.title)).toEqual([expect.stringContaining("listo para recoger")]);
    await changeItem(b.id, "deliver", 2, "", waiter);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PREPARING");
    await expectStatus(changeItem(a.id, "ready", 0, "", kitchen), 409);
  });

  it("el mozo corrige cantidades y notas antes de validar, sin consumir stock ni sobrescribir versiones", async () => {
    const waiter = await user("WAITER"), table = await openTable(waiter.id), p = await product("10.00");
    const { order } = await createOrder(orderBody(table.qrToken, [p]), key());
    const body = { version: 0, items: [{ productId: p.id, expectedPrice: "10.00", quantity: 2, notes: "Sin sal" }] };
    const updated = await editPendingOrder(order.id, body, waiter);
    expect(updated.total).toBe("20.00");
    expect(updated.items[0].notes).toBe("Sin sal");
    expect(updated.status).toBe("AWAITING_WAITER");
    await expectStatus(editPendingOrder(order.id, body, waiter), 409);
    await expectStatus(editPendingOrder(order.id, { ...body, version: 1 }, await user("WAITER")), 404);
    expect(await db.stockMovement.count({ where: { orderId: order.id } })).toBe(0);
  });

  it("devuelve lo reservado antes de preparar aunque cambie la receta y no devuelve un plato preparado", async () => {
    const waiter = await user("WAITER"), admin = await user("ADMIN"), kitchen = await user("KITCHEN");
    const table = await openTable(waiter.id), stock = await ingredient("10.000");
    const a = await product("10.00", [{ ingredientId: stock.id, quantity: "1.000" }]);
    const b = await product("5.00", [{ ingredientId: stock.id, quantity: "2.000" }]);
    const { order } = await createOrder(orderBody(table.qrToken, [a, b]), key(), undefined, waiter);
    await db.recipeItem.update({ where: { productId_ingredientId: { productId: a.id, ingredientId: stock.id } }, data: { quantity: "5.000" } });
    await changeItem(order.items[0].id, "cancel", 0, "Cliente corrigió", waiter);
    expect((await db.ingredient.findUniqueOrThrow({ where: { id: stock.id } })).stock.toFixed(3)).toBe("8.000");
    await changeItem(order.items[1].id, "prepare", 0, "", kitchen);
    await expectStatus(changeItem(order.items[1].id, "cancel", 1, "Cliente corrigió", waiter), 409);
    await changeItem(order.items[1].id, "cancel", 1, "Preparación descartada", admin);
    expect((await db.ingredient.findUniqueOrThrow({ where: { id: stock.id } })).stock.toFixed(3)).toBe("8.000");
    const cancelled = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.total.toFixed(2)).toBe("0.00");
  });

  it("dos dispositivos sobre el mismo plato no pisan su estado", async () => {
    const waiter = await user("WAITER"), kitchen = await user("KITCHEN"), table = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(table.qrToken, [await product()]), key(), undefined, waiter);
    const results = await Promise.allSettled([changeItem(order.items[0].id, "prepare", 0, "", kitchen), changeItem(order.items[0].id, "prepare", 0, "", kitchen)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(statusOf((results.find(r => r.status === "rejected") as PromiseRejectedResult).reason)).toBe(409);
  });

  it("serializa una nueva comanda contra la solicitud de precuenta", async () => {
    const waiter = await user("WAITER"), table = await openTable(waiter.id);
    const body = orderBody(table.qrToken, [await product()]);
    await createOrder(body, key(), undefined, waiter);
    const attention = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
    const [request, creation] = await Promise.allSettled([requestBill(attention.id, 0, waiter), createOrder(body, key(), undefined, waiter)]);
    if (request.status === "fulfilled") {
      expect((await db.attention.findUniqueOrThrow({ where: { id: attention.id } })).status).toBe("BILL_REQUESTED");
      await expectStatus(createOrder(body, key(), undefined, waiter), 409);
    } else {
      expect(statusOf(request.reason)).toBe(409);
      expect(creation.status).toBe("fulfilled");
    }
  });
});
