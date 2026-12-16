import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { createPurchase, receivePurchase, produce } from "@/modules/inventario/operations";
import { setDiscount } from "@/modules/caja/accounts";
import { refundPayment } from "@/modules/caja/refunds";
import { openShift } from "@/modules/caja/shifts";
import { physicalCount } from "@/modules/inventario/count";
import { undoItem } from "@/modules/pedidos/undo";
import { splitAccount } from "@/modules/caja/accounts";
import { moveAttention } from "@/modules/mesas/transfers";
import { redeemPoints } from "@/modules/caja/loyalty";
import { issueDocument } from "@/modules/caja/documents";
import { readyBatch } from "@/modules/pedidos/items";
import { payOrder } from "@/modules/caja/service";
import { createOrder, changeOrder } from "@/modules/pedidos/service";
import { changeItem } from "@/modules/pedidos/items";
import { ingredient, key, openTable, orderBody, product, user, expectStatus } from "./helpers";

afterAll(() => db.$disconnect());
it("devuelve el canje una sola vez al anular el consumo completo", async () => {
  const customer = await user("CUSTOMER"), waiter = await user("WAITER"), admin = await user("ADMIN"), table = await openTable(waiter.id);
  await db.user.update({ where: { id: customer.id }, data: { points: 100 } });
  const { order } = await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), customer.id, waiter);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await redeemPoints(account.id, { blocks: 1, version: account.version }, key(), customer);
  const attempts = await Promise.allSettled([1, 2].map(() => changeOrder(order.id, "cancel", order.version, "Anulación total autorizada", admin)));
  expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(100);
  expect((await db.pointEntry.aggregate({ where: { userId: customer.id }, _sum: { points: true } }))._sum.points).toBe(0);
  expect((await db.attention.findUniqueOrThrow({ where: { id: account.id } })).discount.toFixed(2)).toBe("0.00");
});

it("protege el descuento de puntos frente a un cambio administrativo", async () => {
  const customer = await user("CUSTOMER"), waiter = await user("WAITER"), admin = await user("ADMIN"), table = await openTable(waiter.id);
  await db.user.update({ where: { id: customer.id }, data: { points: 100 } });
  await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), customer.id, waiter);
  let account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await redeemPoints(account.id, { blocks: 1, version: account.version }, key(), customer);
  account = await db.attention.findUniqueOrThrow({ where: { id: account.id } });
  await expectStatus(setDiscount(account.id, { version: account.version, amount: "0.00", reason: "Cambio administrativo autorizado" }, admin), 409);
  await setDiscount(account.id, { version: account.version, amount: "7.00", reason: "Cortesía adicional autorizada" }, admin);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(0);
  expect((await db.attention.findUniqueOrThrow({ where: { id: account.id } })).discount.toFixed(2)).toBe("7.00");
});

it("restituye el canje completo si una anulación parcial deja consumo insuficiente", async () => {
  const customer = await user("CUSTOMER"), waiter = await user("WAITER"), admin = await user("ADMIN"), table = await openTable(waiter.id);
  await db.user.update({ where: { id: customer.id }, data: { points: 100 } });
  const { order } = await createOrder(orderBody(table.qrToken, [await product("3.00"), await product("17.00")]), key(), customer.id, waiter);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await redeemPoints(account.id, { blocks: 1, version: account.version }, key(), customer);
  const item = order.items.find(i => i.price === "17.00")!;
  await changeItem(item.id, "cancel", item.version, "Anulación parcial autorizada", admin);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(100);
  expect((await db.attention.findUniqueOrThrow({ where: { id: account.id } })).discount.toFixed(2)).toBe("0.00");
});

it("permite recobrar por plato tras reembolso completo y conserva el historial", async () => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter);
  await openShift({ opening: "0.00" }, key(), admin);
  const input = { amount: "20.00", method: "EFECTIVO", itemIds: [order.items[0].id] };
  const payment = await payOrder(order.id, input, key(), admin);
  const refundKey = key();
  await refundPayment(payment.id, { amount: "20.00", reason: "Corregir medio de pago", reduceCharge: false }, refundKey, admin);
  await refundPayment(payment.id, { amount: "20.00", reason: "Corregir medio de pago", reduceCharge: false }, refundKey, admin);
  const split = await splitAccount(order.attentionId!, { groups: [{ name: "Cliente", itemIds: input.itemIds }] }, admin);
  expect(split.total).toBe("20.00");
  const paymentKey = key();
  await payOrder(order.id, input, paymentKey, admin);
  await payOrder(order.id, input, paymentKey, admin);
  expect(await db.payment.count({ where: { orderId: order.id } })).toBe(2);
  expect(await db.refund.count({ where: { paymentId: payment.id } })).toBe(1);
  expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).allocation).toEqual(input.itemIds);
});

