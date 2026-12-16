import { expect, test } from "@playwright/test";

test("las series de comprobantes se consultan por páginas incluso a 390 px", async ({ page, baseURL }) => {
  const headers = { Origin: baseURL! };
  const login = await page.request.post("/api/v1/auth/login", {
    headers,
    data: { email: "admin@restaurante.test", password: process.env.SEED_PASSWORD }
  });
  expect(login.status()).toBe(200);
  for (let index = 1; index <= 12; index++) {
    const response = await page.request.post("/api/v1/operations/master/series", {
      headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      data: { type: "TICKET", series: `ZZ${String(index).padStart(3, "0")}` }
    });
    expect(response.ok()).toBe(true);
  }

  await page.goto("/panel?vista=operations");
  await page.getByRole("button", { name: "Configuración", exact: true }).click();
  const table = page.getByRole("table", { name: "Series registradas" });
  const pages = page.getByRole("navigation", { name: "Paginación de series" });
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(table.getByText("ZZ012", { exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await pages.getByRole("button", { name: "Siguiente" }).click();
  await expect(pages.getByRole("button", { name: "Página 2" })).toHaveAttribute("aria-current", "page");
  await expect(table.getByText("ZZ012", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
