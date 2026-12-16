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
  // Serie de ticket interno (la semilla no trae series) para emitir el comprobante desde caja.
  const ticketSeries = `T${Date.now().toString(36).slice(-6).toUpperCase()}`;
  const seriesCreated = await admin.post("/api/v1/operations/master/series", { data: { type: "TICKET", series: ticketSeries } });
  expect(seriesCreated.ok(), await seriesCreated.text()).toBe(true);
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

  // Controles de formulario con un solo tamaño: el selector «Por cobrar / Pagadas» mide lo mismo que el buscador
  // (su caja con borde, .search-field; el campo de dentro no lleva borde).
  const sizes = await page.evaluate(() => ({
    choice: Math.round(document.querySelector<HTMLElement>(".cash-list .choice")!.getBoundingClientRect().height),
    search: Math.round(document.querySelector<HTMLElement>(".cash-list .search-field")!.getBoundingClientRect().height)
  }));
  expect(sizes.search).toBeGreaterThanOrEqual(36);
  expect(sizes.choice).toBe(sizes.search);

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
  await detail.getByRole("button", { name: "Exacto", exact: true }).click();
  await expect(detail.getByLabel("Recibido en efectivo (S/)")).toHaveValue("12.00");

  // La otra mitad con Yape: exige número de operación.
  await detail.getByText("Yape", { exact: true }).click();
  await detail.getByLabel("N.° de operación o voucher").fill("OP-123");
  await detail.getByRole("button", { name: "Confirmar pago de S/ 12.00" }).click();

  // Saldada: sale de pendientes y se ve con sus dos pagos al mostrar las pagadas.
  // La cuenta recién saldada sigue abierta en pantalla (para emitir su comprobante sin buscarla) y pasa a «Pagadas por cerrar».
  await expect(detail.locator(".cash-totals .is-due")).toContainText("S/ 0.00");
  await expect(detail.getByRole("heading", { name: "Comprobante", exact: true })).toBeVisible();
  const listed = page.locator(".cash-accounts").getByRole("button", { name: new RegExp(`Mesa ${table.name}`) });
  await page.getByText(/Pagadas por cerrar/).click();
  await expect(listed).toHaveCount(1);
  await page.getByText(/^Por cobrar \(/).click();
  await expect(listed).toHaveCount(0);
  await page.getByText(/Pagadas por cerrar/).click();
  await page.getByRole("button", { name: new RegExp(`Mesa ${table.name}`) }).click();
  await expect(detail.locator(".cash-payments")).toContainText("Yape · OP-123");
  await expect(detail.locator(".cash-payments")).toContainText("Efectivo");

  // Comprobante desde el propio detalle de la cuenta pagada: el ticket interno no bloquea la boleta posterior.
  const comprobante = detail.locator(".cash-documents");
  await comprobante.getByText("Ticket interno", { exact: true }).click();
  await comprobante.getByRole("button", { name: "Emitir ticket interno", exact: true }).click();
  await expect(page.locator(".toast").filter({ hasText: "Ticket interno registrado." })).toBeVisible();
  await expect(comprobante.locator(".cash-document-list")).toContainText(`Ticket interno ${ticketSeries}-1`);
  // Con facturación electrónica configurada queda la boleta; sin ella, la caja ve por qué no se ofrece.
  await expect(comprobante.getByText(/^Boleta$|^Boleta y factura se habilitan/).first()).toBeVisible();
  await expect(comprobante.getByText("Ticket interno", { exact: true })).toHaveCount(0);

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

  // El cierre muestra el importe esperado y conserva el resultado para consultas posteriores.
  await page.getByRole("button", { name: "Cerrar turno y arquear" }).click();
  const closeDialog = page.getByRole("dialog", { name: "Cerrar turno y arquear" });
  await expect(closeDialog).toBeVisible();
  const countedCash = closeDialog.getByRole("spinbutton", { name: "Efectivo contado (S/)" });
  await expect(countedCash).toHaveAccessibleDescription(/Esperado\s+S\/\s*/);
  await countedCash.fill("0.00");
  await page.getByRole("spinbutton", { name: "Yape conciliado (S/)" }).fill("0.00");
  await page.getByRole("button", { name: "Confirmar cierre" }).click();
  await expect(closeDialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Diferencia del arqueo" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Mis arqueos", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Mis arqueos" });
  await expect(history).toContainText("Con diferencia");
  await expect(history.getByRole("columnheader", { name: "Esperado" })).toBeHidden();
  const detailSummary = history.locator("summary").first();
  await detailSummary.focus();
  await page.keyboard.press("Enter");
  await expect(history.getByRole("columnheader", { name: "Esperado" })).toBeVisible();
  await expect(history.getByRole("columnheader", { name: "Contado" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");

  // Otra pestaña del mismo cajero cierra y abre un turno: el conteo anterior no se puede trasladar.
  const cashier = await login("caja@restaurante.test");
  const open = () => cashier.post("/api/v1/cash/shifts", { data: { opening: "10.00" }, headers: { "Idempotency-Key": crypto.randomUUID() } });
  await openShift.click();
  await page.getByRole("button", { name: "Cerrar turno y arquear" }).click();
  await countedCash.fill("10.00");
  const { shift } = await (await cashier.get("/api/v1/cash/shifts")).json();
  const close = (id: string, version: number, opening: string) => cashier.post(`/api/v1/cash/shifts/${id}/close`, { data: { version, counted: { EFECTIVO: opening } } });
  expect((await close(shift.id, shift.version, shift.opening)).status()).toBe(200);
  const opened = await open();
  expect(opened.status()).toBe(201);
  await page.getByRole("button", { name: "Confirmar cierre" }).click();
  await expect(countedCash).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar turno y arquear" })).toBeVisible();
  const replacement = await opened.json();
  expect((await close(replacement.id, replacement.version, replacement.opening)).status()).toBe(200);
  await cashier.dispose();

  await admin.dispose();
  await waiter.dispose();
});
