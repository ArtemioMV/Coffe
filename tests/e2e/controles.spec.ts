import { test, expect, type Page } from "@playwright/test";

/**
 * Regla del usuario: botones, campos, selectores y filtros del mismo alto; etiquetas del mismo tamaño.
 * Recorre la carta y todas las pestañas del panel (con acordeones abiertos) y falla con la lista de excepciones.
 */
async function audit(page: Page, where: string) {
  await page.evaluate(() => document.querySelectorAll("main details").forEach(d => { (d as HTMLDetailsElement).open = true; }));
  const found = await page.evaluate(() => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const controls = [...document.querySelectorAll<HTMLElement>(
      "main .button, main .quick-cash-btn, main .mesa-filter-btn, main .choice-group .choice, main .carta-station-tabs, main .kitchen-station-tabs, main .search-field, " +
      "main select, main input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=color]):not([type=range])"
    )].filter(visible)
      // Las pestañas se miden por su grupo; un buscador, por su caja con borde (.search-field), no por el campo sin borde que lleva dentro.
      .filter(el => !el.closest(".carta-station-tabs button, .kitchen-station-tabs button") && !(el.tagName === "INPUT" && el.closest(".search-field")));
    const heights = controls.map(el => ({ h: Math.round(el.getBoundingClientRect().height), el: `${el.tagName.toLowerCase()}.${el.className.toString().split(" ")[0]} «${(el.innerText || (el as HTMLInputElement).placeholder || "").trim().slice(0, 30)}»` }));
    const labels = [...document.querySelectorAll("main label")].filter(visible).map(el => parseFloat(getComputedStyle(el).fontSize));
    return { heights, labelSizes: [...new Set(labels)] };
  });
  const height = found.heights[0]?.h;
  const odd = found.heights.filter(c => c.h !== height && c.h !== height + 1 && c.h !== height - 1);
  expect(odd, `${where}: controles con otro alto que ${height}px`).toEqual([]);
  expect(found.labelSizes.length, `${where}: tamaños de etiqueta ${found.labelSizes.join(", ")}`).toBeLessThanOrEqual(1);
  return height;
}

test("todos los controles y etiquetas tienen un solo tamaño", async ({ page }) => {
  await page.goto("/carta");
  await page.locator(".product-row").first().waitFor();
  expect(await audit(page, "carta")).toBe(36);

  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("admin@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  const nav = page.locator("nav[aria-label='Panel'] button");
  await nav.first().waitFor();
  const tabs = (await nav.allInnerTexts()).map(t => t.trim());
  for (const tab of tabs) {
    await page.getByRole("button", { name: tab, exact: true }).first().click();
    await page.waitForTimeout(700);
    expect(await audit(page, `panel/${tab}`)).toBe(36);
    if (tab === "Gestión del restaurante") {
      for (const sub of ["Compras y producción", "Catálogo avanzado", "Zonas, estaciones y plano", "Impresoras", "Configuración y personal"]) {
        await page.getByRole("button", { name: sub, exact: true }).click();
        await page.waitForTimeout(500);
        expect(await audit(page, `gestión/${sub}`)).toBe(36);
      }
    }
  }
});
