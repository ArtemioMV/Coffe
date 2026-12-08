import { afterAll, describe, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { openShift, closeShift, currentShift, shiftHistory } from "@/modules/caja/shifts";
import { paymentBalance, payOrder } from "@/modules/caja/service";
import { refundPayment } from "@/modules/caja/refunds";
import { createOrder } from "@/modules/pedidos/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());
describe("turno y arqueo", () => {
  it("reconcilia una devolución digital en el turno que la registró", async () => {
    const waiter = await user("WAITER"), cashier = await user("CASHIER"), supervisor = await user("SUPERVISOR");
    const table = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(table.qrToken, [await product("12.00")]), key(), undefined, waiter);
    const saleShift = await openShift({ opening: "10.00" }, key(), cashier);
    const payment = await payOrder(order.id, { amount: "12.00", method: "YAPE", reference: "QA-123" }, key(), cashier);
    const refundShift = await openShift({ opening: "0.00" }, key(), supervisor);
    await refundPayment(payment.id, { amount: "12.00", reason: "Corrección de cobro", reduceCharge: false }, key(), supervisor);
    expect((await currentShift(cashier))?.expected).toMatchObject({ EFECTIVO: "10.00", YAPE: "12.00" });
    expect((await currentShift(supervisor))?.expected).toMatchObject({ EFECTIVO: "0.00", YAPE: "-12.00" });
    const closed = await closeShift(refundShift.id, { version: refundShift.version, counted: { YAPE: "-12.00" }, expected: { YAPE: "-12.00" } }, supervisor);
    expect(closed.outcome).toBe("BALANCED");
    expect((await currentShift(cashier))?.id).toBe(saleShift.id);
  });

  it("rechaza un saldo exacto desactualizado y acepta el saldo vigente hasta el céntimo", async () => {
    const waiter = await user("WAITER"), cashier = await user("CASHIER"), other = await user("ADMIN");
    const table = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(table.qrToken, [await product("10.01")]), key(), undefined, waiter);
    const cashShift = await openShift({ opening: "0" }, key(), cashier);
    await openShift({ opening: "0" }, key(), other);
    const quote = await paymentBalance(order.id, cashier);
    await payOrder(order.id, { amount: "0.02", method: "EFECTIVO" }, key(), other);
    await expectStatus(payOrder(order.id, { amount: quote.due, expectedDue: quote.due, method: "EFECTIVO" }, key(), cashier), 409);
    const latest = await paymentBalance(order.id, cashier);
    expect(latest.due).toBe("9.99");
    const payment = await payOrder(order.id, { amount: latest.due, expectedDue: latest.due, method: "EFECTIVO" }, key(), cashier);
    expect(payment.amount.toFixed(2)).toBe("9.99");
    expect(await paymentBalance(order.id, cashier)).toEqual({ due: "0.00" });
    const closed = await closeShift(cashShift.id, { version: cashShift.version, counted: { EFECTIVO: "9.99" } }, cashier);
    expect(closed.outcome).toBe("BALANCED");
    expect((await shiftHistory(cashier, 1)).shifts[0].outcome).toBe("BALANCED");
  });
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
    expect((await currentShift(cashier))?.expected).toMatchObject({ EFECTIVO: "30.00" });
    await expectStatus(closeShift(shift.id, { version: 0, counted: { EFECTIVO: "29.50" }, expected: { EFECTIVO: "20.00" } }, cashier), 409);
    const closed = await closeShift(shift.id, { version: 0, counted: { EFECTIVO: "29.50" } }, cashier);
    expect(closed.expected).toMatchObject({ EFECTIVO: "30.00" });
    expect(closed.difference).toMatchObject({ EFECTIVO: "-0.50" });
    expect((await shiftHistory(cashier, 1)).shifts[0]).toMatchObject({ id: shift.id, outcome: "DIFFERENCE", expected: { EFECTIVO: "30.00" }, counted: { EFECTIVO: "29.50" } });
    expect((await shiftHistory(await user("CASHIER"), 1)).shifts).toEqual([]);
    expect((await payOrder(order.id, cash, paymentKey, cashier)).id).toBe(payment.id);
    await expectStatus(closeShift(shift.id, { version: 0, counted: { EFECTIVO: "30.00" } }, cashier), 409);
  });
});