it("la división por platos respeta el saldo tras anular parte de un consumo con descuento", async () => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("5.00"), await product("10.00")]), key(), undefined, waiter);
  const account = await db.attention.findUniqueOrThrow({ where: { id: order.attentionId! } });
  await setDiscount(account.id, { version: account.version, amount: "8.00", reason: "Cortesía autorizada" }, admin);
  const canceled = order.items.find(item => item.price === "10.00")!;
  await changeItem(canceled.id, "cancel", canceled.version, "Anulación parcial autorizada", admin);
  const remaining = order.items.find(item => item.id !== canceled.id)!;
  const split = await splitAccount(account.id, { groups: [{ name: "Persona 1", itemIds: [remaining.id] }] }, admin);
  expect(split).toMatchObject({ total: "0.00", groups: [{ amount: "0.00" }] });
});
it("mantiene reservados los platos hasta reembolsar todas las partes del cobro", async () => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  const first = (await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter)).order;
  const second = (await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter)).order;
  await openShift({ opening: "0.00" }, key(), admin);
  const itemIds = [first.items[0].id, second.items[0].id];
  const payment = await payOrder(first.id, { amount: "40.00", method: "EFECTIVO", itemIds }, key(), admin);
  const parts = await db.payment.findMany({ where: { orderId: { in: [first.id, second.id] } } });
  expect(parts).toHaveLength(2);
  await refundPayment(payment.id, { amount: "20.00", reason: "Corregir cobro dividido", reduceCharge: false }, key(), admin);
  await expectStatus(payOrder(first.id, { amount: "20.00", method: "EFECTIVO", itemIds: [first.items[0].id] }, key(), admin), 409);
  const remaining = parts.find(p => p.id !== payment.id)!;
  await refundPayment(remaining.id, { amount: "20.00", reason: "Corregir cobro dividido", reduceCharge: false }, key(), admin);
  await payOrder(first.id, { amount: "40.00", method: "EFECTIVO", itemIds }, key(), admin);
  expect((await db.attention.findUniqueOrThrow({ where: { id: first.attentionId! } })).status).toBe("PAID");
});

it("un lote de cocina falla completo si uno de los platos cambió", async () => {
  const waiter = await user("WAITER"), kitchen = await user("KITCHEN"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("10.00"), await product("15.00")]), key(), undefined, waiter);
  const items = await db.orderItem.findMany({ where: { orderId: order.id } });
  await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: "PREPARING" } });
  await expectStatus(readyBatch(items.map((item, i) => ({ id: item.id, version: i ? 999 : item.version })), kitchen), 409);
  expect(await db.orderItem.count({ where: { orderId: order.id, status: "READY" } })).toBe(0);
  await readyBatch(items.map(item => ({ id: item.id, version: item.version })), kitchen);
  expect(await db.orderItem.count({ where: { orderId: order.id, status: "READY" } })).toBe(2);
  // Un solo aviso por comanda, no uno por plato (antes sonaban dos campanas seguidas).
  const notices = await db.notification.findMany({ where: { userId: waiter.id, orderId: order.id, title: { contains: "listos para recoger" } } });
  expect(notices).toHaveLength(1);
});

