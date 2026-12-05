import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import sharp from "sharp";
import { brandAssets, brandLogo } from "../../apps/web/src/lib/brand";

describe("archivos de identidad de La Posada", () => {
  it("entrega imágenes válidas con las dimensiones declaradas", async () => {
    expect(brandAssets).toBeDefined();
    for (const asset of Object.values(brandAssets)) {
      const image = sharp(resolve("apps/web/public", asset.src.slice(1)));
      const metadata = await image.metadata();
      expect(metadata.width, asset.src).toBe(asset.width);
      expect(metadata.height, asset.src).toBe(asset.height);
      if (asset.transparent) {
        expect(metadata.hasAlpha, asset.src).toBe(true);
        const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        expect(data[info.channels - 1], asset.src).toBe(0);
        expect(data.some((value, index) => index % info.channels === info.channels - 1 && value === 255), asset.src).toBe(true);
      }
    }
  });

  it("usa el emblema transparente como logo predeterminado", () => {
    expect(brandAssets).toBeDefined();
    expect(brandLogo).toBe(brandAssets.logo.src);
    expect(brandAssets.logo.transparent).toBe(true);
  });
});
