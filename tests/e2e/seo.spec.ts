import { expect, test } from "@playwright/test";

test("Google puede leer la carta en el HTML y las páginas de operación quedan fuera del índice", async ({ browser, request, baseURL }) => {
  const visitor = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const html = await (await request.get("/carta", { headers: { "User-Agent": "Googlebot" } })).text();
    expect(html.split("</head>")[0]).toContain(`rel="canonical" href="${baseURL}/carta"`);
    if (process.env.GOOGLE_SITE_VERIFICATION) {
      const home = await (await request.get("/", { headers: { "User-Agent": "Google-Site-Verification/1.0" } })).text();
      expect(home.split("</head>")[0]).toContain(`name="google-site-verification" content="${process.env.GOOGLE_SITE_VERIFICATION}"`);
    }
    const page = await visitor.newPage();
    await page.goto("/carta");
    await expect(page.getByRole("heading", { name: "Humitas de la casa", exact: true })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${baseURL}/carta`);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Carta de cocina cajamarquina/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await page.goto("/carta?mesa=qr-de-prueba");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${baseURL}/carta`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/panel");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Allow: /api/v1/product-photos/");
    expect(robots).not.toContain("Sitemap:");
  } finally { await visitor.close(); }
});
