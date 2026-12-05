import sharp from "sharp";
import { db, type Prisma } from "@restaurant/database";
import { parsePatch, productInput } from "@restaurant/contracts";
import type { Actor } from "@/lib/actor";
import { assert, body, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { event } from "@/modules/notificaciones/service";
import { invalidateMenu } from "./service";

const MAX_PHOTO = 5 * 1024 * 1024;
const MAX_FORM = MAX_PHOTO + 32_768;
const MAX_PIXELS = 25_000_000;
const photoPath = (id: string) => `/api/v1/product-photos/${id}`;
type ProductRequest = { values: unknown; photo?: Buffer<ArrayBuffer> };

export function isProductUpload(request: Request) {
  return /^multipart\/form-data(?:;|$)/i.test(request.headers.get("content-type") || "");
}

async function photoForm(request: Request) {
  const tooLarge = "La foto debe pesar como máximo 5 MB";
  assert(Number(request.headers.get("content-length")) <= MAX_FORM, 413, tooLarge);
  const reader = request.body?.getReader();
  assert(reader, 400, "Envía los datos del plato y su foto");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      assert(size <= MAX_FORM, 413, tooLarge);
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData();
  } catch {
    throw new HttpError(400, "No se pudo leer el formulario de la foto");
  }
}

async function webp(file: File) {
  assert(file.size <= MAX_PHOTO, 413, "La foto debe pesar como máximo 5 MB");
  const invalid = "Usa una foto JPG, PNG o WebP válida de hasta 25 megapíxeles";
  const buffer = Buffer.from(await file.arrayBuffer());
  const signature = buffer.subarray(0, 12);
  const jpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const png = signature.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = signature.toString("ascii", 0, 4) === "RIFF" && signature.toString("ascii", 8, 12) === "WEBP";
  assert(jpeg || png || isWebp, 422, invalid);
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: "warning" });
    const { format, pages } = await image.metadata();
    assert(format && ["jpeg", "png", "webp"].includes(format) && (pages ?? 1) === 1, 422, invalid);
    return await image.autoOrient().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch {
    throw new HttpError(422, invalid);
  }
}

export async function productRequest(request: Request): Promise<ProductRequest> {
  if (!isProductUpload(request)) return { values: await body(request) };
  const form = await photoForm(request);
  const fields = form.getAll("product");
  const photos = form.getAll("photo");
  const [metadata] = fields;
  const [photo] = photos;
  assert(fields.length === 1 && typeof metadata === "string" && Buffer.byteLength(metadata) <= 32_768, 400, "Envía los datos del plato");
  assert(photos.length === 1 && photo instanceof File && photo.size > 0, 400, "Envía una foto");
  let values: unknown;
  try { values = JSON.parse(metadata); } catch { throw new HttpError(400, "Datos del plato inválidos"); }
  return { values, photo: await webp(photo) };
}

/** Libera la foto anterior al vaciar la URL o cambiarla por una imagen externa. */
export async function removeReplacedPhoto(tx: Prisma.TransactionClient, product: { id: string; imageUrl: string }) {
  const prefix = photoPath("");
  const currentId = product.imageUrl.startsWith(prefix) ? product.imageUrl.slice(prefix.length) : "";
  await tx.productPhoto.deleteMany({ where: { productId: product.id, id: { not: currentId } } });
}

export async function saveProduct(id: string | null, input: ProductRequest, actor: Actor) {
  assert(actor.role === "ADMIN", 403, "Solo administración puede editar la carta");
  const data = id ? parsePatch(productInput, input.values) : productInput.parse(input.values);
  const result = await serial(async tx => {
    if (data.station) assert(await tx.kitchenStation.findFirst({ where: { code: data.station, active: true }, select: { id: true } }), 422, "Estación no encontrada o inactiva");
    let saved = id
      ? await tx.product.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
      : await tx.product.create({ data: productInput.parse(data) });
    if (input.photo) {
      await tx.productPhoto.deleteMany({ where: { productId: saved.id } });
      const photo = await tx.productPhoto.create({ data: { productId: saved.id, bytes: input.photo }, select: { id: true } });
      saved = await tx.product.update({ where: { id: saved.id }, data: { imageUrl: photoPath(photo.id) } });
    } else if (data.imageUrl !== undefined) {
      await removeReplacedPhoto(tx, saved);
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "product.save", resource: saved.id } });
    await event(tx, "product.updated", saved.id, "Carta actualizada", []);
    return saved;
  });
  await invalidateMenu();
  return result;
}

export async function productPhoto(id: string, currentActor: () => Promise<Actor | null>) {
  const photo = await db.productPhoto.findUnique({ where: { id }, select: {
    bytes: true, product: { select: { imageUrl: true, active: true, visibleQR: true, category: { select: { active: true } } } }
  } });
  assert(photo?.product.imageUrl === photoPath(id), 404, "Foto no encontrada");
  const { product } = photo;
  const visible = product.active && product.visibleQR && product.category.active;
  assert(visible || (await currentActor())?.role === "ADMIN", 404, "Foto no encontrada");
  return new Response(photo.bytes, { headers: {
    "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff",
    "Cache-Control": visible ? "public, max-age=60" : "private, no-store"
  } });
}
