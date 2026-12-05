import { test, expect } from "@playwright/test";

test("editar un plato conserva su publicación y disponibilidad", async ({ page }) => {
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("admin@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pedidos", exact: true })).toBeVisible();

  const api = page.request;
  const catalog = await (await api.get("/api/v1/catalog")).json();
  for (const state of [{ active: true, available: false }, { active: false, available: true }]) {
    const name = `Edición ${state.active ? "agotado" : "inactivo"} ${Date.now()}`;
    const created = await api.post("/api/v1/products", {
      headers: { Origin: new URL(page.url()).origin },
      data: { name, price: "12.00", categoryId: catalog.categories[0].id, station: "KITCHEN", ...state }
    });
    expect(created.status()).toBe(201);
    const product = await created.json();

    // El plato se creó por la API: recargar la vista para que la lista lo traiga.
    await page.goto("/panel?vista=catalog");
    await page.getByRole("searchbox", { name: "Buscar plato o categoría" }).fill(name);
    await page.getByRole("row").filter({ hasText: name }).getByRole("button", { name: "Editar", exact: true }).click();
    const editor = page.getByRole("dialog", { name: `Editar «${name}»` });
    await editor.getByLabel("Descripción", { exact: true }).fill("Descripción corregida");
    const saved = page.waitForResponse(response => response.url().endsWith(`/api/v1/products/${product.id}`) && response.request().method() === "PATCH");
    await editor.getByRole("button", { name: "Guardar plato", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(editor).toHaveCount(0);

    const refreshed = await (await api.get("/api/v1/catalog")).json();
    expect(refreshed.products.find((item: { id: string }) => item.id === product.id)).toMatchObject({ ...state, description: "Descripción corregida" });
  }
});
