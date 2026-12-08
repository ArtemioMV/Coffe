"use client";
import { SkeletonLines } from "@/components/skeleton";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, mutation, type User } from "@/lib/client";
import { CatalogAdvanced } from "./catalog-panel";
import { PurchasesPanel } from "./purchases-panel";
import { LayoutPanel } from "./layout-panel";
import { SettingsPanel } from "./settings-panel";
import { PrintersPanel } from "@/modules/impresion/printers-panel";
import type { Meta, Execute } from "./types";
import type { RestaurantSettings } from "@restaurant/contracts";
import { useRun } from "@/lib/use-run";

export function OperationsPanel({ user, reload }: { user: User; reload: number }) {
  const [data, setData] = useState<Meta | null>(null), [config, setConfig] = useState<{ version: number; data: RestaurantSettings } | null>(null);
  const [tab, setTab] = useState("purchases"), [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const keys = useRef(new Map<string, string>());
  const load = useCallback(async (signal?: AbortSignal) => {
    const [metadata, settings] = await Promise.all([api<Meta>("operations/metadata", { signal }), user.role === "ADMIN" ? api<{ version: number; data: RestaurantSettings }>("operations/settings", { signal }) : Promise.resolve(null)]);
    if (signal?.aborted) return;
    setData(metadata); setConfig(settings);
    setLoadError("");
  }, [user.role]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(e => { if (!controller.signal.aborted) setLoadError(e.message); });
    return () => controller.abort();
  }, [load, reload]);
  const afterSave = useCallback(async () => { await load(); setRefresh(v => v + 1); }, [load]);
  const { run, busy } = useRun(afterSave);
  /** Guarda con clave de idempotencia (la misma si se reintenta el mismo envío). `true` si se guardó: el formulario se cierra. */
  const execute: Execute = async (path, input, method = "POST", key) => {
    const signature = `${path}:${JSON.stringify(input)}`;
    const operationKey = keys.current.get(signature) ?? key ?? crypto.randomUUID();
    keys.current.set(signature, operationKey);
    let saved = false;
    await run(async () => {
      await mutation(`operations/${path}`, input, method, { "Idempotency-Key": operationKey });
      keys.current.delete(signature);
      saved = true;
    });
    return saved;
  };
  const tabs = user.role === "ADMIN" ? [["purchases", "Compras y producción"], ["catalog", "Catálogo avanzado"], ["layout", "Zonas, estaciones y plano"], ["printers", "Impresoras"], ["settings", "Configuración y personal"]] : [["purchases", "Compras y producción"]];
  return <div className="operation-panel" aria-busy={busy || (!data && !loadError)}>
    <nav className="subtabs" aria-label="Gestión del restaurante">{tabs.map(([id, label]) => <button type="button" className="button button-outline" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav>
    {loadError && <p className="error-banner" role="alert">{loadError}</p>}
    {!data && !loadError && <SkeletonLines lines={4} label="Cargando operación…" />}
    {data && <fieldset className="operation-content" disabled={busy}>
      {tab === "purchases" && <PurchasesPanel data={data} execute={execute} />}
      {/* Las categorías (crear, editar, ordenar, horarios) viven solo en Carta: antes se editaban en dos lugares. */}
      {tab === "catalog" && <CatalogAdvanced data={data} execute={execute} />}
      {tab === "layout" && <LayoutPanel data={data} execute={execute} />}
      {tab === "printers" && <PrintersPanel execute={execute} refresh={refresh} />}
      {tab === "settings" && config && <SettingsPanel key={config.version} config={config} data={data} execute={execute} refresh={refresh} />}
    </fieldset>}
  </div>;
}
