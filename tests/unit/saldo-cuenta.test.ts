import { describe, expect, it } from "vitest";
import { accountKey, accountTotals } from "../../apps/web/src/modules/cuentas/account-due";
import type { Order } from "../../apps/web/src/lib/client";

/** Comanda mínima para el cálculo; el resto de campos no interviene. */
const order = (over: Partial<Order>): Order => ({
  id: "o1", number: 1, accountId: "o1", accountNumber: 1, round: 1, tableName: "1", attentionId: "a1",
  status: "DELIVERED", version: 1, total: "0.00", paid: "0.00", createdAt: "2026-12-08T12:00:00Z",
  guestName: "", notes: "", acknowledgedAt: null, items: [], accountDiscount: "0.00", accountTip: "0.00", ...over
});

/** Pedidos, Mesas y Caja muestran el saldo con esta función; debe dar lo mismo que accountBalance del servidor. */
describe("saldo de la cuenta en pantalla", () => {
  it("suma comandas confirmadas, resta descuento y suma propina y recargo", () => {
    const group = [order({ total: "40.00", accountDiscount: "5.00", accountTip: "3.50" }), order({ id: "o2", round: 2, total: "10.00", paid: "20.00" })];
    expect(accountTotals(group)).toMatchObject({ consumption: 5000, discount: 500, charges: 350, total: 4850, paid: 2000, due: 2850 });
  });

  it("una comanda por confirmar no suma a la cuenta", () => {
    const group = [order({ total: "30.00" }), order({ id: "o2", status: "AWAITING_WAITER", total: "12.00" })];
    expect(accountTotals(group).due).toBe(3000);
  });

  it("el descuento no puede dejar la cuenta en negativo (tope en el consumo, como el servidor)", () => {
    // Antes Pedidos restaba el descuento completo y Mesas no le ponía tope: el saldo variaba entre pantallas.
    const group = [order({ total: "20.00", accountDiscount: "25.00", accountTip: "2.00" })];
    expect(accountTotals(group)).toMatchObject({ discount: 2000, total: 200, due: 200 });
  });

  it("sin consumo confirmado no cobra propina ni recargo", () => {
    expect(accountTotals([order({ status: "AWAITING_WAITER", total: "15.00", accountTip: "4.00" })]).due).toBe(0);
  });

  it("cuenta lo pagado en todas las comandas, aunque una se haya anulado después", () => {
    // Antes Mesas solo miraba los pagos de comandas activas y mostraba saldo de más.
    const group = [order({ total: "30.00" }), order({ id: "o2", round: 2, status: "CANCELLED", total: "10.00", paid: "10.00" })];
    expect(accountTotals(group)).toMatchObject({ total: 3000, paid: 1000, due: 2000 });
  });

  it("la cuenta se identifica por la atención de la mesa", () => {
    expect(accountKey(order({ attentionId: "a9", accountId: "o1" }))).toBe("a9");
    expect(accountKey(order({ attentionId: null, accountId: "o7" }))).toBe("o7");
  });
});
