import { db } from "@restaurant/database";
import { z } from "zod";
import { homeContentInput, type HomeContent, type SlideContent } from "@restaurant/contracts";
import { assert, HttpError } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { requireRole, type Actor } from "@/lib/actor";
import { cacheDelete, cacheKey, cacheRead, cacheWrite } from "@/lib/cache";
import { brandAssets, brandName } from "@/lib/brand";
import { event } from "@/modules/notificaciones/service";

/** Contenido de la portada hasta que administración lo edite (el mismo que tenía el código). Sin horarios ni medios de pago inventados. */
export const defaultHomeContent: HomeContent = {
  slides: [
    {
      id: "bienvenida", tone: "granate", eyebrow: "Cajamarca, Perú", title: brandName,
      text: "Cocina típica cajamarquina para compartir en una mesa de campo, preparada al momento.",
      action: { href: "/carta", label: "Ver la carta" }, secondary: null, visual: { kind: "emblem" }
    },
    {
      id: "pedido-en-mesa", tone: "verde", eyebrow: "Desde tu teléfono", title: "Pide desde tu mesa",
      text: "Escanea el QR de tu mesa, elige tus platos y tu mozo confirma el pedido antes de enviarlo a cocina.",
      action: { href: "/#como-pedir", label: "Cómo funciona" }, secondary: null,
      visual: { kind: "note", style: "comanda", title: "Mesa 4 · Terraza", lines: ["1 × Caldo verde", "2 × Humitas de la casa", "Sin ají, por favor"], sign: "Enviado a tu mozo" }
    },
    {
      id: "opinion", tone: "dorado", eyebrow: "Te escuchamos", title: "Cuéntanos cómo te fue",
      text: "Déjanos una sugerencia o valora tu visita. El Libro de Reclamaciones también está disponible en línea.",
      action: { href: "/sugerencias", label: "Dejar una sugerencia" }, secondary: { href: "/libro-de-reclamaciones", label: "Libro de Reclamaciones" },
      visual: { kind: "note", style: "nota", title: "¿Qué tal estuvo todo?", lines: ["Lo que nos cuentes", "nos ayuda a mejorar."], sign: brandName }
    }
  ],
  phrases: ["Cocina tradicional preparada al momento", "Sabores de Cajamarca para compartir en familia", "Pide fácil desde tu mesa con código QR"],
  experiencesTitle: `La experiencia de ${brandName}`,
  experiencesIntro: "Lo que no cabe en la carta.",
  experiences: [
    { title: "Cocina a leña y carbón", text: "Los sabores de la cocina cajamarquina de siempre, como se hacen en casa." },
    { title: "Sabores del valle", text: "El quesillo, las papas y las hierbas que no faltan en nuestra mesa." },
    { title: "Ambiente campestre", text: "Una pausa para compartir en familia y con amigos, sin apuro." },
    { title: "Atención con cariño", text: "La calidez de una mesa servida en casa." }
  ],
  hours: [],
  paymentMethods: [],
  mapNote: "Te esperamos para compartir nuestra cocina tradicional en un ambiente campestre."
};

/** Diapositiva lista para pintar: la foto ya convertida en dirección de imagen. */
export type HomeSlide = Omit<SlideContent, "visual"> & {
  visual: Exclude<SlideContent["visual"], { kind: "photo" }> | { kind: "image"; src: string; alt: string; photo: boolean };
};
export type PublicHomeContent = Omit<HomeContent, "slides"> & { slides: HomeSlide[] };

const homeKey = () => cacheKey("home", "v1");
const photoProducts = () => db.product.findMany({ where: { active: true, NOT: { imageUrl: "" } }, select: { id: true, name: true, imageUrl: true }, orderBy: { name: "asc" } });

async function stored() {
  const row = await db.homeContent.findUnique({ where: { id: 1 } });
  // Si lo guardado ya no cumple el esquema, la portada no se rompe: vuelve al contenido por omisión.
  const parsed = homeContentInput.safeParse(row?.data);
  return { version: row?.version ?? 0, data: row && parsed.success ? parsed.data : defaultHomeContent };
}

/** Convierte cada diapositiva en algo que se pueda pintar. Una foto de un plato que ya no existe o perdió su foto vuelve al emblema. */
function resolve(data: HomeContent, photos: Map<string, string>): PublicHomeContent {
  const emblem = { kind: "image" as const, src: brandAssets.logoInverse.src, alt: `Emblema de ${brandName}`, photo: false };
  const slides = data.slides.map((slide): HomeSlide => {
    const { visual } = slide;
    if (visual.kind === "emblem") return { ...slide, visual: emblem };
    if (visual.kind === "note") return { ...slide, visual };
    const src = photos.get(visual.productId);
    return { ...slide, visual: src ? { kind: "image", src, alt: visual.alt, photo: true } : emblem };
  });
  return { ...data, slides };
}

/** Portada pública (en caché 5 min; se borra al guardar). Si la base no responde, sale el contenido por omisión. */
export async function homeContent(): Promise<PublicHomeContent> {
  try {
    const cached = await cacheRead<PublicHomeContent>(homeKey());
    if (cached) return cached;
    const { data } = await stored();
    const ids = data.slides.flatMap(s => s.visual.kind === "photo" ? [s.visual.productId] : []);
    const photos = ids.length ? await db.product.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, imageUrl: true } }) : [];
    const content = resolve(data, new Map(photos.filter(p => p.imageUrl).map(p => [p.id, p.imageUrl])));
    await cacheWrite(homeKey(), content, 300);
    return content;
  } catch {
    return resolve(defaultHomeContent, new Map());
  }
}

/** Para el editor: lo guardado y los platos con foto que pueden ir en una diapositiva. */
export async function homeAdminData() {
  const [{ version, data }, photos] = await Promise.all([stored(), photoProducts()]);
  return { version, data, photos };
}

export async function saveHomeContent(input: unknown, actor: Actor) {
  requireRole(actor, ["ADMIN"], "Solo administración edita la portada");
  const parsed = z.object({ version: z.number().int().min(0), data: homeContentInput }).safeParse(input);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Revisa el contenido de la portada");
  const { version, data } = parsed.data;
  assert(new Set(data.slides.map(s => s.id)).size === data.slides.length, 422, "Hay dos diapositivas con el mismo identificador");
  const saved = await serial(async tx => {
    const ids = data.slides.flatMap(s => s.visual.kind === "photo" ? [s.visual.productId] : []);
    if (ids.length) {
      const found = await tx.product.count({ where: { id: { in: ids }, active: true, NOT: { imageUrl: "" } } });
      assert(found === new Set(ids).size, 422, "Una diapositiva usa un plato sin foto. Elige otro plato o cambia a nota o emblema.");
    }
    const previous = await tx.homeContent.findUnique({ where: { id: 1 } });
    assert((previous?.version ?? 0) === version, 409, "Otra sesión cambió la portada. Vuelve a abrir esta sección antes de guardar.");
    const row = await tx.homeContent.upsert({ where: { id: 1 }, create: { id: 1, version: 1, data }, update: { data, version: { increment: 1 } } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "home.save", resource: "site" } });
    await event(tx, "home.updated", "site", "Portada actualizada", []);
    return { version: row.version, data };
  });
  await cacheDelete(homeKey());
  return saved;
}
