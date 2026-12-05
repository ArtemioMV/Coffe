"use client";
import { PanelButton } from "@/components/side-panel";
import { EntityList } from "@/components/entity-list";
import { Pagination, usePaged } from "@/components/pagination";
import { useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { OperationForm } from "./form";
import type { Execute, Meta } from "./types";

export function PurchasesPanel({ data, execute }: { data: Meta; execute: Execute }) {
  const [lines, setLines] = useState([crypto.randomUUID()]);
  const key = useRef("");
  const pagedPurchases = usePaged(data.purchases, 10);
  const materials = data.ingredients.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` }));
  return <>
    <OperationForm title="Proveedor" path="master/supplier" execute={execute} fields={[{ name: "name", label: "Nombre del proveedor", required: true }, { name: "document", label: "RUC o documento" }, { name: "contact", label: "Contacto" }]} />
    <section className="surface"><h3>Proveedores</h3><EntityList items={data.suppliers} getKey={s => s.id} entity="proveedor" plural="proveedores" getLabel={s => <>{s.name}{s.active ? "" : " · Inactivo"}</>} render={s => <><OperationForm title="Proveedor" path="master/supplier" execute={execute} extra={{ id: s.id, version: s.version }} fields={[{ name: "name", label: "Nombre", value: s.name, required: true }, { name: "document", label: "Documento", value: s.document }, { name: "contact", label: "Contacto", value: s.contact }, { name: "active", label: "Activo", type: "checkbox", value: s.active }]} /></>} /></section>
    <form className="surface" onChange={() => { key.current = ""; }} onSubmit={e => {
      e.preventDefault(); const values = new FormData(e.currentTarget); key.current ||= crypto.randomUUID();
      void execute("purchases", { supplierId: values.get("supplier"), lines: lines.map(id => ({ ingredientId: values.get(`material-${id}`), quantity: values.get(`qty-${id}`), unitCost: values.get(`cost-${id}`) })) }, "POST", key.current).then(() => { key.current = ""; });
    }}>
      <h3>Registrar compra</h3>
      <label>Proveedor<select name="supplier" required><option value="">Selecciona</option>{data.suppliers.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {lines.map((id, index) => <fieldset key={id}><legend>Insumo {index + 1}</legend><div className="operation-fields"><label>Insumo<select name={`material-${id}`} required>{materials.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label><label>Cantidad<input name={`qty-${id}`} type="number" min="0.001" step="0.001" required /></label><label>Costo unitario (S/)<input name={`cost-${id}`} type="number" min="0" step="0.0001" required /></label></div>{lines.length > 1 && <Button type="button" variant="ghost" onClick={() => setLines(old => old.filter(v => v !== id))}>Retirar línea</Button>}</fieldset>)}
      <div className="order-actions"><Button type="button" variant="outline" onClick={() => setLines(old => [...old, crypto.randomUUID()])}>Añadir insumo</Button><Button>Registrar compra</Button></div>
    </form>
    <section className="surface"><h3>Recepción de compras</h3>{pagedPurchases.pageItems.map(p => <PurchaseReceipt key={`${p.id}-${p.version}`} purchase={p} data={data} execute={execute} />)}<Pagination {...pagedPurchases} onPage={pagedPurchases.setPage} label="compras" /></section>
    <OperationForm title="Lote de preparación" path="production" execute={execute} fields={[{ name: "preparationId", label: "Preparación", required: true, options: data.ingredients.filter(i => i.isPreparation).map(i => ({ value: i.id, label: i.name })) }, { name: "quantity", label: "Cantidad producida", type: "number", min: "0.001", step: "0.001", required: true }, { name: "reason", label: "Motivo o lote", required: true }]} />
    <RecipePreparation data={data} execute={execute} />
    <PhysicalCount data={data} execute={execute} />
  </>;
}
function PurchaseReceipt({ purchase: p, data, execute }: { purchase: Meta["purchases"][number]; data: Meta; execute: Execute }) {
  const key = useRef("");
  return <div className="entity-row"><span className="entity-label">{p.supplier.name} · {p.status} · {p.id.slice(-8)}</span><PanelButton label="Registrar recepción" title={`Recepción · ${p.supplier.name}`} description="Indica lo recibido por insumo; las recepciones parciales se pueden completar después." wide>
    {close => (
    <form onChange={() => { key.current = ""; }} onSubmit={e => {
      e.preventDefault(); const values = new FormData(e.currentTarget); key.current ||= crypto.randomUUID();
      const lines = p.lines.map(l => ({ id: l.id, quantity: String(values.get(l.id) || "0") })).filter(l => Number(l.quantity) > 0);
      void execute(`purchases/${p.id}/receive`, { version: p.version, lines }, "POST", key.current).then(() => { key.current = ""; close(); });
    }}>{p.lines.map(line => { const pending = Math.max(0, Math.round(Number(line.quantity) * 1000) - Math.round(Number(line.received) * 1000)) / 1000; return <label key={line.id}>{data.ingredients.find(i => i.id === line.ingredientId)?.name} · recibido {String(line.received)} de {String(line.quantity)}<input name={line.id} type="number" min="0" step="0.001" max={String(pending)} defaultValue="0" disabled={p.status === "RECEIVED" || pending === 0} /></label>; })}{p.status !== "RECEIVED" && <Button>Registrar recepción parcial o completa</Button>}</form>
    )}
  </PanelButton></div>;
}
function RecipePreparation({ data, execute }: { data: Meta; execute: Execute }) {
  const [id, setId] = useState("");
  const ingredient = data.ingredients.find(i => i.id === id);
  return <section className="surface"><h3>Subreceta por unidad producida</h3><label>Preparación<select value={id} onChange={e => setId(e.target.value)}><option value="">Selecciona un insumo</option>{data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
    {ingredient && <form key={id} onSubmit={e => {
      e.preventDefault(); const values = new FormData(e.currentTarget);
      const items = data.ingredients.filter(i => i.id !== id).map(i => ({ ingredientId: i.id, quantity: String(values.get(i.id) || "0") })).filter(i => Number(i.quantity) > 0);
      void execute("master/preparation", { preparationId: id, version: ingredient.version, items });
    }}>{data.ingredients.filter(i => i.id !== id).map(i => <label key={i.id}>{i.name} ({i.unit})<input name={i.id} type="number" min="0" step="0.001" defaultValue={String(data.preparations.find(r => r.preparationId === id && r.ingredientId === i.id)?.quantity ?? "0")} /></label>)}<Button>Guardar subreceta</Button></form>}
  </section>;
}
function PhysicalCount({ data, execute }: { data: Meta; execute: Execute }) {
  const [id, setId] = useState("");
  const ingredient = data.ingredients.find(i => i.id === id);
  return <section className="surface"><h3>Conteo físico</h3><label>Insumo<select value={id} onChange={e => setId(e.target.value)}><option value="">Selecciona</option>{data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
    {ingredient && <OperationForm key={`${id}-${ingredient.version}`} title="Conteo físico" path="count" execute={execute} extra={{ ingredientId: id, version: ingredient.version }} fields={[{ name: "counted", label: `Cantidad contada (${ingredient.unit}); saldo actual ${ingredient.stock}`, type: "number", min: "0", step: "0.001", required: true }, { name: "reason", label: "Motivo o acta de conteo", required: true }]} />}
  </section>;
}
