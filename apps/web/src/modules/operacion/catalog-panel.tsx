"use client";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import type { AdvancedProduct, Execute, Group, Meta, Option } from "./types";

const blankOption = (): Option => ({ name: "", priceExtra: "0.00", ingredientId: null, quantity: null, componentProductId: null });
export function CatalogAdvanced({ data, execute }: { data: Meta; execute: Execute }) {
  const [id, setId] = useState("");
  const product = data.products.find(p => p.id === id);
  return <section className="surface"><h2>Catálogo avanzado</h2><label>Producto<select value={id} onChange={e => setId(e.target.value)}><option value="">Selecciona un producto</option>{data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    {product && <ProductEditor key={`${id}-${product.version}`} product={product} data={data} execute={execute} />}
  </section>;
}
function ProductEditor({ product: p, data, execute }: { product: AdvancedProduct; data: Meta; execute: Execute }) {
  const [groups, setGroups] = useState<Group[]>(p.groups);
  const update = (index: number, change: Partial<Group>) => setGroups(old => old.map((group, i) => i === index ? { ...group, ...change } : group));
  function optionUpdate(index: number, option: number, values: Partial<Option>) {
    update(index, { options: groups[index].options.map((o, i) => i === option ? { ...o, ...values } : o) });
  }
  return <>
    <form onSubmit={e => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      void execute(`products/${p.id}`, { name: f.get("name"), description: f.get("description"), price: f.get("price"), categoryId: f.get("categoryId"), station: f.get("station"), imageUrl: f.get("imageUrl"), estimatedMinutes: f.get("minutes") ? Number(f.get("minutes")) : null, allergens: String(f.get("allergens") || "").split(",").map(s => s.trim()).filter(Boolean), tags: String(f.get("tags") || "").split(",").map(s => s.trim()).filter(Boolean), visibleQR: f.get("visibleQR") === "on", active: f.get("active") === "on", available: f.get("available") === "on", version: p.version }, "PUT");
    }}>
      <div className="operation-fields">
        <label>Nombre<input name="name" defaultValue={p.name} required /></label><label>Precio (S/)<input name="price" type="number" min="0" step="0.01" defaultValue={p.price} required /></label>
        <label>Categoría<select name="categoryId" defaultValue={p.categoryId}>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Estación<select name="station" defaultValue={p.station}>{data.stations.map(s => <option key={s.id} value={s.code}>{s.name}</option>)}</select></label>
        <label>Ruta o URL HTTPS de foto<input name="imageUrl" defaultValue={p.imageUrl} maxLength={500} /></label><label>Preparación estimada (minutos)<input name="minutes" type="number" min="1" max="240" defaultValue={p.estimatedMinutes ?? ""} /></label>
      </div>
      <label>Descripción<textarea name="description" defaultValue={p.description} maxLength={1000} /></label>
      <label>Alérgenos informados (separados por comas)<input name="allergens" defaultValue={p.allergens.join(", ")} /></label><label>Características (separadas por comas)<input name="tags" defaultValue={p.tags.join(", ")} /></label>
      <div className="operation-fields"><label><input name="visibleQR" type="checkbox" defaultChecked={p.visibleQR} /> Visible en carta QR</label><label><input name="active" type="checkbox" defaultChecked={p.active} /> Producto activo</label><label><input name="available" type="checkbox" defaultChecked={p.available} /> Disponible manualmente</label></div>
      <Button>Guardar ficha del producto</Button>
    </form>
    <h3>Modificadores y opciones de combo</h3><p className="small-note">Cada grupo permite exigir opciones. Un componente de combo añade su receta; el precio extra es el que configures aquí.</p>
    {groups.map((g, index) => <fieldset key={index}><legend>Grupo {index + 1}</legend><div className="operation-fields"><label>Nombre<input value={g.name} onChange={e => update(index, { name: e.target.value })} /></label><label>Mínimo<input type="number" min="0" max="20" value={g.minimum} onChange={e => update(index, { minimum: Number(e.target.value) })} /></label><label>Máximo<input type="number" min="1" max="20" value={g.maximum} onChange={e => update(index, { maximum: Number(e.target.value) })} /></label></div>
      {g.options.map((o, option) => <fieldset key={option}><legend>Opción {option + 1}</legend><div className="operation-fields"><label>Nombre<input value={o.name} onChange={e => optionUpdate(index, option, { name: e.target.value })} /></label><label>Extra (S/)<input type="number" min="0" step="0.01" value={o.priceExtra} onChange={e => optionUpdate(index, option, { priceExtra: e.target.value })} /></label>
        <label>Insumo a ajustar<select value={o.ingredientId ?? ""} onChange={e => optionUpdate(index, option, { ingredientId: e.target.value || null, quantity: e.target.value ? "0.000" : null })}><option value="">Sin ajuste</option>{data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></label>
        {o.ingredientId && <label>Cantidad por unidad (+ / −)<input type="number" step="0.001" value={o.quantity ?? "0"} onChange={e => optionUpdate(index, option, { quantity: e.target.value })} /></label>}
        <label>Componente de combo<select value={o.componentProductId ?? ""} onChange={e => optionUpdate(index, option, { componentProductId: e.target.value || null })}><option value="">Ninguno</option>{data.products.filter(item => item.id !== p.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div><Button variant="ghost" onClick={() => update(index, { options: g.options.filter((_, i) => i !== option) })}>Retirar opción</Button></fieldset>)}
      <div className="order-actions"><Button variant="outline" onClick={() => update(index, { options: [...g.options, blankOption()] })}>Añadir opción</Button><Button variant="ghost" onClick={() => setGroups(old => old.filter((_, i) => i !== index))}>Retirar grupo</Button></div>
    </fieldset>)}
    <div className="order-actions"><Button variant="outline" onClick={() => setGroups(old => [...old, { name: "", minimum: 0, maximum: 1, options: [blankOption()] }])}>Añadir grupo</Button><Button onClick={() => void execute(`products/${p.id}/modifiers`, { version: p.version, groups }, "PUT")}>Guardar opciones y combos</Button></div>
  </>;
}
