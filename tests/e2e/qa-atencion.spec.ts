import { expect, test } from "@playwright/test";

test("una visita registra una hoja y consulta por enlace privado la respuesta de administración", async ({ page, browser, baseURL }) => {
  const admin = await browser.newPage({ baseURL });
  const headers = { Origin: baseURL! };
  let originalSettings;
  try {
    expect((await admin.request.post("/api/v1/auth/login", { headers, data: { email: "admin@restaurante.test", password: process.env.SEED_PASSWORD } })).status()).toBe(200);
    const settings = await (await admin.request.get("/api/v1/operations/settings")).json();
    originalSettings = settings.data;
    expect((await admin.request.put("/api/v1/operations/settings", { headers, data: {
      version: settings.version, data: { ...settings.data, businessName: "Establecimiento de prueba", ruc: "20123456789", address: "Dirección de prueba QA" },
    } })).status()).toBe(200);

    const inboxLoaded = admin.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/feedback" && response.ok());
    await admin.goto("/panel?vista=feedback");
    await inboxLoaded;
    await expect(admin.locator(".connection")).toContainText("En línea");
    await expect(admin.getByText("No hay hojas registradas.")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/libro-de-reclamaciones");
    await page.getByLabel("Nombre completo").fill("Persona de prueba QA");
    await page.getByLabel("Documento de identidad").fill("00000000");
    await page.getByLabel("Correo para respuesta").fill("visita@example.test");
    await page.getByLabel("Dirección", { exact: true }).fill("Dirección de prueba del visitante");
    await page.getByLabel("Bien o servicio contratado").fill("Atención de prueba");
    await page.getByLabel("Detalle del reclamo o queja").fill("La prueba simula una observación de servicio en la mesa.");
    await page.getByLabel("Pedido del consumidor").fill("Solicito que se revise la atención.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Registrar hoja y obtener constancia" }).click();
    await expect(page.getByRole("heading", { name: /Constancia · Hoja #/ })).toBeVisible();
    const privateLink = await page.getByLabel("Enlace privado de seguimiento").inputValue();
    const [id] = new URL(privateLink).hash.slice(1).split("/");
    expect((await page.request.get(`/api/v1/claims/${id}`)).status()).toBe(404);

    const review = admin.getByRole("row", { name: /Persona de prueba QA/ }).getByRole("button", { name: "Ver y responder" });
    await expect(review).toBeVisible();
    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await review.click();
    const answer = "Revisamos la atención y registramos esta respuesta de prueba.";
    await admin.getByLabel("Respuesta al consumidor").fill(answer);
    await admin.getByRole("button", { name: "Registrar respuesta y tramitar correo" }).click();
    await expect(admin.getByRole("row", { name: /Persona de prueba QA/ })).toContainText("Respondida");
    await page.getByRole("button", { name: "Actualizar estado" }).click();
    await expect(page.getByText(answer)).toBeVisible();
    await page.goto("/carta");
    await page.goto(privateLink);
    await expect(page.getByText(answer)).toBeVisible();

    await page.goto("/sugerencias");
    const suggestion = "Sugerencia de prueba para comprobar el recorrido de atención.";
    await page.getByLabel("Tu sugerencia").fill(suggestion);
    await page.getByRole("button", { name: "Compartir sugerencia" }).click();
    await expect(page.getByRole("heading", { name: "¡Muchas gracias por tu sugerencia!" })).toBeVisible();
    await admin.getByRole("button", { name: "Actualizar", exact: true }).click();
    await expect(admin.getByText(suggestion, { exact: true })).toBeVisible();
  } finally {
    if (originalSettings) {
      const current = await (await admin.request.get("/api/v1/operations/settings")).json();
      await admin.request.put("/api/v1/operations/settings", { headers, data: { version: current.version, data: originalSettings } });
    }
    await admin.context().close();
  }
});
