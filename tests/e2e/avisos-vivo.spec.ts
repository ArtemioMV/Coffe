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
    const admin = await login("admin"), waiter = await login("mozo"), kitchen = await login("cocina");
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
    await Promise.all([openLivePanel(kitchenPage), openLivePanel(waiterPage)]);

    const created = await waiter.post("/api/v1/orders", { headers: { "Idempotency-Key": crypto.randomUUID() }, data: {
      tableToken: table.qrToken, items: [{ productId: product.id, expectedPrice: product.price, quantity: 1 }]
    } });
    expect(created.status()).toBe(201);
    const { order } = await created.json();
    const observed = (page: Page) => page.evaluate(id => sessionStorage.getItem(`qa-notice:${id}`), order.id);
    await expect.poll(() => observed(kitchenPage)).toContain("comanda nueva");
    await expect(kitchenPage.getByRole("region", { name: "Nuevos", exact: true }).getByRole("heading", { name: `Pedido #${order.number}`, exact: true })).toBeVisible();

    const item = order.items[0];
    const prepare = await kitchen.post(`/api/v1/items/${item.id}/transition`, { data: { action: "prepare", version: item.version } });
    expect(prepare.status()).toBe(200);
    const after = (await prepare.json()).order.items.find((current: { id: string }) => current.id === item.id);
    const ready = await kitchen.post(`/api/v1/items/${item.id}/transition`, { data: { action: "ready", version: after.version } });
    expect(ready.status()).toBe(200);
    await expect.poll(() => observed(waiterPage)).toContain("listo para recoger");
  } finally {
    await Promise.all(pages.map(page => page.context().close()));
    await Promise.all(staff.map(api => api.dispose()));
  }
});
