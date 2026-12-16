"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import { ActionMenu } from "@/components/action-menu";
import { Block } from "./block";
import type { AdvancedProduct, Execute, Group, Meta, Option } from "./types";

const blankOption = (): Option => ({ name: "", priceExtra: "0.00", ingredientId: null, quantity: null, componentProductId: null });
const list = (value: FormDataEntryValue | null) => String(value || "").split(",").map(s => s.trim()).filter(Boolean);

/**
 * Catálogo avanzado: tabla paginada de productos con lo que no está en Carta (minutos, alérgenos, características,
 * visibilidad QR, opciones y combos). Cada ficha se edita en un panel lateral desde «⋮», como el resto del panel.
 */
export function CatalogAdvanced({ data, execute }: { data: Meta; execute: Execute }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: string; part: "ficha" | "opciones" } | null>(null);
  const term = query.trim().toLocaleLowerCase("es");
  const category = (id: string) => data.categories.find(c => c.id === id)?.name ?? "";
  const filtered = data.products.filter(p => !term || `${p.name} ${category(p.categoryId)}`.toLocaleLowerCase("es").includes(term));
  const paged = usePaged(filtered, 10);
  const product = editing ? data.products.find(p => p.id === editing.id) : undefined;
  const close = () => setEditing(null);

  return (
    <Block title="Catálogo avanzado" note="Nombre, precio, categoría, estación, foto, descripción y disponibilidad se cambian en Carta. Aquí van los minutos de preparación, alérgenos, características, la visibilidad en la carta QR, las opciones y los combos."
      actions={
        <label className="search-field table-search">
          <Search aria-hidden />
          <span className="sr-only">Buscar producto</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar producto o categoría" />
        </label>
      }>
      <div className="table-scroll">
        <table>
          <caption className="sr-only">Productos del catálogo avanzado</caption>
          <thead><tr><th>Producto</th><th className="numeric hide-narrow">Minutos</th><th className="hide-narrow">Alérgenos</th><th className="numeric hide-narrow">Grupos de opciones</th><th className="hide-narrow">Carta QR</th><th><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody>
            {paged.pageItems.map(p => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong><small>{category(p.categoryId)}{!p.active && " · Retirado"}</small><small className="show-narrow">{p.estimatedMinutes ? `${p.estimatedMinutes} min · ` : ""}{p.groups.length} grupos de opciones{p.visibleQR ? "" : " · oculto en QR"}</small></td>
                <td className="numeric hide-narrow">{p.estimatedMinutes ?? "—"}</td>
                <td className="hide-narrow">{p.allergens.length ? p.allergens.join(", ") : "—"}</td>
                <td className="numeric hide-narrow">{p.groups.length}</td>
                <td className="hide-narrow">{p.visibleQR ? "Visible" : "Oculto"}</td>
                <td><div className="row-actions"><ActionMenu label={`Acciones de ${p.name}`} actions={[
                  { label: "Editar ficha", onSelect: () => setEditing({ id: p.id, part: "ficha" }) },
                  { label: "Opciones y combos", onSelect: () => setEditing({ id: p.id, part: "opciones" }) }
                ]} /></div></td>
              </tr>
            ))}
            {!paged.total && <tr><td colSpan={6}>{term ? `Ningún producto coincide con «${query}».` : "La carta todavía no tiene productos."}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pagination {...paged} onPage={paged.setPage} label="productos" />

      <SidePanel open={editing?.part === "ficha" && Boolean(product)} onClose={close} title={product ? `Ficha de «${product.name}»` : "Ficha del producto"}>
        {product && editing?.part === "ficha" && <ProductForm key={`${product.id}-${product.version}`} product={product} execute={execute} close={close} />}
      </SidePanel>
      <SidePanel open={editing?.part === "opciones" && Boolean(product)} onClose={close} wide
        title={product ? `Opciones y combos de «${product.name}»` : "Opciones y combos"}
        description="Cada grupo permite exigir opciones. Un componente de combo añade su receta; el precio extra es el que configures aquí.">
        {product && editing?.part === "opciones" && <ModifiersForm key={`${product.id}-${product.version}`} product={product} data={data} execute={execute} close={close} />}
      </SidePanel>
    </Block>
  );
}

