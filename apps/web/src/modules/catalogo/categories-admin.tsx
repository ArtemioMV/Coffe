"use client";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type Run } from "@/lib/client";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";

export type AdminCategory = { id: string; name: string; active: boolean; position: number; startTime: string | null; endTime: string | null; version: number };

const schedule = (c: AdminCategory) => c.startTime && c.endTime ? `${c.startTime} – ${c.endTime}` : "Todo el día";
/** Guarda la categoría completa (el endpoint de Gestión exige todos los campos y la versión). */
const save = (c: AdminCategory, change: Partial<AdminCategory>) => mutation("operations/master/category", {
  id: c.id, version: c.version, name: c.name, position: c.position, active: c.active, startTime: c.startTime ?? "", endTime: c.endTime ?? "", ...change
});

/**
 * Categorías de la carta: va primero en la vista Carta, con cuántas hay y cuántas se ven, cuántos platos
 * tiene cada una, horario, estado y su menú «⋮» (editar, ver sus platos, subir o bajar, ocultar o mostrar).
 * Es el único lugar donde se crean y gestionan.
 */
export function CategoriesAdmin({ categories, counts, run, busy, loaded, onShow }: {
  categories: AdminCategory[];
  counts: Map<string, number>;
  run: Run;
  busy: boolean;
  loaded: boolean;
  onShow: (id: string) => void;
}) {
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [disabling, setDisabling] = useState<AdminCategory | null>(null);
  const paged = usePaged(categories, 12);
  const visible = categories.filter(c => c.active).length;
  const summary = categories.length === 1 ? "1 categoría" : `${categories.length} categorías`;
  /** Cambia el orden en la carta: se guarda la lista completa (con versiones) en una sola operación. */
  function move(index: number, step: -1 | 1) {
    const order = [...categories];
    const [item] = order.splice(index, 1);
    order.splice(index + step, 0, item);
    void run(() => mutation("operations/categories/order", order.map(c => ({ id: c.id, version: c.version })), "PUT"), `«${item.name}» ${step < 0 ? "sube" : "baja"} en la carta.`);
  }
  return (
    <section className="surface table-scroll" aria-labelledby="categorias-tabla" aria-busy={!loaded}>
      <div className="table-head">
        <div>
          <h2 id="categorias-tabla">Categorías</h2>
          {loaded && <p className="small-note table-summary">{summary} · {visible === categories.length ? "todas visibles en la carta" : `${visible} visibles en la carta`}</p>}
        </div>
        <PanelButton label="Agregar categoría" title="Nueva categoría" modal>
          {close => (
            <form onSubmit={e => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => { await mutation("categories", values); close(); }, `Categoría «${String(values.name).trim()}» creada.`);
            }}>
              <label>Nombre<input name="name" required minLength={2} maxLength={80} /></label>
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Crear categoría</Button>
                <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              </div>
            </form>
          )}
        </PanelButton>
      </div>
      <table>
        <caption className="sr-only">Categorías de la carta</caption>
        <thead><tr><th>Categoría</th><th className="numeric">Platos</th><th>Horario</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          {paged.pageItems.map(c => { const index = categories.indexOf(c); return (
            <tr key={c.id}>
              <td><strong>{c.name}</strong></td>
              <td className="numeric">{counts.get(c.id) ?? 0}</td>
              <td>{schedule(c)}</td>
              <td><span className={`badge ${c.active ? "status-ready" : "status-rejected"}`}>{c.active ? "Activa" : "Oculta"}</span></td>
              <td>
                <div className="row-actions">
                  <ActionMenu label={`Acciones de ${c.name}`} actions={[
                    { label: "Editar", onSelect: () => setEditing(c) },
                    { label: "Ver sus platos", onSelect: () => onShow(c.id), disabled: !counts.get(c.id) },
                    index > 0 && { label: "Subir en la carta", onSelect: () => move(index, -1) },
                    index < categories.length - 1 && { label: "Bajar en la carta", onSelect: () => move(index, 1) },
                    c.active
                      ? { label: "Ocultar de la carta", danger: true, onSelect: () => setDisabling(c) }
                      : { label: "Mostrar en la carta", onSelect: () => void run(() => save(c, { active: true }), `«${c.name}» vuelve a la carta.`) }
                  ]} />
                </div>
              </td>
            </tr>
          ); })}
          {!categories.length && <tr><td colSpan={5}>{loaded ? "Todavía no hay categorías. Crea la primera con «Agregar categoría»." : "Cargando categorías…"}</td></tr>}
        </tbody>
      </table>
      <Pagination {...paged} onPage={paged.setPage} label="categorías" />

      <SidePanel open={Boolean(editing)} onClose={() => setEditing(null)} title={editing ? `Editar «${editing.name}»` : "Editar categoría"} modal>
        {editing && (
          <form onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const target = editing;
            void run(async () => {
              await save(target, { name: String(f.get("name")), startTime: String(f.get("startTime") || "") || null, endTime: String(f.get("endTime") || "") || null, active: f.get("active") === "on" });
              setEditing(null);
            }, "Categoría actualizada.");
          }}>
            <label>Nombre<input name="name" required minLength={2} maxLength={80} defaultValue={editing.name} /></label>
            <p className="small-note">Horario opcional: fuera de él la categoría no aparece en la carta. Indica ambas horas o ninguna.</p>
            <div className="form-grid">
              <label>Desde<input name="startTime" type="time" defaultValue={editing.startTime ?? ""} /></label>
              <label>Hasta<input name="endTime" type="time" defaultValue={editing.endTime ?? ""} /></label>
            </div>
            <label><input name="active" type="checkbox" defaultChecked={editing.active} />Visible en la carta</label>
            <div className="order-actions">
              <Button disabled={busy}>Guardar categoría</Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </SidePanel>

      <ConfirmDialog open={Boolean(disabling)} onClose={() => setDisabling(null)} title={`¿Ocultar «${disabling?.name ?? ""}»?`}
        confirmLabel="Ocultar categoría" danger busy={busy}
        onConfirm={() => { const target = disabling; if (target) void run(() => save(target, { active: false }), `«${target.name}» ya no aparece en la carta.`); }}>
        <p>Sus {counts.get(disabling?.id ?? "") ?? 0} platos dejarán de verse en la carta pública. No se borra nada: puedes volver a mostrarla cuando quieras.</p>
      </ConfirmDialog>
    </section>
  );
}
