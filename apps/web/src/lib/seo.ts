import type { Metadata } from "next";
import { isIP } from "node:net";
import { brandName } from "./brand";
import { origin } from "./env";

export const publicPages = {
  "/": { title: `${brandName} | Restaurante campestre en Víctor Larco Herrera`, description: "Conoce La Posada Cajamarquina, restaurante campestre en Víctor Larco Herrera. Consulta nuestra carta de cocina cajamarquina y cómo llegar." },
  "/carta": { title: "Carta de cocina cajamarquina", description: "Consulta los platos, bebidas, precios y disponibilidad de la carta de La Posada Cajamarquina en Víctor Larco Herrera." },
  "/libro-de-reclamaciones": { title: "Libro de Reclamaciones", description: "Presenta un reclamo o una queja en el Libro de Reclamaciones de La Posada Cajamarquina." },
  "/sugerencias": { title: "Sugerencias", description: "Comparte tus sugerencias sobre tu visita a La Posada Cajamarquina." }
} as const;

const shareImage = { url: "/brand/compartir.png", width: 1200, height: 630, alt: brandName };
export const noIndex = { index: false, follow: false };

export function indexableSite() {
  const url = new URL(origin());
  return process.env.SEO_INDEX_ENABLED === "true" && url.protocol === "https:" && url.hostname.includes(".")
    && !isIP(url.hostname) && !/\.(localhost|local|internal)$/.test(url.hostname);
}

export function publicMetadata(path: keyof typeof publicPages, privateVariant = false): Metadata {
  const { title, description } = publicPages[path];
  const url = new URL(path, origin());
  const socialTitle = path === "/" ? title : `${title} · ${brandName}`;
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    robots: privateVariant || !indexableSite() ? noIndex : { index: true, follow: true, "max-image-preview": "large" },
    openGraph: { title: socialTitle, description, url, siteName: brandName, locale: "es_PE", type: "website", images: [shareImage] },
    twitter: { card: "summary_large_image", title: socialTitle, description, images: [shareImage.url] }
  };
}