it("el ticket conserva precios y serie sin duplicar emisión", async () => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id), p = await product("20.00");
  const { order } = await createOrder(orderBody(table.qrToken, [p]), key(), undefined, waiter);
  await openShift({ opening: "0.00" }, key(), admin);
  await payOrder(order.id, { amount: "20.00", method: "EFECTIVO" }, key(), admin);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  const series = await db.documentSeries.create({ data: { type: "TICKET", series: `T${Date.now().toString().slice(-8)}` } });
  const data = { type: "TICKET", seriesId: series.id }, requestKey = key();
  const doc = await issueDocument(account.id, data, requestKey, admin);
  await issueDocument(account.id, data, requestKey, admin);
  await db.product.update({ where: { id: p.id }, data: { name: "Nombre posterior", price: "99.00" } });
  const saved = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
  expect(saved.status).toBe("INTERNAL");
  expect(saved.snapshot).toMatchObject({ total: "20.00", items: [{ name: p.name, unitPrice: "20.00" }] });
  expect((await db.documentSeries.findUniqueOrThrow({ where: { id: series.id } })).sequence).toBe(1);
});
it("el titular canjea puntos una sola vez y un tercero no puede usar su cuenta", async () => {
  const waiter = await user("WAITER"), customer = await user("CUSTOMER"), stranger = await user("CUSTOMER"), table = await openTable(waiter.id);
  await db.user.update({ where: { id: customer.id }, data: { points: 200 } });
  await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), customer.id, waiter);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } }), requestKey = key();
  await expectStatus(redeemPoints(account.id, { blocks: 1, version: account.version }, key(), stranger), 404);
  await redeemPoints(account.id, { blocks: 1, version: account.version }, requestKey, customer);
  await redeemPoints(account.id, { blocks: 1, version: account.version }, requestKey, customer);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(100);
  expect((await db.attention.findUniqueOrThrow({ where: { id: account.id } })).discount.toFixed(2)).toBe("5.00");
});
it("el conteo rechaza una versión obsoleta y no duplica ajustes", async () => {
  const admin = await user("ADMIN"), stock = await ingredient("10.000"), requestKey = key();
  const input = { ingredientId: stock.id, version: 0, counted: "8.000", reason: "Conteo físico diario" };
  await physicalCount(input, requestKey, admin);
  await physicalCount(input, requestKey, admin);
  await expectStatus(physicalCount({ ...input, counted: "7.000" }, key(), admin), 409);
  expect(await db.stockMovement.count({ where: { ingredientId: stock.id, kind: "CONTEO" } })).toBe(1);
});

it("deshacer respeta los diez segundos y el acuse del mozo", async () => {
  const waiter = await user("WAITER"), kitchen = await user("KITCHEN"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("10.00")]), key(), undefined, waiter);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  await db.orderItem.update({ where: { id: item.id }, data: { status: "PREPARING", preparedAt: new Date() } });
  await undoItem(item.id, item.version, kitchen);
  expect((await db.orderItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("PENDING");
  await db.orderItem.update({ where: { id: item.id }, data: { status: "READY", readyAt: new Date(Date.now() - 11000) } });
  await expectStatus(undoItem(item.id, item.version + 1, kitchen), 409);
  await db.orderItem.update({ where: { id: item.id }, data: { readyAt: new Date(), acknowledgedAt: new Date() } });
  await expectStatus(undoItem(item.id, item.version + 1, kitchen), 409);
});

it("al unir cuentas conserva descuentos y la división suma exactamente el neto", async () => {
  const waiter = await user("WAITER"), admin = await user("ADMIN"), a = await openTable(waiter.id), b = await openTable(waiter.id);
  await createOrder(orderBody(a.qrToken, [await product("10.01")]), key(), undefined, waiter);
  await createOrder(orderBody(b.qrToken, [await product("20.00")]), key(), undefined, waiter);
  const source = await db.attention.findFirstOrThrow({ where: { tableId: a.id } });
  const target = await db.attention.findFirstOrThrow({ where: { tableId: b.id } });
  await setDiscount(source.id, { version: source.version, amount: "1.00", reason: "Cortesía autorizada" }, admin);
  await setDiscount(target.id, { version: target.version, amount: "2.00", reason: "Cortesía autorizada" }, admin);
  const fresh = await db.attention.findUniqueOrThrow({ where: { id: source.id } });
  await moveAttention(source.id, { targetTableId: b.id, version: fresh.version, merge: true, reason: "Unir grupo familiar" }, admin);
  const items = await db.orderItem.findMany({ where: { order: { attentionId: target.id } } });
  const split = await splitAccount(target.id, { groups: items.map((item, i) => ({ name: `Persona ${i}`, itemIds: [item.id] })) }, admin);
  expect(split.total).toBe("27.01");
  expect(split.groups.reduce((sum, g) => sum + Math.round(Number(g.amount) * 100), 0)).toBe(2701);
});
it("recibe una compra parcialmente sin duplicar stock y calcula el costo ponderado", async () => {
  const admin = await user("ADMIN"), stock = await ingredient("0.000");
  const supplier = await db.supplier.create({ data: { name: "Proveedor QA" } });
  const purchase = await createPurchase({ supplierId: supplier.id, lines: [{ ingredientId: stock.id, quantity: "10", unitCost: "2.0000" }] }, key(), admin);
  const input = { version: 0, lines: [{ id: purchase.lines[0].id, quantity: "4" }] }, receiptKey = key();
  await receivePurchase(purchase.id, input, receiptKey, admin);
  await receivePurchase(purchase.id, input, receiptKey, admin);
  expect((await db.ingredient.findUniqueOrThrow({ where: { id: stock.id } })).stock.toFixed(3)).toBe("4.000");
  await receivePurchase(purchase.id, { version: 1, lines: [{ id: purchase.lines[0].id, quantity: "6" }] }, key(), admin);
  expect((await db.purchase.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe("RECEIVED");
  expect((await db.ingredient.findUniqueOrThrow({ where: { id: stock.id } })).averageCost.toFixed(4)).toBe("2.0000");
});

it("valida extras obligatorios, conserva precio y descuenta la receta del modificador", async () => {
  const waiter = await user("WAITER"), table = await openTable(waiter.id), stock = await ingredient("10.000");
  const p = await product("10.00", [{ ingredientId: stock.id, quantity: "1.000" }]);
  const group = await db.modifierGroup.create({ data: { productId: p.id, name: "Extra", minimum: 1, maximum: 1, options: { create: [{ name: "Porción extra", priceExtra: "1.50", ingredientId: stock.id, quantity: "2.000" }] } }, include: { options: true } });
  const body = orderBody(table.qrToken, [p], 2);
  await expectStatus(createOrder(body, key(), undefined, waiter), 422);
  const { order } = await createOrder({ ...body, items: body.items.map(item => ({ ...item, optionIds: [group.options[0].id] })) }, key(), undefined, waiter);
  expect(order.total).toBe("23.00");
  expect((await db.ingredient.findUniqueOrThrow({ where: { id: stock.id } })).stock.toFixed(3)).toBe("4.000");
  await db.modifierOption.update({ where: { id: group.options[0].id }, data: { priceExtra: "3.00" } });
  expect((await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } })).price.toFixed(2)).toBe("11.50");
});

