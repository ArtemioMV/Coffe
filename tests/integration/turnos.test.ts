import { afterAll, describe, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { openShift, closeShift } from "@/modules/caja/shifts";
import { payOrder } from "@/modules/caja/service";
import { createOrder } from "@/modules/pedidos/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());
describe("turno y arqueo", () => {
  it("exige apertura para cobrar y conserva la idempotencia tras cerrar", async () => {
    const waiter = await user("WAITER"), cashier = await user("CASHIER");
    const table = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(table.qrToken, [await product("10.00")]), key(), undefined, waiter);
    const paymentKey = key(), cash = { amount: "10.00", method: "EFECTIVO" };
    await expectStatus(payOrder(order.id, cash, paymentKey, cashier), 409);
    const shiftKey = key();
    const shift = await openShift({ opening: "20.00" }, shiftKey, cashier);
    expect((await openShift({ opening: "20.00" }, shiftKey, cashier)).id).toBe(shift.id);
    await expectStatus(openShift({ opening: "0.00" }, key(), cashier), 409);
    const payment = await payOrder(order.id, cash, paymentKey, cashier);
    const closed = await closeShift(shift.id, { version: 0, counted: { EFECTIVO: "29.50" } }, cashier);
    expect(closed.expected).toMatchObject({ EFECTIVO: "30.00" });
    expect(closed.difference).toMatchObject({ EFECTIVO: "-0.50" });
    expect((await payOrder(order.id, cash, paymentKey, cashier)).id).toBe(payment.id);
    await expectStatus(closeShift(shift.id, { version: 0, counted: { EFECTIVO: "30.00" } }, cashier), 409);
  });
});
