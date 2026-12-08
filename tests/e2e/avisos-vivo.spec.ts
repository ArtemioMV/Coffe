import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

async function openLivePanel(page: Page) {
  await page.addInitScript(() => {
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends NativeEventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options);
        this.addEventListener("message", event => {
          const notice = JSON.parse(event.data) as { orderId?: string; title?: string };
          if (notice.orderId && notice.title) sessionStorage.setItem(`qa-notice:${notice.orderId}`, notice.title);
        });
      }
    };
  });
  await page.goto("/panel");
  await expect(page.locator(".connection")).toContainText("En línea");
}

test("mozo y cocina reciben avisos en paneles abiertos sin recargar", async ({ browser, playwright, baseURL }) => {
  const staff: APIRequestContext[] = [];
  const pages: Page[] = [];
  async function login(name: string) {
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    staff.push(api);
    expect((await api.post("/api/v1/auth/login", { data: { email: `${name}@restaurante.test`, password: process.env.SEED_PASSWORD } })).status()).toBe(200);
    return api;
  }
  try {
    const admin = await login("admin"), waiter = await login("mozo"), kitchen = await login("cocina"), cashier = await login("caja");
    const tableResult = await admin.post("/api/v1/tables", { data: { name: `Vivo-${Date.now()}`, zone: "Pruebas", seats: 4 } });
    expect(tableResult.status()).toBe(201);
    const table = await tableResult.json();
    expect((await waiter.post(`/api/v1/tables/${table.id}/open`, { data: {} })).status()).toBe(201);
    const { categories } = await (await waiter.get("/api/v1/menu")).json();
    const product = categories.flatMap((category: { products: { available: boolean; station: string }[] }) => category.products)
      .find((item: { available: boolean; station: string }) => item.available && item.station === "KITCHEN");
    const kitchenPage = await browser.newPage({ baseURL, storageState: await kitchen.storageState() });
    const waiterPage = await browser.newPage({ baseURL, storageState: await waiter.storageState() });
    pages.push(kitchenPage, waiterPage);
    let initialFailures = 2;
    await waiterPage.route("**/api/v1/notifications", route => initialFailures-- > 0 ? route.abort() : route.continue());
    await Promise.all([openLivePanel(kitchenPage), openLivePanel(waiterPage)]);

    const created = await waiter.post("/api/v1/orders", { headers: { "Idempotency-Key": crypto.randomUUID() }, data: {
      tableToken: table.qrToken, items: [{ productId: product.id, expectedPrice: product.price, quantity: 1 }]
    } });
    expect(created.status()).toBe(201);
    const { order } = await created.json();
    const observed = (page: Page) => page.evaluate(id => sessionStorage.getItem(`qa-notice:${id}`), order.id);
    await expect.poll(() => observed(kitchenPage)).toContain("comanda nueva");
    const heading = { name: `Pedido #${order.number}`, exact: true };
    const kitchenOrder = (stage: string) => kitchenPage.getByRole("region", { name: stage, exact: true })
      .getByRole("article").filter({ has: kitchenPage.getByRole("heading", heading) });
    await expect(kitchenOrder("Nuevos")).toBeVisible();

    const waiterOrder = waiterPage.getByRole("article").filter({ has: waiterPage.getByRole("heading", heading) });
    await kitchenOrder("Nuevos").getByRole("button", { name: "Iniciar preparación", exact: true }).click();
    // «En preparación» no requiere nada del mozo: no le llega aviso, pero su pantalla se actualiza sola (canal silencioso).
    await expect(waiterOrder.locator(".order-card-header .badge")).toHaveText("En preparación");
    expect(await observed(waiterPage)).toBeNull();
    await kitchenOrder("En preparación").getByRole("button", { name: "Marcar platos listos", exact: true }).click();
    await expect.poll(() => observed(waiterPage)).toContain("listo para recoger");
    const pickup = waiterOrder.getByRole("button", { name: "Voy a recoger", exact: true });
    await expect(pickup).toBeVisible();
    await pickup.click();
    await expect(pickup).toHaveCount(0);
    await waiterOrder.getByRole("button", { name: "Confirmar entrega", exact: true }).click();
    await expect(kitchenOrder("Entregados")).toBeVisible();

    let { shift } = await (await cashier.get("/api/v1/cash/shifts")).json();
    const openedForTest = !shift;
    if (openedForTest) {
      const opening = await cashier.post("/api/v1/cash/shifts", { data: { opening: "0.00" }, headers: { "Idempotency-Key": crypto.randomUUID() } });
      expect(opening.status()).toBe(201);
      shift = await opening.json();
    }
    const { due } = await (await cashier.get(`/api/v1/orders/${order.id}/payment-balance`)).json();
    expect((await cashier.post(`/api/v1/orders/${order.id}/payments`, { data: { amount: due, method: "EFECTIVO" }, headers: { "Idempotency-Key": crypto.randomUUID() } })).status()).toBe(201);
    expect((await cashier.post(`/api/v1/tables/${table.id}/close`, { data: {} })).status()).toBe(200);
    await expect(waiterPage.locator(".toast-notice").filter({ hasText: `Mesa ${table.name}: atención cerrada` })).toBeVisible();
    await expect(kitchenOrder("Entregados")).toHaveCount(0);
    if (openedForTest) {
      expect((await cashier.post(`/api/v1/cash/shifts/${shift.id}/close`, { data: { version: shift.version, counted: { EFECTIVO: due } } })).status()).toBe(200);
    }
  } finally {
    await Promise.all(pages.map(page => page.context().close()));
    await Promise.all(staff.map(api => api.dispose()));
  }
});

