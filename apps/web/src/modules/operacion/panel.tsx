"use client";
import { EntityList } from "@/components/entity-list";
import { SkeletonLines } from "@/components/skeleton";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, mutation, type User } from "@/lib/client";
import { OperationForm } from "./form";
import { CategoryOrder } from "./category-order";
import { CatalogAdvanced } from "./catalog-panel";
import { PurchasesPanel } from "./purchases-panel";
import { LayoutPanel } from "./layout-panel";
import { SettingsPanel } from "./settings-panel";
import type { Meta, Execute } from "./types";
import type { RestaurantSettings } from "@restaurant/contracts";

export function OperationsPanel({ user }: { user: User }) {
  const [data, setData] = useState<Meta | null>(null), [config, setConfig] = useState<{ version: number; data: RestaurantSettings } | null>(null);
  const [tab, setTab] = useState("purchases"), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const keys = useRef(new Map<string, string>());
  const load = useCallback(async () => {
    const [metadata, settings] = await Promise.all([api<Meta>("operations/metadata"), user.role === "ADMIN" ? api<{ version: number; data: RestaurantSettings }>("operations/settings") : Promise.resolve(null)]);
    setData(metadata); setConfig(settings);
  }, [user.role]);
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, [load]);
  const execute: Execute = async (path, input, method = "POST", key) => {
    const signature = `${path}:${JSON.stringify(input)}`;
    const operationKey = keys.current.get(signature) ?? key ?? crypto.randomUUID();
    keys.current.set(signature, operationKey); setBusy(true); setMessage("");
    try {
      await mutation(`operations/${path}`, input, method, { "Idempotency-Key": operationKey });
      keys.current.delete(signature); await load(); setRefresh(v => v + 1); setMessage("Cambios guardados.");
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  };
  const tabs = user.role === "ADMIN" ? [["purchases", "Compras y producción"], ["catalog", "Catálogo avanzado"], ["layout", "Zonas, estaciones y plano"], ["settings", "Configuración y personal"]] : [["purchases", "Compras y producción"]];
  return <div className="operation-panel" aria-busy={busy}>
    <nav className="order-actions" aria-label="Gestión del restaurante">{tabs.map(([id, label]) => <button className="button button-outline" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav>
    {message && <p role="status">{message}</p>}
    {!data ? <SkeletonLines lines={4} label="Cargando operación…" /> : <fieldset className="operation-content" disabled={busy}>
      {tab === "purchases" && <PurchasesPanel data={data} execute={execute} />}
      {tab === "catalog" && <><section className="surface"><h2>Categorías y horarios</h2><CategoryOrder key={data.categories.map(c => `${c.id}:${c.version}`).join(",")} categories={data.categories} execute={execute} /><EntityList items={data.categories} getKey={c => c.id} entity="categoría" getLabel={c => <>{c.name} · Orden {c.position}</>} render={c => <><OperationForm title="Categoría" path="master/category" execute={execute} extra={{ id: c.id, version: c.version }} fields={[{ name: "name", label: "Nombre", value: c.name, required: true }, { name: "position", label: "Orden", type: "number", min: "0", value: c.position }, { name: "startTime", label: "Desde", type: "time", value: c.startTime || "" }, { name: "endTime", label: "Hasta", type: "time", value: c.endTime || "" }, { name: "active", label: "Activa", type: "checkbox", value: c.active }]} /></>} /></section><CatalogAdvanced data={data} execute={execute} /></>}
      {tab === "layout" && <LayoutPanel data={data} execute={execute} />}
      {tab === "settings" && config && <SettingsPanel key={config.version} config={config} data={data} execute={execute} refresh={refresh} />}
    </fieldset>}
  </div>;
}
