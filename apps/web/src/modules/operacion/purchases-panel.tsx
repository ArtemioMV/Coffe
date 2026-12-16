"use client";
import { PanelButton } from "@/components/side-panel";
import { EntityList } from "@/components/entity-list";
import { Pagination, usePaged } from "@/components/pagination";
import { Select } from "@/components/select";
import { useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { dateTime } from "@/lib/client";
import { OperationForm } from "./form";
import { Block } from "./block";
import type { Execute, Meta } from "./types";

const purchaseStatus: Record<string, string> = { DRAFT: "Por recibir", SENT: "Por recibir", PARTIAL: "Recibida en parte", RECEIVED: "Recibida" };
const NEEDS_INGREDIENTS = "Primero registra los insumos en Inventario → Agregar insumo.";

/** Compras y producción: proveedores, compras con su recepción, lotes de preparación, subrecetas y conteo físico. */
export function PurchasesPanel({ data, execute }: { data: Meta; execute: Execute }) {
  const pagedPurchases = usePaged(data.purchases, 10);
  const suppliers = data.suppliers.filter(s => s.active);
  const hasIngredients = data.ingredients.length > 0;
  const preparations = data.ingredients.filter(i => i.isPreparation);
  return <>
    <Block title="Proveedores" actions={
      <PanelButton label="Agregar proveedor" title="Nuevo proveedor" modal>
        {close => <OperationForm onDone={close} title="Proveedor" submitLabel="Guardar proveedor" path="master/supplier" execute={execute} fields={[{ name: "name", label: "Nombre del proveedor", required: true }, { name: "document", label: "RUC o documento" }, { name: "contact", label: "Contacto (teléfono o correo)" }]} />}
      </PanelButton>
    }>
      <EntityList items={data.suppliers} getKey={s => s.id} getName={s => s.name} entity="proveedor" plural="proveedores" empty="Todavía no hay proveedores. Agrega el primero para registrar compras."
        getLabel={s => <>{s.name}{s.document && <small> · {s.document}</small>}{!s.active && <small> · Inactivo</small>}</>}
        render={(s, close) => <OperationForm onDone={close} title="Proveedor" path="master/supplier" execute={execute} extra={{ id: s.id, version: s.version }} fields={[{ name: "name", label: "Nombre", value: s.name, required: true }, { name: "document", label: "Documento", value: s.document }, { name: "contact", label: "Contacto", value: s.contact }, { name: "active", label: "Activo", type: "checkbox", value: s.active }]} />} />
    </Block>

    <Block title="Compras" actions={
      <PanelButton label="Registrar compra" title="Registrar compra" description="Lo comprado entra al inventario cuando registras su recepción." wide>
        {close => !suppliers.length ? <p className="info-banner">Primero agrega un proveedor.</p>
          : !hasIngredients ? <p className="info-banner">{NEEDS_INGREDIENTS}</p>
          : <PurchaseForm data={data} execute={execute} close={close} />}
      </PanelButton>
    }>
      {pagedPurchases.total ? (
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Compras registradas</caption>
            <thead><tr><th>Proveedor</th><th className="hide-narrow">Fecha</th><th className="numeric hide-narrow">Insumos</th><th className="numeric hide-narrow">Importe</th><th className="hide-narrow">Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {pagedPurchases.pageItems.map(p => {
                const total = money(p.lines.reduce((sum, l) => sum + Number(l.quantity) * Number(l.unitCost), 0).toFixed(2));
                const statusText = purchaseStatus[p.status] ?? p.status;
                return (
                <tr key={`${p.id}-${p.version}`}>
                  <td><strong>{p.supplier.name}</strong><small className="show-narrow">{statusText} · {total}{p.createdAt ? ` · ${dateTime(p.createdAt)}` : ""}</small></td>
                  <td className="hide-narrow">{p.createdAt ? dateTime(p.createdAt) : "—"}</td>
                  <td className="numeric hide-narrow">{p.lines.length}</td>
                  <td className="numeric hide-narrow">{total}</td>
                  <td className="hide-narrow">{statusText}</td>
                  <td><div className="row-actions">{p.status !== "RECEIVED" && <PurchaseReceipt purchase={p} data={data} execute={execute} />}</div></td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="report-empty">Todavía no hay compras registradas.</p>}
      <Pagination {...pagedPurchases} onPage={pagedPurchases.setPage} label="compras" />
    </Block>

    <Block title="Producción y conteo" note={hasIngredients ? "Lotes de preparaciones propias (salsas, masas…), su receta por unidad y el conteo físico del almacén." : NEEDS_INGREDIENTS}
      actions={hasIngredients && <>
        <PanelButton label="Lote de preparación" title="Registrar lote de preparación" description="Descuenta los insumos de su subreceta y suma la preparación al inventario." modal>
          {close => preparations.length
            ? <OperationForm onDone={close} title="Lote de preparación" submitLabel="Registrar lote" path="production" execute={execute} fields={[{ name: "preparationId", label: "Preparación", required: true, options: preparations.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` })) }, { name: "quantity", label: "Cantidad producida", type: "number", min: "0.001", step: "0.001", required: true }, { name: "reason", label: "Motivo o lote", required: true }]} />
            : <p className="info-banner">Aún no hay preparaciones: define primero la subreceta de un insumo propio.</p>}
        </PanelButton>
        <PanelButton label="Subreceta" title="Subreceta por unidad producida" description="Qué insumos consume producir una unidad de la preparación." wide>
          {close => <RecipePreparation data={data} execute={execute} close={close} />}
        </PanelButton>
        <PanelButton label="Conteo físico" title="Conteo físico" description="Ajusta el saldo al conteo real del almacén; queda registrado con tu usuario." modal>
          {close => <PhysicalCount data={data} execute={execute} close={close} />}
        </PanelButton>
      </>} />
  </>;
}

function PurchaseForm({ data, execute, close }: { data: Meta; execute: Execute; close: () => void }) {
  const [lines, setLines] = useState([crypto.randomUUID()]);
  const key = useRef("");
  const materials = data.ingredients.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` }));
  return (
    <form onChange={() => { key.current = ""; }} onSubmit={e => {
      e.preventDefault(); const values = new FormData(e.currentTarget); key.current ||= crypto.randomUUID();
      void execute("purchases", { supplierId: values.get("supplier"), lines: lines.map(id => ({ ingredientId: values.get(`material-${id}`), quantity: values.get(`qty-${id}`), unitCost: values.get(`cost-${id}`) })) }, "POST", key.current)
        .then(ok => { if (ok) { key.current = ""; close(); } });
    }}>
      <label>Proveedor<Select name="supplier" required placeholder="Elige el proveedor" options={data.suppliers.filter(s => s.active).map(s => ({ value: s.id, label: s.name }))} /></label>
      {lines.map((id, index) => (
        <fieldset key={id} className="settings-group">
          <legend>Insumo {index + 1}</legend>
          <div className="operation-fields">
            <label>Insumo<Select name={`material-${id}`} required placeholder="Elige el insumo" options={materials} /></label>
            <label>Cantidad<input name={`qty-${id}`} type="number" inputMode="decimal" min="0.001" step="0.001" required /></label>
            <label>Costo unitario (S/)<input name={`cost-${id}`} type="number" inputMode="decimal" min="0" step="0.0001" required /></label>
          </div>
          {lines.length > 1 && <Button type="button" variant="ghost" onClick={() => setLines(old => old.filter(v => v !== id))}>Quitar este insumo</Button>}
        </fieldset>
      ))}
      <div className="order-actions">
        <Button type="button" variant="outline" onClick={() => setLines(old => [...old, crypto.randomUUID()])}>Añadir otro insumo</Button>
        <Button className="button-primary">Registrar compra</Button>
      </div>
    </form>
  );
}

function PurchaseReceipt({ purchase: p, data, execute }: { purchase: Meta["purchases"][number]; data: Meta; execute: Execute }) {
  const key = useRef("");
  return <PanelButton label="Recibir" title={`Recepción · ${p.supplier.name}`} description="Indica lo recibido por insumo; una recepción parcial se completa después.">
    {close => (
      <form onChange={() => { key.current = ""; }} onSubmit={e => {
        e.preventDefault(); const values = new FormData(e.currentTarget); key.current ||= crypto.randomUUID();
        const lines = p.lines.map(l => ({ id: l.id, quantity: String(values.get(l.id) || "0") })).filter(l => Number(l.quantity) > 0);
        void execute(`purchases/${p.id}/receive`, { version: p.version, lines }, "POST", key.current).then(ok => { if (ok) { key.current = ""; close(); } });
      }}>
        {p.lines.map(line => {
          const pending = Math.max(0, Math.round(Number(line.quantity) * 1000) - Math.round(Number(line.received) * 1000)) / 1000;
          const ingredient = data.ingredients.find(i => i.id === line.ingredientId);
          return <label key={line.id}>{ingredient?.name ?? "Insumo"} · recibido {String(line.received)} de {String(line.quantity)} {ingredient?.unit}
            <input name={line.id} type="number" inputMode="decimal" min="0" step="0.001" max={String(pending)} defaultValue={String(pending)} disabled={pending === 0} />
          </label>;
        })}
        <div className="order-actions">
          <Button className="button-primary">Registrar recepción</Button>
          <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
        </div>
      </form>
    )}
  </PanelButton>;
}

function RecipePreparation({ data, execute, close }: { data: Meta; execute: Execute; close: () => void }) {
  const [id, setId] = useState("");
  const ingredient = data.ingredients.find(i => i.id === id);
  const others = data.ingredients.filter(i => i.id !== id);
  return <>
    <label>Preparación<Select value={id} onChange={e => setId(e.target.value)} placeholder="Elige el insumo que se produce" options={data.ingredients.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` }))} /></label>
    {ingredient && (others.length ? (
      <form key={id} onSubmit={e => {
        e.preventDefault(); const values = new FormData(e.currentTarget);
        const items = others.map(i => ({ ingredientId: i.id, quantity: String(values.get(i.id) || "0") })).filter(i => Number(i.quantity) > 0);
        void execute("master/preparation", { preparationId: id, version: ingredient.version, items }).then(ok => { if (ok) close(); });
      }}>
        <p className="small-note">Cantidad de cada insumo para producir 1 {ingredient.unit} de {ingredient.name}. Deja en 0 los que no usa.</p>
        <div className="operation-fields">
          {others.map(i => <label key={i.id}>{i.name} ({i.unit})<input name={i.id} type="number" inputMode="decimal" min="0" step="0.001" defaultValue={String(data.preparations.find(r => r.preparationId === id && r.ingredientId === i.id)?.quantity ?? "0")} /></label>)}
        </div>
        <Button className="button-primary">Guardar subreceta</Button>
      </form>
    ) : <p className="info-banner">Hace falta al menos otro insumo para armar la subreceta.</p>)}
  </>;
}

function PhysicalCount({ data, execute, close }: { data: Meta; execute: Execute; close: () => void }) {
  const [id, setId] = useState("");
  const ingredient = data.ingredients.find(i => i.id === id);
  return <>
    <label>Insumo<Select value={id} onChange={e => setId(e.target.value)} placeholder="Elige el insumo" options={data.ingredients.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` }))} /></label>
    {ingredient && <OperationForm key={`${id}-${ingredient.version}`} onDone={close} title="Conteo físico" submitLabel="Registrar conteo" path="count" execute={execute} extra={{ ingredientId: id, version: ingredient.version }}
      fields={[{ name: "counted", label: `Cantidad contada (${ingredient.unit}) · saldo actual ${ingredient.stock}`, type: "number", min: "0", step: "0.001", required: true }, { name: "reason", label: "Motivo o acta de conteo", required: true }]} />}
  </>;
}