test("supervisión puede abrir y cerrar una atención y entregar un plato", async ({ request, playwright, baseURL }) => {
  const password = process.env.SEED_PASSWORD!;
  const email = `supervision-${Date.now()}@restaurante.test`;
  const origin = { Origin: baseURL! };
  expect((await request.post("/api/v1/auth/login", { headers: origin, data: { email: "admin@restaurante.test", password } })).status()).toBe(200);
  expect((await request.post("/api/v1/operations/staff", { headers: origin, data: { name: "Supervisión de prueba", email, password, role: "SUPERVISOR" } })).status()).toBe(201);
  const tableResponse = await request.post("/api/v1/tables", { headers: origin, data: { name: `Superv-${Date.now()}`, zone: "Pruebas", seats: 4 } });
  expect(tableResponse.status()).toBe(201);
  const table = await tableResponse.json();
  const supervisor = await playwright.request.newContext({ baseURL, extraHTTPHeaders: origin });
  try {
    expect((await supervisor.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    const opened = await supervisor.post(`/api/v1/tables/${table.id}/open`, { data: {} });
    expect(opened.status()).toBe(201);
    const attention = await opened.json();
    expect((await supervisor.get(`/api/v1/accounts/${attention.id}`)).status()).toBe(200);
    expect((await supervisor.get(`/api/v1/tables/${table.id}/qr`)).status()).toBe(200);
    expect((await supervisor.post(`/api/v1/tables/${table.id}/close`, { data: {} })).status()).toBe(200);
    expect((await supervisor.post(`/api/v1/tables/${table.id}/open`, { data: {} })).status()).toBe(201);

    const { categories } = await (await supervisor.get("/api/v1/menu")).json();
    const product = categories[0].products.find((item: { available: boolean }) => item.available);
    const created = await supervisor.post("/api/v1/orders", { headers: { "Idempotency-Key": crypto.randomUUID() }, data: {
      tableToken: table.qrToken, items: [{ productId: product.id, expectedPrice: product.price, quantity: 1 }]
    } });
    expect(created.status()).toBe(201);
    const { order } = await created.json();
    expect((await supervisor.get(`/api/v1/orders/${order.id}/ticket`)).status()).toBe(200);
    const item = order.items[0];
    const prepare = await request.post(`/api/v1/items/${item.id}/transition`, { headers: origin, data: { action: "prepare", version: item.version } });
    expect(prepare.status()).toBe(200);
    const prepared = (await prepare.json()).order.items[0];
    const ready = await request.post(`/api/v1/items/${item.id}/transition`, { headers: origin, data: { action: "ready", version: prepared.version } });
    expect(ready.status()).toBe(200);
    const readyItem = (await ready.json()).order.items[0];
    const delivered = await supervisor.post(`/api/v1/items/${item.id}/transition`, { data: { action: "deliver", version: readyItem.version } });
    expect(delivered.status()).toBe(200);
    expect((await delivered.json()).order.status).toBe("DELIVERED");
  } finally { await supervisor.dispose(); }
});
