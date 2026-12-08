import { expect, test } from "@playwright/test";

test("el mozo ve y edita su perfil; una contraseña actual errada no cierra la sesión", async ({ page }) => {
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("mozo@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.getByRole("button", { name: "Mi perfil", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Datos de tu cuenta" })).toBeVisible();

  const nameInput = page.getByLabel("Nombre visible");
  const original = await nameInput.inputValue();
  await nameInput.fill(`${original} QA`);
  await page.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Nombre actualizado." })).toBeVisible();

  await page.getByLabel("Contraseña actual").fill("no-es-la-clave");
  await page.getByLabel(/Nueva contraseña/).fill("otra-clave-larga-123");
  await page.getByRole("button", { name: "Actualizar contraseña" }).click();
  // Los avisos del panel van en el aviso flotante (toast), igual que en las demás pantallas.
  await expect(page.locator(".toast-error")).toContainText("La contraseña actual no es correcta");
  // Sigue dentro del panel: el error no se trata como sesión vencida.
  await expect(page.getByRole("heading", { name: "Datos de tu cuenta" })).toBeVisible();
  await expect(page.getByText("Tu sesión terminó")).toHaveCount(0);

  await nameInput.fill(original);
  await page.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(nameInput).toHaveValue(original);
  await expect(page.getByRole("button", { name: "Guardar nombre" })).toBeDisabled();
});