/** Solo lo que Carta no edita; nombre, precio, categoría, estación, foto, descripción y publicación van en Carta. */
function ProductForm({ product: p, execute, close }: { product: AdvancedProduct; execute: Execute; close: () => void }) {
  return (
    <form onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      void execute(`products/${p.id}`, {
        estimatedMinutes: f.get("minutes") ? Number(f.get("minutes")) : null, allergens: list(f.get("allergens")), tags: list(f.get("tags")),
        visibleQR: f.get("visibleQR") === "on", version: p.version
      }, "PUT").then(ok => { if (ok) close(); });
    }}>
      <label>Preparación estimada (minutos)<input name="minutes" type="number" min="1" max="240" defaultValue={p.estimatedMinutes ?? ""} /></label>
      <label>Alérgenos informados (separados por comas)<input name="allergens" maxLength={600} defaultValue={p.allergens.join(", ")} /></label>
      <label>Características (separadas por comas)<input name="tags" maxLength={400} defaultValue={p.tags.join(", ")} /></label>
      <label><input name="visibleQR" type="checkbox" defaultChecked={p.visibleQR} />Visible en la carta QR</label>
      <div className="order-actions">
        <Button className="button-primary">Guardar ficha del producto</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}

function ModifiersForm({ product: p, data, execute, close }: { product: AdvancedProduct; data: Meta; execute: Execute; close: () => void }) {
  const [groups, setGroups] = useState<Group[]>(p.groups);
  const update = (index: number, change: Partial<Group>) => setGroups(old => old.map((group, i) => i === index ? { ...group, ...change } : group));
  const optionUpdate = (index: number, option: number, values: Partial<Option>) =>
    update(index, { options: groups[index].options.map((o, i) => i === option ? { ...o, ...values } : o) });
  return (
    <>
      {!groups.length && <p className="small-note">Este producto no tiene opciones. Agrega un grupo (por ejemplo «Guarnición») y sus opciones.</p>}
      {groups.map((g, index) => (
        <fieldset key={index} className="settings-group">
          <legend>Grupo {index + 1}</legend>
          <div className="operation-fields">
            <label>Nombre<input value={g.name} onChange={e => update(index, { name: e.target.value })} /></label>
            <label>Mínimo<input type="number" min="0" max="20" value={g.minimum} onChange={e => update(index, { minimum: Number(e.target.value) })} /></label>
            <label>Máximo<input type="number" min="1" max="20" value={g.maximum} onChange={e => update(index, { maximum: Number(e.target.value) })} /></label>
          </div>
          {g.options.map((o, option) => (
            <fieldset key={option} className="settings-group">
              <legend>Opción {option + 1}</legend>
              <div className="operation-fields">
                <label>Nombre<input value={o.name} onChange={e => optionUpdate(index, option, { name: e.target.value })} /></label>
                <label>Extra (S/)<input type="number" min="0" step="0.01" value={o.priceExtra} onChange={e => optionUpdate(index, option, { priceExtra: e.target.value })} /></label>
                <label>Insumo a ajustar<select value={o.ingredientId ?? ""} onChange={e => optionUpdate(index, option, { ingredientId: e.target.value || null, quantity: e.target.value ? "0.000" : null })}>
                  <option value="">Sin ajuste</option>
                  {data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                </select></label>
                {o.ingredientId && <label>Cantidad por unidad (+ / −)<input type="number" step="0.001" value={o.quantity ?? "0"} onChange={e => optionUpdate(index, option, { quantity: e.target.value })} /></label>}
                <label>Componente de combo<select value={o.componentProductId ?? ""} onChange={e => optionUpdate(index, option, { componentProductId: e.target.value || null })}>
                  <option value="">Ninguno</option>
                  {data.products.filter(item => item.id !== p.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
              </div>
              <Button type="button" variant="ghost" onClick={() => update(index, { options: g.options.filter((_, i) => i !== option) })}>Retirar opción</Button>
            </fieldset>
          ))}
          <div className="order-actions">
            <Button type="button" variant="outline" onClick={() => update(index, { options: [...g.options, blankOption()] })}>Añadir opción</Button>
            <Button type="button" variant="ghost" onClick={() => setGroups(old => old.filter((_, i) => i !== index))}>Retirar grupo</Button>
          </div>
        </fieldset>
      ))}
      <div className="order-actions">
        <Button type="button" variant="outline" onClick={() => setGroups(old => [...old, { name: "", minimum: 0, maximum: 1, options: [blankOption()] }])}>Añadir grupo</Button>
        <Button type="button" className="button-primary" onClick={() => void execute(`products/${p.id}/modifiers`, { version: p.version, groups }, "PUT").then(ok => { if (ok) close(); })}>Guardar opciones y combos</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </>
  );
}
