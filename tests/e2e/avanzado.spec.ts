import { test, expect } from "@playwright/test";

test("compras, extras, zonas, PIN, reportes y PWA utilizables", async ({ browser, playwright, baseURL }) => {
  test.setTimeout(120000);
  const admin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  expect((await admin.post("/api/v1/auth/login", { data: { email: "admin@restaurante.test", password: process.env.SEED_PASSWORD } })).status()).toBe(200);
  const stamp = Date.now();
  try {
    const stockResponse = await admin.post("/api/v1/inventory", { data: { name: `Materia ${stamp}`, unit: "kg", minimum: "1.000" } });
    expect(stockResponse.status()).toBe(201); const stock = await stockResponse.json();
    const supplierResponse = await admin.post("/api/v1/operations/master/supplier", { data: { name: `Proveedor ${stamp}` } });
    expect(supplierResponse.status()).toBe(200); const supplier = await supplierResponse.json();
    const purchaseResponse = await admin.post("/api/v1/operations/purchases", { data: { supplierId: supplier.id, lines: [{ ingredientId: stock.id, quantity: "10.000", unitCost: "2.0000" }] }, headers: { "Idempotency-Key": crypto.randomUUID() } });
    expect(purchaseResponse.status()).toBe(201); const purchase = await purchaseResponse.json();
    const receipt = { data: { version: 0, lines: [{ id: purchase.lines[0].id, quantity: "4.000" }] }, headers: { "Idempotency-Key": crypto.randomUUID() } };
    expect((await admin.post(`/api/v1/operations/purchases/${purchase.id}/receive`, receipt)).status()).toBe(200);
    expect((await admin.post(`/api/v1/operations/purchases/${purchase.id}/receive`, receipt)).status()).toBe(200);
    const category = (await (await admin.get("/api/v1/catalog")).json()).categories[0];
    const product = await (await admin.post("/api/v1/products", { data: { name: `Especial ${stamp}`, price: "10.00", categoryId: category.id, station: "KITCHEN" } })).json();
    expect((await admin.put(`/api/v1/operations/products/${product.id}/modifiers`, { data: { version: 0, groups: [{ name: "Complemento", minimum: 1, maximum: 1, options: [{ name: "Extra de prueba", priceExtra: "1.50" }] }] } })).status()).toBe(200);
    const table = await (await admin.post("/api/v1/tables", { data: { name: `AV-${stamp}`, zone: `Zona ${stamp}`, seats: 2 } })).json();
    const metadata = await (await admin.get("/api/v1/operations/metadata")).json();
    const waiter = metadata.users.find((u: { role: string }) => u.role === "WAITER");
    expect((await admin.post("/api/v1/operations/master/assignment", { data: { zoneId: table.zoneId, userId: waiter.id } })).status()).toBe(200);

    const guestPage = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
    try {
      await guestPage.goto(`/carta?mesa=${table.qrToken}`);
      const dish = guestPage.locator(".product-row").filter({ has: guestPage.getByRole("heading", { name: `Especial ${stamp}`, exact: true }) });
      await dish.getByRole("checkbox", { name: /Extra de prueba/ }).check();
      await dish.getByRole("button", { name: `Agregar Especial ${stamp}`, exact: true }).click();
      await guestPage.getByRole("button", { name: "Revisar pedido", exact: true }).click();
      await guestPage.getByRole("button", { name: "Enviar al mozo", exact: true }).click();
      await expect(guestPage).toHaveURL(/\/pedido\//);
      await expect(guestPage.getByRole("heading", { name: "Por confirmar", exact: true })).toBeVisible();
      await expect(guestPage.getByText("S/ 11.50", { exact: false }).first()).toBeVisible();
      expect(await guestPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    } finally { await guestPage.context().close(); }

    const pending = await admin.get("/api/v1/mozo/pedidos/pendientes");
    expect(pending.status()).toBe(200);
    const pendingText = await pending.text();
    expect(pendingText).not.toMatch(/trackingHash|requestHash|idempotencyKey|passwordHash/);
    const qrOrder = JSON.parse(pendingText).orders.find((o: { tableName: string }) => o.tableName === table.name);
    expect(qrOrder).toBeTruthy();
    const validated = await admin.post(`/api/v1/mozo/pedidos/${qrOrder.id}/validar`, { data: { version: qrOrder.version } });
    expect(validated.status()).toBe(200);
    const station = await admin.get("/api/v1/kds/estaciones/KITCHEN/items");
    expect(station.status()).toBe(200);
    expect(await station.text()).not.toMatch(/trackingHash|requestHash|idempotencyKey|recipeSnapshot/);

    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    try {
      expect((await client.post("/api/v1/auth/register", { data: { name: "Cliente QA", email: `cliente-${stamp}@restaurante.test`, password: process.env.SEED_PASSWORD } })).status()).toBe(200);
      expect((await client.post("/api/v1/mozo/pedidos", { data: {} })).status()).toBe(403);
      const food = (await (await client.get("/api/v1/menu")).json()).categories.flatMap((c: { products: { id: string; price: string; groups: unknown[] }[] }) => c.products).find((p: { groups: unknown[] }) => !p.groups.length);
      const customerOrder = await client.post("/api/v1/orders", { data: { tableToken: table.qrToken, items: [{ productId: food.id, expectedPrice: food.price, quantity: 1 }] }, headers: { "Idempotency-Key": crypto.randomUUID() } });
      expect(customerOrder.status()).toBe(201);
      const personal = await browser.newPage({ baseURL, storageState: await client.storageState(), viewport: { width: 390, height: 844 } });
      try {
        await personal.goto("/panel");
        await expect(personal.getByRole("button", { name: `Canjear en mesa ${table.name}`, exact: true })).toBeDisabled();
        expect(await personal.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      } finally { await personal.context().close(); }
    } finally { await client.dispose(); }

    const createdStaff = await admin.post("/api/v1/operations/staff", { data: { name: "Supervisor QA", email: `sup-${stamp}@restaurante.test`, password: process.env.SEED_PASSWORD, role: "SUPERVISOR" } });
    expect(createdStaff.status()).toBe(201); const supervisor = await createdStaff.json();
    expect((await admin.post(`/api/v1/operations/staff/${supervisor.id}/pin`, { data: { pin: "731946" } })).status()).toBe(200);
    const shared = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    try { expect((await shared.post("/api/v1/auth/pin", { data: { email: supervisor.email, pin: "731946" } })).status()).toBe(200); expect((await shared.get("/api/v1/operations/settings")).status()).toBe(403); expect((await shared.get("/api/v1/operations/metadata")).status()).toBe(200); } finally { await shared.dispose(); }

    const page = await browser.newPage({ baseURL, storageState: await admin.storageState(), viewport: { width: 390, height: 844 } });
    try {
      await page.goto("/panel?vista=operations");
      // Registrar compra abre su panel lateral; la lista de compras queda a la vista.
      await expect(page.getByRole("button", { name: "Registrar compra", exact: true })).toBeVisible();
      await expect(page.getByText(`Proveedor ${stamp}`, { exact: true }).first()).toBeVisible();
      await page.getByRole("button", { name: "Zonas, estaciones y plano", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Plano de mesas", exact: true })).toBeVisible();
      await page.getByRole("button", { name: `Mesa ${table.name}`, exact: true }).click();
      await page.getByLabel("Posición X", { exact: true }).fill("100");
      await page.getByRole("button", { name: "Guardar plano", exact: true }).click();
      // El resultado se avisa en la capa de avisos (también visible encima de ventanas abiertas).
      await expect(page.locator(".toast").filter({ hasText: "Cambios guardados." })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      expect((await admin.get(`/api/v1/operations/reports.csv?from=${today}&to=${today}`)).headers()["content-type"]).toContain("text/csv");
      expect((await admin.get("/manifest.webmanifest")).status()).toBe(200);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
      await page.context().setOffline(true);
      await page.goto("/panel");
      await expect(page.getByRole("heading", { name: "Sin conexión", exact: true })).toBeVisible();
      await page.context().setOffline(false);
    } finally { await page.context().close(); }
  } finally { await admin.dispose(); }
});
