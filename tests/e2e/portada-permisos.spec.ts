import { expect, test, type APIRequestContext } from "@playwright/test";

async function login(request: APIRequestContext, origin: string, email: string) {
  const response = await request.post("/api/v1/auth/login", { headers: { Origin: origin }, data: { email, password: process.env.SEED_PASSWORD } });
  expect(response.status()).toBe(200);
}

test("administración edita la portada desde el panel y la portada muestra los cambios", async ({ page, baseURL }) => {
  await login(page.request, baseURL!, "admin@restaurante.test");
  const original = await (await page.request.get("/api/v1/admin/home")).json();
  try {
    await page.goto("/panel?vista=social");
    await expect(page.getByRole("heading", { name: "Portada y redes", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Acciones de la diapositiva Pide desde tu mesa" }).click();
    await page.getByRole("menuitem", { name: "Editar" }).click();
    await page.getByLabel("Título", { exact: true }).fill("Pide desde tu mesa, sin esperar");
    await page.getByRole("button", { name: "Guardar diapositiva" }).click();
    await expect(page.locator(".toast")).toContainText("Diapositiva guardada.");

    await page.getByRole("button", { name: "Editar horario y pagos" }).click();
    await page.getByLabel(/Horario de atención/).fill("Martes a domingo: 9:00 a 18:00");
    await page.getByLabel("Yape", { exact: true }).check();
    await page.getByRole("button", { name: "Guardar horario y pagos" }).click();
    await expect(page.locator(".toast").filter({ hasText: "Horario y medios de pago guardados." })).toBeVisible();

    await page.goto("/");
    await expect(page.locator(".carousel-title").filter({ hasText: "Pide desde tu mesa, sin esperar" })).toHaveCount(1);
    const visit = page.locator("#ubicanos");
    await expect(visit.getByRole("heading", { name: "Horario de atención" })).toBeVisible();
    await expect(visit).toContainText("Martes a domingo: 9:00 a 18:00");
    await expect(visit).toContainText("Yape");
  } finally {
    // Deja la portada como estaba, sin aserciones (no deben tapar el error real de la prueba).
    const current = await (await page.request.get("/api/v1/admin/home")).json();
    await page.request.put("/api/v1/admin/home", { headers: { Origin: baseURL! }, data: { version: current.version, data: original.data } });
  }
});

test("quitar Reportes a Caja lo saca de su menú y el servidor lo bloquea", async ({ page, playwright, baseURL }) => {
  await login(page.request, baseURL!, "admin@restaurante.test");
  const headers = { Origin: baseURL! };
  const cashier = await playwright.request.newContext({ baseURL });
  try {
    await page.goto("/panel?vista=users");
    const caja = page.getByRole("group", { name: "Caja" });
    await expect(caja.getByLabel("Caja")).toBeDisabled(); // su sección principal no se quita
    await caja.getByLabel("Reportes").uncheck();
    // La actualización del panel (la misma que disparan los avisos en vivo) no debe borrar lo marcado sin guardar.
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(caja.getByLabel("Reportes")).not.toBeChecked();
    await page.getByRole("button", { name: "Guardar permisos" }).click();
    await expect(page.locator(".toast")).toContainText("Permisos guardados.");

    await login(cashier, baseURL!, "caja@restaurante.test");
    expect((await cashier.get("/api/v1/reports")).status()).toBe(403);
    expect((await (await cashier.get("/api/v1/auth/me")).json()).user.areas).not.toContain("reports");
    expect((await cashier.get("/api/v1/orders")).status()).toBe(200);

    await caja.getByLabel("Reportes").check();
    await page.getByRole("button", { name: "Guardar permisos" }).click();
    await expect(page.getByRole("button", { name: "Guardar permisos" })).toBeDisabled(); // nada pendiente: quedó guardado
    expect((await cashier.get("/api/v1/reports")).status()).toBe(200);
  } finally {
    // Limpieza sin aserciones: un fallo aquí no debe tapar el error real de la prueba.
    const current = await (await page.request.get("/api/v1/admin/permissions")).json();
    await page.request.put("/api/v1/admin/permissions", { headers, data: { version: current.version, data: {} } });
    await cashier.dispose();
  }
});