it("cobra el neto descontado y reembolsa una sola vez con reverso de puntos", async () => {
  const waiter = await user("WAITER"), admin = await user("ADMIN"), customer = await user("CUSTOMER"), table = await openTable(waiter.id);
  await openShift({ opening: "0.00" }, key(), admin);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), customer.id, waiter);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await setDiscount(account.id, { version: 0, amount: "5.00", reason: "Atención comercial" }, admin);
  const payment = await payOrder(order.id, { amount: "15.00", method: "EFECTIVO" }, key(), admin);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(15);
  const refundKey = key();
  await refundPayment(payment.id, { amount: "5.00", reason: "Devolución autorizada", reduceCharge: true }, refundKey, admin);
  await refundPayment(payment.id, { amount: "5.00", reason: "Devolución autorizada", reduceCharge: true }, refundKey, admin);
  expect(await db.refund.count({ where: { paymentId: payment.id } })).toBe(1);
  expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).points).toBe(10);
});

it("produce una preparación con kardex compensado e idempotencia", async () => {
  const admin = await user("ADMIN"), raw = await ingredient("10.000"), result = await ingredient("0.000");
  await db.ingredient.update({ where: { id: raw.id }, data: { averageCost: "3.0000" } });
  await db.ingredient.update({ where: { id: result.id }, data: { isPreparation: true } });
  await db.preparationRecipe.create({ data: { preparationId: result.id, ingredientId: raw.id, quantity: "2.000" } });
  const operationKey = key();
  await produce({ preparationId: result.id, quantity: "2.000", reason: "Lote de prueba" }, operationKey, admin);
  await produce({ preparationId: result.id, quantity: "2.000", reason: "Lote de prueba" }, operationKey, admin);
  expect((await db.ingredient.findUniqueOrThrow({ where: { id: raw.id } })).stock.toFixed(3)).toBe("6.000");
  expect((await db.ingredient.findUniqueOrThrow({ where: { id: result.id } })).stock.toFixed(3)).toBe("2.000");
});

it("supervisión autoriza descuentos con motivo y un mozo no puede concederlos", async () => {
  const waiter = await user("WAITER"), supervisor = await user("SUPERVISOR"), table = await openTable(waiter.id);
  await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter);
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await expectStatus(setDiscount(account.id, { version: 0, amount: "5.00", reason: "Atención comercial" }, waiter), 403);
  await setDiscount(account.id, { version: 0, amount: "5.00", reason: "Atención comercial" }, supervisor);
  expect((await db.attention.findUniqueOrThrow({ where: { id: account.id } })).discount.toFixed(2)).toBe("5.00");
});
