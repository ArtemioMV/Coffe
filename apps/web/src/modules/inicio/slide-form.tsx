"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@restaurant/ui";
import type { SlideContent } from "@restaurant/contracts";
import { Select } from "@/components/select";

export type PhotoOption = { id: string; name: string; imageUrl: string };

/** Páginas del sitio que puede abrir un enlace de la portada (así nunca queda un enlace roto). */
export const sitePages = [
  { value: "/carta", label: "La carta" },
  { value: "/#como-pedir", label: "Cómo pedir desde la mesa" },
  { value: "/#ubicanos", label: "Ubícanos" },
  { value: "/sugerencias", label: "Sugerencias" },
  { value: "/libro-de-reclamaciones", label: "Libro de Reclamaciones" }
];
const tones = [{ value: "granate", label: "Granate" }, { value: "verde", label: "Verde" }, { value: "dorado", label: "Dorado" }];
const visuals = [{ value: "emblem", label: "Emblema" }, { value: "note", label: "Nota escrita" }, { value: "photo", label: "Foto de un plato" }] as const;
type VisualKind = SlideContent["visual"]["kind"];

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Arma la diapositiva con lo escrito. El servidor la vuelve a validar con el mismo esquema. */
function readSlide(form: FormData, id: string, kind: VisualKind): SlideContent {
  const secondaryHref = text(form, "secondaryHref");
  const visual: SlideContent["visual"] =
    kind === "note" ? { kind, style: text(form, "noteStyle") === "comanda" ? "comanda" : "nota", title: text(form, "noteTitle"), lines: text(form, "noteLines").split("\n").map(l => l.trim()).filter(Boolean), sign: text(form, "noteSign") }
    : kind === "photo" ? { kind, productId: text(form, "productId"), alt: text(form, "photoAlt") }
    : { kind: "emblem" };
  return {
    id,
    tone: text(form, "tone") as SlideContent["tone"],
    eyebrow: text(form, "eyebrow"),
    title: text(form, "title"),
    text: text(form, "text"),
    action: { label: text(form, "actionLabel"), href: text(form, "actionHref") },
    // Sin texto propio, el segundo enlace usa el nombre de la página («Libro de Reclamaciones»).
    secondary: secondaryHref ? { label: text(form, "secondaryLabel") || (sitePages.find(p => p.value === secondaryHref)?.label ?? ""), href: secondaryHref } : null,
    visual
  };
}

/** Formulario de una diapositiva (nueva o existente). `onSave` devuelve true si se guardó: entonces se cierra. */
export function SlideForm({ slide, photos, busy, onSave, onCancel }: {
  slide?: SlideContent;
  photos: PhotoOption[];
  busy: boolean;
  onSave: (slide: SlideContent) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<VisualKind>(slide?.visual.kind ?? "emblem");
  const note = slide?.visual.kind === "note" ? slide.visual : null;
  const photo = slide?.visual.kind === "photo" ? slide.visual : null;
  const [photoAlt, setPhotoAlt] = useState(photo?.alt ?? "");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await onSave(readSlide(new FormData(form), slide?.id ?? `d-${crypto.randomUUID().slice(0, 8)}`, kind))) form.reset();
  }

  return (
    <form onSubmit={e => void submit(e)}>
      <label>Color de fondo<Select name="tone" defaultValue={slide?.tone ?? "granate"} options={tones} /></label>
      <label>Texto pequeño sobre el título<input name="eyebrow" defaultValue={slide?.eyebrow} maxLength={60} required /></label>
      <label>Título<input name="title" defaultValue={slide?.title} maxLength={80} required /></label>
      <label>Texto<textarea name="text" defaultValue={slide?.text} maxLength={240} rows={3} required /></label>
      <label>Enlace principal: texto<input name="actionLabel" defaultValue={slide?.action.label ?? "Ver la carta"} maxLength={40} required /></label>
      <label>Enlace principal: abre<Select name="actionHref" defaultValue={slide?.action.href ?? "/carta"} options={sitePages} /></label>
      <label>Segundo enlace: abre<Select name="secondaryHref" defaultValue={slide?.secondary?.href ?? ""} placeholder="Sin segundo enlace" options={sitePages} /></label>
      <label>Segundo enlace: texto<input name="secondaryLabel" defaultValue={slide?.secondary?.label} maxLength={40} /></label>

      <fieldset className="choice-group">
        <legend>Al lado del texto</legend>
        {visuals.map(v => (
          <label key={v.value} className="choice">
            <input type="radio" name="visual" value={v.value} checked={kind === v.value} onChange={() => setKind(v.value)} />{v.label}
          </label>
        ))}
      </fieldset>

      {kind === "note" && (
        <>
          <label>Tipo de nota<Select name="noteStyle" defaultValue={note?.style ?? "nota"} options={[{ value: "nota", label: "Nota escrita a mano" }, { value: "comanda", label: "Comanda de cocina" }]} /></label>
          <label>Título de la nota<input name="noteTitle" defaultValue={note?.title} maxLength={60} required /></label>
          <label>Líneas (una por renglón, hasta 5)<textarea name="noteLines" defaultValue={note?.lines.join("\n")} rows={4} required /></label>
          <label>Firma (opcional)<input name="noteSign" defaultValue={note?.sign} maxLength={40} /></label>
        </>
      )}
      {kind === "photo" && (photos.length ? (
        <>
          <label>Plato<Select name="productId" required defaultValue={photo?.productId ?? ""} placeholder="Elige un plato con foto" options={photos.map(p => ({ value: p.id, label: p.name }))}
            onChange={e => { const chosen = photos.find(p => p.id === e.target.value); if (chosen && !photoAlt) setPhotoAlt(chosen.name); }} /></label>
          <label>Descripción de la foto (para lectores de pantalla)<input name="photoAlt" value={photoAlt} onChange={e => setPhotoAlt(e.target.value)} maxLength={120} required /></label>
        </>
      ) : <p className="info-banner">Todavía no hay platos con foto. Súbela desde Carta → Editar plato y vuelve aquí.</p>)}

      <div className="order-actions">
        <Button className="button-primary" disabled={busy || (kind === "photo" && !photos.length)}>Guardar diapositiva</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}
