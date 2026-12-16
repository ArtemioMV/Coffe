import { expect, test } from "@playwright/test";

test("el mozo ve y edita su perfil; una contraseña actual errada no cierra la sesión", async ({ page }) => {
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("mozo@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.getByRole("button", { name: "Mi perfil", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Datos de tu cuenta" })).toBeVisible();
  const summary = page.locator(".settings-summary");

  // El nombre se cambia en una ventana flotante; al guardar se cierra y el resumen muestra el nombre nuevo.
  const nameDialog = page.getByRole("dialog", { name: "Cambiar nombre visible" });
  await page.getByRole("button", { name: "Cambiar nombre", exact: true }).click();
  const nameInput = nameDialog.getByLabel("Nombre visible");
  const original = await nameInput.inputValue();
  await expect(nameDialog.getByRole("button", { name: "Guardar nombre" })).toBeDisabled(); // sin cambios no hay nada que guardar
  await nameInput.fill(`${original} QA`);
  await nameDialog.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Nombre actualizado." })).toBeVisible();
  await expect(nameDialog).toBeHidden();
  await expect(summary).toContainText(`${original} QA`);

  const passwordDialog = page.getByRole("dialog", { name: "Cambiar contraseña" });
  await page.getByRole("button", { name: "Cambiar contraseña", exact: true }).click();
  await passwordDialog.getByLabel("Contraseña actual").fill("no-es-la-clave");
  await passwordDialog.getByLabel(/Nueva contraseña/).fill("otra-clave-larga-123");
  await passwordDialog.getByRole("button", { name: "Actualizar contraseña" }).click();
  // Los avisos del panel van en el aviso flotante (toast), igual que en las demás pantallas.
  await expect(page.locator(".toast-error")).toContainText("La contraseña actual no es correcta");
  // El error no se trata como sesión vencida: la ventana sigue abierta con lo escrito.
  await expect(passwordDialog.getByLabel("Contraseña actual")).toHaveValue("no-es-la-clave");
  await expect(page.getByText("Tu sesión terminó")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Datos de tu cuenta" })).toBeVisible();

  await page.getByRole("button", { name: "Cambiar nombre", exact: true }).click();
  await nameInput.fill(original);
  await nameDialog.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(nameDialog).toBeHidden();
  await expect(summary).not.toContainText(`${original} QA`);
});
