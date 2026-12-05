import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { createOrder, changeOrder } from "@/modules/pedidos/service";
import { changeItem } from "@/modules/pedidos/items";
import { setDiscount } from "@/modules/caja/accounts";
import { payOrder } from "@/modules/caja/service";
import { openShift } from "@/modules/caja/shifts";
import { key, openTable, orderBody, product, user, expectStatus } from "./helpers";

afterAll(() => db.$disconnect());
it.each(["plato", "comanda"])("no permite anular una %s sin pago propio si deja sobrepagada la cuenta compartida", async kind => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  const first = (await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter)).order;
  const second = (await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter)).order;
  const account = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await setDiscount(account.id, { version: account.version, amount: "30.00", reason: "Descuento de grupo autorizado" }, admin);
  await openShift({ opening: "0.00" }, key(), admin);
  await payOrder(second.id, { amount: "5.00", method: "EFECTIVO" }, key(), admin);
  expect(await db.payment.count({ where: { orderId: first.id } })).toBe(0);
  await expectStatus(kind === "plato"
    ? changeItem(first.items[0].id, "cancel", first.items[0].version, "Anulación de prueba", admin)
    : changeOrder(first.id, "cancel", first.version, "Anulación de prueba", admin), 409);
  expect((await db.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("PENDING");
});
