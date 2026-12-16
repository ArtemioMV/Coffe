"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@restaurant/ui";
import type { HomeContent, SlideContent } from "@restaurant/contracts";
import { api, mutation, type Run } from "@/lib/client";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { paymentMethods } from "@/modules/caja/labels";
import { Block } from "@/modules/operacion/block";
import { SlideForm, type PhotoOption } from "./slide-form";

type AdminHome = { version: number; data: HomeContent; photos: PhotoOption[] };
const toneNames: Record<SlideContent["tone"], string> = { granate: "Granate", verde: "Verde", dorado: "Dorado" };
const visualName = (s: SlideContent) => s.visual.kind === "note" ? "Nota escrita" : s.visual.kind === "photo" ? "Foto de un plato" : "Emblema";
const lines = (value: FormDataEntryValue | null) => String(value ?? "").split("\n").map(l => l.trim()).filter(Boolean);

/**
 * Portada sin tocar código: diapositivas, frases, experiencias, horario y medios de pago.
 * Cada guardado manda la portada completa con su versión (si otra sesión la cambió, avisa en vez de pisarla).
 */
export function AdminHome({ run, busy }: { run: Run; busy: boolean }) {
  const [home, setHome] = useState<AdminHome | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SlideContent | null>(null);
  const [removing, setRemoving] = useState<SlideContent | null>(null);

  const load = () => api<AdminHome>("admin/home").then(r => { setHome(r); setError(""); }).catch(e => setError(e.message));
  useEffect(() => { void load(); }, []);

  /** Guarda la portada completa. Devuelve true si se guardó (para cerrar el formulario). */
  async function save(data: HomeContent, message: string) {
    if (!home) return false;
    let saved = false;
    await run(async () => {
      const result = await mutation<{ version: number; data: HomeContent }>("admin/home", { version: home.version, data }, "PUT");
      setHome(old => old && { ...old, ...result });
      saved = true;
    }, message);
    return saved;
  }

  if (error && !home) return <section className="surface"><p role="alert" className="error-banner">{error}</p><Button type="button" onClick={() => void load()}>Reintentar</Button></section>;
  if (!home) return <section className="surface"><p className="small-note">Cargando portada…</p></section>;
  const { data } = home;
  const setSlides = (slides: SlideContent[], message: string) => save({ ...data, slides }, message);
  const move = (index: number, step: number) => {
    const slides = [...data.slides];
    const [slide] = slides.splice(index, 1);
    if (!slide) return;
    slides.splice(index + step, 0, slide);
    void setSlides(slides, "Orden de las diapositivas guardado.");
  };

  function saveTexts(e: FormEvent<HTMLFormElement>, close: () => void) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const experiences = [0, 1, 2, 3, 4, 5].map(i => ({ title: String(f.get(`expTitle${i}`) ?? "").trim(), text: String(f.get(`expText${i}`) ?? "").trim() })).filter(x => x.title || x.text);
    void save({ ...data, phrases: lines(f.get("phrases")), experiencesTitle: String(f.get("experiencesTitle") ?? "").trim(), experiencesIntro: String(f.get("experiencesIntro") ?? "").trim(), experiences, mapNote: String(f.get("mapNote") ?? "").trim() }, "Textos de la portada guardados.").then(ok => { if (ok) close(); });
  }

  function saveVisit(e: FormEvent<HTMLFormElement>, close: () => void) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const methods = f.getAll("paymentMethods").map(String) as HomeContent["paymentMethods"];
    void save({ ...data, hours: lines(f.get("hours")), paymentMethods: methods }, "Horario y medios de pago guardados.").then(ok => { if (ok) close(); });
  }

  return (
    <>
      <Block title="Portada" note="La primera diapositiva es la que se ve al entrar. Los cambios salen en la portada al guardar." actions={
        <PanelButton label="Agregar diapositiva" title="Nueva diapositiva" description="Hasta 6 diapositivas.">
          {close => <SlideForm photos={home.photos} busy={busy} onCancel={close} onSave={async slide => { const ok = await setSlides([...data.slides, slide], "Diapositiva agregada."); if (ok) close(); return ok; }} />}
        </PanelButton>
      }>
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Diapositivas de la portada</caption>
            <thead><tr><th className="numeric hide-narrow">N.º</th><th>Título</th><th className="hide-narrow">Color</th><th className="hide-narrow">Al lado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {data.slides.map((slide, i) => (
                <tr key={slide.id}>
                  <td className="numeric hide-narrow">{i + 1}</td>
                  <td><strong>{slide.title}</strong><small>{slide.eyebrow}</small><small className="show-narrow">#{i + 1} · {toneNames[slide.tone]} · {visualName(slide)}</small></td>
                  <td className="hide-narrow">{toneNames[slide.tone]}</td>
                  <td className="hide-narrow">{visualName(slide)}</td>
                  <td><div className="row-actions"><ActionMenu label={`Acciones de la diapositiva ${slide.title}`} actions={[
                    { label: "Editar", onSelect: () => setEditing(slide) },
                    i > 0 && { label: "Subir", disabled: busy, onSelect: () => move(i, -1) },
                    i < data.slides.length - 1 && { label: "Bajar", disabled: busy, onSelect: () => move(i, 1) },
                    data.slides.length > 1 && { label: "Quitar", danger: true, onSelect: () => setRemoving(slide) }
                  ]} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Block>

      <Block title="Textos de la portada" note="Frases que rotan en la primera diapositiva, la sección de experiencias y la nota de «Ubícanos»." actions={
        <PanelButton label="Editar textos" title="Textos de la portada">
          {close => (
            <form onSubmit={e => saveTexts(e, close)}>
              <label>Frases que rotan (una por renglón, hasta 6)<textarea name="phrases" rows={4} defaultValue={data.phrases.join("\n")} /></label>
              <label>Título de experiencias<input name="experiencesTitle" maxLength={80} required defaultValue={data.experiencesTitle} /></label>
              <label>Subtítulo de experiencias (opcional)<input name="experiencesIntro" maxLength={160} defaultValue={data.experiencesIntro} /></label>
              {[0, 1, 2, 3, 4, 5].map(i => (
                <fieldset key={i} className="settings-group">
                  <legend>Experiencia {i + 1} {i >= data.experiences.length && "(opcional)"}</legend>
                  <div className="form-grid">
                    <label>Título<input name={`expTitle${i}`} maxLength={60} defaultValue={data.experiences[i]?.title} /></label>
                    <label>Texto<input name={`expText${i}`} maxLength={200} defaultValue={data.experiences[i]?.text} /></label>
                  </div>
                </fieldset>
              ))}
              <label>Nota de «Ubícanos» (opcional)<textarea name="mapNote" rows={2} maxLength={240} defaultValue={data.mapNote} /></label>
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Guardar textos</Button>
                <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              </div>
            </form>
          )}
        </PanelButton>
      }>
        <p className="small-note">{data.phrases.length} frases · {data.experiences.length} experiencias.</p>
      </Block>

      <Block title="Horario y medios de pago" note="Se muestran en «Ubícanos» solo si los llenas. Escribe solo datos confirmados del local." actions={
        <PanelButton label="Editar horario y pagos" title="Horario y medios de pago" modal>
          {close => (
            <form onSubmit={e => saveVisit(e, close)}>
              <label>Horario de atención (una línea por grupo de días, hasta 7)<textarea name="hours" rows={4} placeholder="Martes a domingo: 9:00 a 18:00" defaultValue={data.hours.join("\n")} /></label>
              <fieldset className="permissions-role">
                <legend>Medios de pago que acepta el local</legend>
                {paymentMethods.map(m => <label key={m.value}><input type="checkbox" name="paymentMethods" value={m.value} defaultChecked={data.paymentMethods.includes(m.value)} />{m.label}</label>)}
              </fieldset>
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Guardar horario y pagos</Button>
                <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              </div>
            </form>
          )}
        </PanelButton>
      }>
        <p className="small-note">{data.hours.length ? data.hours.join(" · ") : "Sin horario publicado."} {data.paymentMethods.length ? `Pagos: ${data.paymentMethods.map(v => paymentMethods.find(m => m.value === v)?.label ?? v).join(", ")}.` : "Sin medios de pago publicados."}</p>
      </Block>

      <SidePanel open={Boolean(editing)} onClose={() => setEditing(null)} title={`Editar «${editing?.title ?? ""}»`}>
        {editing && <SlideForm slide={editing} photos={home.photos} busy={busy} onCancel={() => setEditing(null)} onSave={async slide => {
          const ok = await setSlides(data.slides.map(s => s.id === slide.id ? slide : s), "Diapositiva guardada.");
          if (ok) setEditing(null);
          return ok;
        }} />}
      </SidePanel>

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} title={`¿Quitar «${removing?.title ?? ""}» de la portada?`} confirmLabel="Quitar diapositiva" danger busy={busy}
        onConfirm={() => { const target = removing; if (target) void setSlides(data.slides.filter(s => s.id !== target.id), "Diapositiva quitada.").then(ok => { if (ok) setRemoving(null); }); }}>
        <p>Deja de mostrarse en la portada. Puedes volver a crearla cuando quieras.</p>
      </ConfirmDialog>
    </>
  );
}
