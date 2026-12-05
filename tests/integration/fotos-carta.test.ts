import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { db } from "@restaurant/database";
import { productRequest, productPhoto, saveProduct } from "@/modules/catalogo/product-editor";
import { expectStatus, product, user } from "./helpers";

async function upload(values: object, format: "png" | "jpeg" = "png") {
  const bytes = await sharp({ create: { width: 1300, height: 650, channels: 3, background: "#753617" } }).toFormat(format).toBuffer();
  const form = new FormData();
  form.set("product", JSON.stringify(values));
  form.set("photo", new File([Uint8Array.from(bytes)], `plato.${format}`, { type: `image/${format}` }));
  return productRequest(new Request("http://localhost/api/v1/products", { method: "POST", body: form }));
}

describe("fotos referenciales de la carta", () => {
  it("guarda la foto optimizada junto al plato, permite cambiarla y quitarla", async () => {
    const admin = await user("ADMIN");
    const existing = await product();
    await db.kitchenStation.upsert({ where: { code: "KITCHEN" }, update: {}, create: { code: "KITCHEN", name: "Cocina" } });
    const created = await saveProduct(null, await upload({ name: "Plato con foto", price: "12.50", station: "KITCHEN", categoryId: existing.categoryId }), admin);
    const photoId = (url: string) => url.split("/").at(-1)!;
    const served = await productPhoto(photoId(created.imageUrl), async () => null);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(await sharp(Buffer.from(await served.arrayBuffer())).metadata()).toMatchObject({ width: 1200, height: 600 });

    const unchanged = await saveProduct(created.id, { values: { description: "Foto referencial" } }, admin);
    expect(unchanged.imageUrl).toBe(created.imageUrl);
    const replaced = await saveProduct(created.id, await upload({ active: false }, "jpeg"), admin);
    expect(replaced.imageUrl).not.toBe(created.imageUrl);
    await expectStatus(productPhoto(photoId(created.imageUrl), async () => admin), 404);
    await expectStatus(productPhoto(photoId(replaced.imageUrl), async () => null), 404);
    expect((await productPhoto(photoId(replaced.imageUrl), async () => admin)).headers.get("cache-control")).toBe("private, no-store");

    expect((await saveProduct(created.id, { values: { imageUrl: "" } }, admin)).imageUrl).toBe("");
    await expectStatus(productPhoto(photoId(replaced.imageUrl), async () => admin), 404);
  });

  it("rechaza contenido que no es una imagen admitida y cuerpos de carga demasiado grandes", async () => {
    const form = new FormData();
    form.set("product", "{}");
    form.set("photo", new File(["archivo inválido"], "foto.png", { type: "image/png" }));
    await expectStatus(productRequest(new Request("http://localhost", { method: "POST", body: form })), 422);
    form.set("photo", new File([new Uint8Array(6 * 1024 * 1024)], "foto.png", { type: "image/png" }));
    await expectStatus(productRequest(new Request("http://localhost", { method: "POST", body: form })), 413);
  });
});
