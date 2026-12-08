import { test, expect, type APIRequestContext } from "@playwright/test";

test("dos estaciones, sesión QR, precuenta, turno de caja y liberación por mozo", async ({ browser, playwright, baseURL }) => {
  const contexts: APIRequestContext[] = [];
  const staff: Record<string, APIRequestContext> = {};
  try {
    for (const [role, email] of Object.entries({ admin: "admin", waiter: "mozo", kitchen: "cocina", cashier: "caja" })) {
      const context = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
      contexts.push(context); staff[role] = context;
      expect((await context.post("/api/v1/auth/login", { data: { email: `${email}@restaurante.test`, password: process.env.SEED_PASSWORD } })).status()).toBe(200);
    }
    const guest = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    contexts.push(guest);
    const table = await (await staff.admin.post("/api/v1/tables", { data: { name: `FL-${Date.now()}`, zone: "Pruebas", seats: 4 } })).json();
    expect((await staff.waiter.post(`/api/v1/tables/${table.id}/open`, { data: {} })).status()).toBe(201);
    const session = await (await guest.post(`/api/v1/public/table-session/${table.qrToken}`, { data: {}, headers: { "Idempotency-Key": crypto.randomUUID() } })).json();
    const auth = { Authorization: `Bearer ${session.token}` };
    const menu = await (await guest.get("/api/v1/menu")).json();
    const food = menu.categories[0].products[0];
    const drinkResponse = await staff.admin.post("/api/v1/products", { data: { name: "Bebida QA", categoryId: menu.categories[0].id, station: "BAR", price: "5.00" } });
    expect(drinkResponse.status()).toBe(201);
    const drink = await drinkResponse.json();
    const body = { tableToken: table.qrToken, accountSession: session.token, items: [food, drink].map(p => ({ productId: p.id, expectedPrice: p.price, quantity: 1 })) };
    const sent = await (await guest.post("/api/v1/orders", { data: body, headers: { "Idempotency-Key": crypto.randomUUID() } })).json();
    let order = sent.order;
    order = (await (await staff.waiter.post(`/api/v1/orders/${order.id}/transition`, { data: { action: "confirm", version: order.version } })).json()).order;
    for (const item of order.items) expect((await staff.kitchen.post(`/api/v1/items/${item.id}/transition`, { data: { action: "prepare", version: 1 } })).status()).toBe(200);
    const beverage = order.items.find((i: { station: string }) => i.station === "BAR");
    expect((await staff.kitchen.post(`/api/v1/items/${beverage.id}/transition`, { data: { action: "ready", version: 2 } })).status()).toBe(200);
    const partial = await (await staff.waiter.get(`/api/v1/orders/${order.id}`)).json();
    expect(partial.order.status).toBe("PREPARING");
    expect(partial.order.items.find((i: { id: string }) => i.id === beverage.id).status).toBe("READY");
    for (const item of partial.order.items) {
      if (item.status === "PREPARING") expect((await staff.kitchen.post(`/api/v1/items/${item.id}/transition`, { data: { action: "ready", version: item.version } })).status()).toBe(200);
      const current = (await (await staff.waiter.get(`/api/v1/orders/${order.id}`)).json()).order.items.find((i: { id: string }) => i.id === item.id);
      expect((await staff.waiter.post(`/api/v1/items/${item.id}/transition`, { data: { action: "deliver", version: current.version } })).status()).toBe(200);
    }
    const guestPage = await browser.newPage({ baseURL });
    try {
      await guestPage.addInitScript(({ id, access }) => sessionStorage.setItem(`order-account:${id}`, access), { id: order.id, access: session.token });
      await guestPage.goto(`/pedido/${order.id}#${sent.token}`);
      await guestPage.getByRole("button", { name: "Pedir la cuenta", exact: true }).click();
      await expect(guestPage.getByText("El personal recibió tu solicitud de cuenta.")).toBeVisible();
      const requested = await (await guest.get("/api/v1/public/account", { headers: auth })).json();
      expect((await staff.waiter.post(`/api/v1/accounts/${requested.id}/reopen`, { data: { version: requested.version } })).status()).toBe(200);
      await expect(guestPage.getByRole("button", { name: "Pedir la cuenta", exact: true })).toBeVisible({ timeout: 10000 });
      await guestPage.getByRole("button", { name: "Pedir la cuenta", exact: true }).click();
      await expect.poll(async () => (await (await guest.get("/api/v1/public/account", { headers: auth })).json()).status).toBe("BILL_REQUESTED");
    } finally { await guestPage.context().close(); }
    expect((await guest.post("/api/v1/orders", { data: body, headers: { "Idempotency-Key": crypto.randomUUID() } })).status()).toBe(409);

    const page = await browser.newPage({ baseURL, storageState: await staff.cashier.storageState(), viewport: { width: 390, height: 844 } });
    try {
      await page.goto("/panel");
      await expect(page.getByText(/Abierto desde|Sin turno abierto/)).toBeVisible();
      const openShift = page.getByRole("button", { name: "Abrir turno", exact: true });
      if (await openShift.isVisible()) {
        await page.getByLabel("Fondo inicial en efectivo (S/)").fill("20.00");
        await openShift.click();
      }
      await expect(page.getByText(/Abierto desde/)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    } finally { await page.context().close(); }

    const account = await (await guest.get("/api/v1/public/account", { headers: auth })).json();
    expect((await staff.cashier.post(`/api/v1/orders/${order.id}/payments`, { data: { amount: account.total, method: "EFECTIVO" }, headers: { "Idempotency-Key": crypto.randomUUID() } })).status()).toBe(201);
    expect((await (await guest.get("/api/v1/public/account", { headers: auth })).json()).status).toBe("PAID");
    expect((await staff.waiter.post(`/api/v1/tables/${table.id}/close`, { data: { attentionId: account.id } })).status()).toBe(200);
    expect((await guest.get("/api/v1/public/account", { headers: auth })).status()).toBe(404);
  } finally { for (const context of contexts) await context.dispose(); }
});
