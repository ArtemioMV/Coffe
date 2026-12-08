import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const sections = {
  admin: ["Pedidos", "Caja", "Mesas y QR", "Carta", "Inventario", "Gestión del restaurante", "Te escuchamos", "Portada y redes", "Usuarios", "Reportes", "Mi perfil"],
  supervisor: ["Pedidos", "Caja", "Mesas y QR", "Inventario", "Reportes", "Gestión del restaurante", "Mi perfil"],
  mozo: ["Pedidos", "Mesas y QR", "Mi perfil"],
  cocina: ["Pedidos", "Inventario", "Mi perfil"],
  caja: ["Caja", "Pedidos", "Mesas y QR", "Reportes", "Mi perfil"],
  cliente: ["Mis pedidos", "Mi perfil"],
} as const;

async function login(request: APIRequestContext, origin: string, email: string) {
  const response = await request.post("/api/v1/auth/login", { headers: { Origin: origin }, data: { email, password: process.env.SEED_PASSWORD } });
  expect(response.status()).toBe(200);
}

async function checkWidth(page: Page, label: string) {
  const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
  expect.soft(width.content, `${label} a ${width.screen} px`).toBeLessThanOrEqual(width.screen);
}

for (const role of Object.keys(sections) as (keyof typeof sections)[]) {
  test(`${role} puede navegar por todos sus módulos a 390 px`, async ({ page, playwright, baseURL }) => {
    const email = `${role}@restaurante.test`;
    const headers = { Origin: baseURL! };
    const password = process.env.SEED_PASSWORD!;
    if (role === "supervisor") {
      const admin = await playwright.request.newContext({ baseURL });
      try {
        await login(admin, baseURL!, "admin@restaurante.test");
        expect((await admin.post("/api/v1/operations/staff", { headers, data: { email, name: "Supervisión QA", password, role: "SUPERVISOR" } })).status()).toBe(201);
      } finally { await admin.dispose(); }
    }
    if (role === "cliente") {
      expect((await page.request.post("/api/v1/auth/register", { headers, data: { email: `qa-${email}`, name: "Cliente QA", password } })).status()).toBe(200);
    } else await login(page.request, baseURL!, email);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/panel");
    await expect(page.locator(".connection")).toContainText("En línea");
    const nav = page.getByRole("navigation", { name: "Panel", exact: true });
    // A 390 px las secciones se pliegan tras el botón hamburguesa, que muestra la sección actual.
    const menu = page.getByRole("button", { name: /menú del panel/ });
    await expect(nav).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("button")).toHaveText([...sections[role]]);
    for (const section of sections[role]) {
      if (!await nav.isVisible()) await menu.click();
      await nav.getByRole("button", { name: section, exact: true }).click();
      await expect(nav).toBeHidden();
      // Con el menú plegado, el botón hamburguesa anuncia la sección actual.
      await expect(menu).toContainText(section);
      // getByRole ignora la navegación oculta: se localiza por su id para leer la sección marcada.
      await expect(page.locator("#panel-nav button[aria-current=page]")).toHaveText(section);
      const title = section === "Pedidos" && role === "cocina" ? "Resumen de cocina" : section === "Mis pedidos" ? "Pedidos" : section;
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      const stage = page.locator(".workspace-stage");
      await expect(stage.locator("[aria-busy=true]")).toHaveCount(0);
      await expect(stage.getByRole("alert")).toHaveCount(0);
      await checkWidth(page, `${role} / ${section}`);
      if (section === "Gestión del restaurante" && role === "admin") {
        for (const [option, heading] of [
          // Las categorías se gestionan en Carta; Catálogo avanzado queda para la ficha completa y los combos.
          ["Compras y producción", "Proveedores"], ["Catálogo avanzado", "Catálogo avanzado"],
          ["Zonas, estaciones y plano", "Plano de mesas"], ["Configuración y personal", "Configuración del restaurante"],
        ]) {
          await stage.getByRole("button", { name: option, exact: true }).click();
          await expect(stage.getByRole("heading", { name: heading, exact: true })).toBeVisible();
          await checkWidth(page, option);
        }
      }
    }
  });
}

test("pantalla completa enfoca el panel operativo y permite abrir y cerrar formularios", async ({ page, baseURL }) => {
  await login(page.request, baseURL!, "admin@restaurante.test");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/panel?vista=catalog");
  await page.getByRole("button", { name: "Pantalla completa", exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains("workspace") ?? false)).toBe(true);
  const panel = await page.locator(".workspace").boundingBox();
  expect(panel?.y).toBe(0);
  expect(panel?.x).toBe(0);
  await checkWidth(page, "Panel en pantalla completa");
  await page.getByRole("button", { name: "Agregar plato", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Agregar a la carta" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("button", { name: "Salir de pantalla completa", exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(page.getByRole("heading", { level: 1, name: "Carta", exact: true })).toBeVisible();
});

test("en tableta cocina aprovecha el ancho y mantiene la navegación al cambiar de tamaño", async ({ page, baseURL }) => {
  await login(page.request, baseURL!, "cocina@restaurante.test");
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/panel");
  const board = page.getByRole("region", { name: "Nuevos", exact: true });
  await expect(board).toBeVisible();
  const nav = page.locator(".workspace-nav");
  const tablet = (await nav.boundingBox())!;
  expect(tablet.width).toBe(768);
  expect(tablet.height).toBeLessThan(130);
  await checkWidth(page, "Cocina en tableta");
  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await nav.boundingBox())!.width).toBeLessThan(250);
  for (const stage of ["Nuevos", "En preparación", "Listos", "Entregados"]) {
    await expect(page.getByRole("region", { name: stage, exact: true })).toBeInViewport();
  }
  await checkWidth(page, "Cocina en escritorio");
});
