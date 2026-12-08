import { afterEach, describe, expect, it, vi } from "vitest";
import { indexableSite, publicMetadata } from "../../apps/web/src/lib/seo";
import robots from "../../apps/web/src/app/robots";
import sitemap from "../../apps/web/src/app/sitemap";

afterEach(() => vi.unstubAllEnvs());

describe("SEO de la carta", () => {
  it("usa el dominio HTTPS configurado y excluye los QR de la indexación", () => {
    vi.stubEnv("APP_ORIGIN", "https://restaurante.example");
    vi.stubEnv("SEO_INDEX_ENABLED", "true");
    expect(indexableSite()).toBe(true);
    expect(publicMetadata("/carta")).toMatchObject({ robots: { index: true }, alternates: { canonical: new URL("https://restaurante.example/carta") } });
    expect(publicMetadata("/carta", true)).toMatchObject({ robots: { index: false }, alternates: { canonical: new URL("https://restaurante.example/carta") } });
  });

  it("mantiene fuera del índice los orígenes locales o sin HTTPS", () => {
    vi.stubEnv("SEO_INDEX_ENABLED", "true");
    for (const url of ["https://localhost", "https://127.0.0.1", "http://restaurante.example"]) {
      vi.stubEnv("APP_ORIGIN", url);
      expect(publicMetadata("/").robots).toMatchObject({ index: false });
    }
  });

  it("anuncia un sitemap con las URLs públicas y canónicas del dominio", () => {
    vi.stubEnv("APP_ORIGIN", "https://restaurante.example");
    vi.stubEnv("SEO_INDEX_ENABLED", "true");
    expect(robots().sitemap).toBe("https://restaurante.example/sitemap.xml");
    expect(sitemap().map(({ url }) => url)).toEqual([
      "https://restaurante.example/", "https://restaurante.example/carta", "https://restaurante.example/libro-de-reclamaciones", "https://restaurante.example/sugerencias"
    ]);
    vi.stubEnv("SEO_INDEX_ENABLED", "false");
    expect(robots().sitemap).toBeUndefined();
    expect(sitemap()).toEqual([]);
  });
});
