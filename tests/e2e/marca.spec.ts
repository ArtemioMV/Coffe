import { test, expect } from "@playwright/test";

test("marca legible y sin desbordes en escritorio y móvil", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("La Posada Cajamarquina | Restaurante campestre en Víctor Larco Herrera");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const selector of [".brand img", ".footer-brand img", ".carousel-art.has-image img"]) {
      const image = page.locator(selector).first();
      await expect(image).toBeVisible();
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `.cache/marca-${width}.png`, fullPage: true });
  }
  // El kit de diseño (galería, originales, zip) vive en design/marca y no se publica en la web.
  for (const path of ["/brand/index.html", "/brand/kit-la-posada.zip", "/brand/originales/logo.png"]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
  // Lo que la web sí usa sigue disponible.
  for (const path of ["/brand/icono-192.png", "/brand/compartir.png", "/brand/horizontal.webp"]) {
    expect((await page.request.get(path)).status(), path).toBe(200);
  }
});
