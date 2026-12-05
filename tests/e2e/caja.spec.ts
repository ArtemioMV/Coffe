import { test, expect } from "@playwright/test";

test("caja: turno, cuenta por cobrar, partes iguales, pago mixto con vuelto y arqueo", async ({ page, playwright, baseURL }) => {
  const login = async (email: string) => {
    const context = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    expect((await context.post("/api/v1/auth/login", { data: { email, password: process.env.SEED_PASSWORD } })).status()).toBe(200);
    return context;
  };
  const admin = await login("admin@restaurante.test");
  const waiter = await login("mozo@restaurante.test");

  // El mozo toma un pedido de 2 humitas (S/ 24.00): nace confirmado y suma a la cuenta.
  const table = await (await admin.post("/api/v1/tables", { data: { name: `CJ-${Date.now()}`, zone: "Pruebas", seats: 4 } })).json();
  expect((await waiter.post(`/api/v1/tables/${table.id}/open`, { data: {} })).status()).toBe(201);
  const menu = await (await waiter.get("/api/v1/menu")).json();
  const humitas = menu.categories.flatMap((c: { products: { name: string }[] }) => c.products).find((p: { name: string }) => p.name === "Humitas de la casa");
  const created = await waiter.post("/api/v1/orders", {
    data: { tableToken: table.qrToken, items: [{ productId: humitas.id, quantity: 2, expectedPrice: humitas.price }] },
    headers: { "Idempotency-Key": crypto.randomUUID() }
  });
  expect(created.status(), await created.text()).toBe(201);
  const orderId = (await created.json()).order.id;

  // El cajero entra directo a la pestaña Caja.
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("caja@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Caja", level: 1 })).toBeVisible();

  // Espera a que cargue el estado del turno antes de decidir si hay que abrirlo.
  await expect(page.getByText(/Abierto desde|Sin turno abierto/)).toBeVisible();
  const openShift = page.getByRole("button", { name: "Abrir turno", exact: true });
  if (await openShift.isVisible()) {
    await page.getByLabel("Fondo inicial en efectivo (S/)").fill("100.00");
    await openShift.click();
  }
  await expect(page.getByText(/Abierto desde/)).toBeVisible();

  // Controles de formulario con un solo tamaño y casillas pequeñas.
  const sizes = await page.evaluate(() => ({
    checkbox: Math.round(document.querySelector<HTMLElement>(".cash-list input[type=checkbox]")!.getBoundingClientRect().height),
    search: Math.round(document.querySelector<HTMLElement>(".cash-list input[type=search]")!.getBoundingClientRect().height)
  }));
  expect(sizes.checkbox).toBeLessThanOrEqual(22);
  expect(sizes.search).toBeGreaterThanOrEqual(36);

  await page.getByPlaceholder("Buscar mesa o pedido").fill(table.name);
  await page.getByRole("button", { name: new RegExp(`Mesa ${table.name}`) }).click();
  const detail = page.locator(".cash-detail");
  await expect(detail.getByRole("heading", { name: `Mesa ${table.name}` })).toBeVisible();
  await expect(detail.locator(".cash-totals .is-due")).toContainText("S/ 24.00");
  await expect(detail.locator(".cash-totals")).toContainText("IGV incluido");

  // Partes iguales: 2 × S/ 12.00. La primera se paga en efectivo con vuelto.
  // Ventana flotante: elegir una parte la cierra y deja el importe en el cobro.
  await detail.getByRole("button", { name: "Partes iguales", exact: true }).click();
  const split = page.getByRole("dialog", { name: "Dividir en partes iguales" });
  await split.getByRole("button", { name: "Cobrar esta parte" }).first().click();
  await expect(split).toHaveCount(0);
  await expect(detail.getByLabel("Importe a cobrar (S/)")).toHaveValue("12.00");
  await detail.getByLabel("Recibido en efectivo (S/)").fill("5");
  await expect(detail.getByRole("button", { name: "Confirmar pago de S/ 12.00" })).toBeDisabled();
  await detail.getByLabel("Recibido en efectivo (S/)").fill("20");
  await expect(detail.locator(".payment-change-box")).toContainText("S/ 8.00");
  await detail.getByRole("button", { name: "Confirmar pago de S/ 12.00" }).click();
  await expect(detail.locator(".cash-totals .is-due")).toContainText("S/ 12.00");

  // La otra mitad con Yape: exige número de operación.
  await detail.getByText("Yape", { exact: true }).click();
  await detail.getByLabel("N.° de operación o voucher").fill("OP-123");
  await detail.getByRole("button", { name: "Confirmar pago de S/ 12.00" }).click();

  // Saldada: sale de pendientes y se ve con sus dos pagos al mostrar las pagadas.
  await expect(page.locator(".cash-accounts").getByRole("button", { name: new RegExp(`Mesa ${table.name}`) })).toHaveCount(0);
  await page.getByText("Mostrar también las cuentas pagadas sin cerrar").click();
  await page.getByRole("button", { name: new RegExp(`Mesa ${table.name}`) }).click();
  await expect(detail.locator(".cash-payments")).toContainText("Yape · OP-123");
  await expect(detail.locator(".cash-payments")).toContainText("Efectivo");

  // El recobro por platos funciona incluso tras dos correcciones completas del mismo consumo.
  expect((await admin.post("/api/v1/cash/shifts", { data: { opening: "0.00" }, headers: { "Idempotency-Key": crypto.randomUUID() } })).status()).toBe(201);
  for (let correction = 0; correction < 2; correction++) {
    const finance = await (await admin.get("/api/v1/operations/finance")).json();
    for (const payment of finance.payments.filter((p: { orderId: string; refunds: unknown[] }) => p.orderId === orderId && p.refunds.length === 0)) {
      expect((await admin.post(`/api/v1/operations/payments/${payment.id}/refund`, { data: { amount: payment.amount, reason: "Corrección verificada de cobro", reduceCharge: false }, headers: { "Idempotency-Key": crypto.randomUUID() } })).status()).toBe(200);
    }
    await page.getByRole("button", { name: "Actualizar", exact: true }).click();
    await expect(detail.locator(".cash-totals .is-due")).toContainText("S/ 24.00");
    await detail.getByRole("button", { name: "Dividir por platos", exact: true }).click();
    const parts = page.getByRole("dialog", { name: "Dividir cuenta por platos", exact: true });
    await parts.getByRole("button", { name: "Calcular partes", exact: true }).click();
    await parts.getByRole("button", { name: "Cobrar persona 1", exact: true }).click();
    await expect(detail.locator(".cash-totals .is-due")).toContainText("S/ 0.00");
  }

  // Cierre de turno con arqueo a ciegas.
  await page.getByRole("button", { name: "Cerrar turno y arquear" }).click();
  await page.getByRole("button", { name: "Confirmar cierre" }).click();
  await expect(page.getByRole("heading", { name: "Diferencia del arqueo" })).toBeVisible();

  await admin.dispose();
  await waiter.dispose();
});
