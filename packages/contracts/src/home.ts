import { z } from "zod";
import { PAYMENT_METHODS } from "./payments";

const line = (max: number) => z.string().trim().min(1, "Completa este texto").max(max);
/** Solo páginas del propio sitio («/carta», «/#ubicanos»): un enlace externo en la portada no pasa por aquí. */
const internalHref = z.string().trim().max(200).regex(/^\/(?!\/)[\w\-./#?=&%]*$/, "El enlace debe ser una página del sitio, por ejemplo /carta");
const link = z.object({ label: line(40), href: internalHref });

export const SLIDE_TONES = ["granate", "verde", "dorado"] as const;

/** Lo que acompaña al texto de la diapositiva: el emblema, una nota de papel escrita o la foto de un plato de la carta. */
export const slideVisual = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("emblem") }),
  z.object({
    kind: z.literal("note"),
    style: z.enum(["comanda", "nota"]),
    title: line(60),
    lines: z.array(line(60)).min(1).max(5),
    sign: z.string().trim().max(40).default("")
  }),
  // La foto sale del plato (ya subida en Carta): sin archivos sueltos ni enlaces a imágenes de terceros.
  z.object({ kind: z.literal("photo"), productId: z.cuid(), alt: line(120) })
]);

export const slideInput = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  tone: z.enum(SLIDE_TONES),
  eyebrow: line(60),
  title: line(80),
  text: line(240),
  action: link,
  secondary: link.nullable().default(null),
  visual: slideVisual
});

/** Contenido de la portada que administración edita sin tocar código. */
export const homeContentInput = z.object({
  slides: z.array(slideInput).min(1, "La portada necesita al menos una diapositiva").max(6),
  /** Frases cortas que rotan bajo el título de la primera diapositiva. */
  phrases: z.array(line(70)).max(6).default([]),
  experiencesTitle: line(80),
  experiencesIntro: z.string().trim().max(160).default(""),
  experiences: z.array(z.object({ title: line(60), text: line(200) })).max(6).default([]),
  /** Horario de atención, una línea por grupo de días. Vacío: no se muestra (nada de horarios inventados). */
  hours: z.array(line(80)).max(7).default([]),
  /** Medios de pago que acepta el local. Vacío: no se muestra. */
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).max(PAYMENT_METHODS.length).default([]),
  mapNote: z.string().trim().max(240).default("")
});
export type HomeContent = z.infer<typeof homeContentInput>;
export type SlideContent = z.infer<typeof slideInput>;
