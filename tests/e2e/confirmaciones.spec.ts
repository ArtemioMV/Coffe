import { expect, test } from "@playwright/test";

test("Caja confirma la apertura, el arqueo conforme y el cierre con diferencia", async ({ page }) => {
  await page.goto("/panel?vista=cash");
  await page.getByLabel("Correo", { exact: true }).fill("caja@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  const opening = page.getByRole("button", { name: "Abrir turno", exact: true });
  const startClosing = page.getByRole("button", { name: "Cerrar turno y arquear" });
  const counted = page.getByRole("spinbutton", { name: "Efectivo contado (S/)" });
  const confirm = page.getByRole("button", { name: "Confirmar cierre" });

  await opening.click();
  await expect(page.locator(".toast-success")).toContainText("Turno de caja abierto.");
  await startClosing.click();
  await counted.fill("0.00");
  await confirm.click();
  await expect(page.locator(".toast-success").filter({ hasText: "Turno cerrado. Arqueo conforme." })).toBeVisible();

  await opening.click();
  await startClosing.click();
  await counted.fill("1.00");
  await confirm.click();
  await expect(page.locator(".toast-notice").filter({ hasText: "Turno cerrado con diferencia de arqueo." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Diferencia del arqueo" })).toBeVisible();
});

test("Carta confirma altas y deja visible el error dentro del formulario sin Popover API", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("admin@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.getByRole("button", { name: /menú del panel/i }).click();
  await page.getByRole("button", { name: "Carta", exact: true }).click();
  const categoryName = `Postres ${Date.now()}`;
  const addCategory = page.getByRole("button", { name: "Agregar categoría" });
  const category = page.getByRole("dialog", { name: "Nueva categoría" });

  await addCategory.click();
  await category.getByLabel("Nombre").fill(categoryName);
  await category.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.locator(".toast-success").filter({ hasText: categoryName })).toBeInViewport();

  await addCategory.click();
  await category.getByLabel("Nombre").fill(categoryName);
  await category.getByRole("button", { name: "Crear categoría" }).click();
  const error = category.locator(".toast-error");
  await expect(error).toContainText("Ya existe la categoría");
  await expect(error).toBeInViewport();
  await expect(category.getByLabel("Nombre")).toHaveValue(categoryName);
  await error.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(error).toHaveCount(0);
  await expect(category).toBeVisible();
  await category.getByRole("button", { name: "Cancelar" }).click();

  await page.getByRole("button", { name: "Agregar plato", exact: true }).click();
  const product = page.getByRole("dialog", { name: "Agregar a la carta" });
  await product.getByLabel("Nombre", { exact: true }).fill("Postre de prueba");
  await product.getByLabel("Precio (S/)", { exact: true }).fill("12.00");
  await product.getByRole("combobox", { name: "Categoría", exact: true }).selectOption({ label: categoryName });
  await product.getByRole("button", { name: "Guardar plato" }).click();
  await expect(page.locator(".toast-success").filter({ hasText: "«Postre de prueba» agregado a la carta." })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.locator(".workspace").getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("heading", { name: "Tu espacio en la mesa" })).toBeVisible();
  await expect(page.locator(".toast-success")).toHaveText("Sesión cerrada.");
});

test("Te escuchamos confirma la sugerencia en la página pública", async ({ page }) => {
  await page.goto("/sugerencias");
  await page.getByLabel("Tu sugerencia").fill("Me gustaría conocer las opciones de temporada.");
  await page.getByRole("button", { name: "Compartir sugerencia" }).click();
  await expect(page.locator(".toast-success").filter({ hasText: "Sugerencia registrada." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "¡Muchas gracias por tu sugerencia!" })).toBeVisible();
});
