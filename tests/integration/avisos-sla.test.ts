import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { validationAlerts, pickupAlerts } from "../../apps/worker/src/alerts";
import { changeItem } from "@/modules/pedidos/items";
import { createOrder, changeOrder } from "@/modules/pedidos/service";
import { key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());
it("escala pedidos QR a los 2 y 5 minutos una sola vez y deja de alertar al resolver", async () => {
  const waiter = await user("WAITER"), admin = await user("ADMIN");
  const table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product()]), key());
  const created = new Date(Date.now() - 301000);
  await db.order.update({ where: { id: order.id }, data: { createdAt: created } });
  await validationAlerts(); await validationAlerts();
  expect(await db.notification.count({ where: { userId: waiter.id, eventId: `validation_${order.id}_120` } })).toBe(1);
  expect(await db.notification.count({ where: { userId: admin.id, eventId: `validation_${order.id}_300` } })).toBe(1);
  await changeOrder(order.id, "reject", order.version, "Cliente se retiró", waiter);
  await validationAlerts();
  expect(await db.notification.count({ where: { userId: waiter.id, eventId: `validation_${order.id}_120` } })).toBe(1);
});

it("recuerda un plato listo con la comanda aún en preparación y el acuse detiene el aviso sin entregarlo", async () => {
  const waiter = await user("WAITER"), kitchen = await user("KITCHEN"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product(), await product()]), key(), undefined, waiter);
  const item = order.items[0];
  await changeItem(item.id, "prepare", 0, "", kitchen);
  await changeItem(item.id, "ready", 1, "", kitchen);
  await db.orderItem.update({ where: { id: item.id }, data: { readyAt: new Date(Date.now() - 65000) } });
  await pickupAlerts(); await pickupAlerts();
  expect(await db.notification.count({ where: { itemId: item.id, eventId: `pickup_${item.id}_60`, userId: waiter.id } })).toBe(1);
  await changeItem(item.id, "acknowledge", 2, "", waiter);
  await pickupAlerts(new Date(Date.now() + 120000));
  expect(await db.notification.count({ where: { eventId: `pickup_${item.id}_120` } })).toBe(0);
  expect((await db.orderItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("READY");
});
