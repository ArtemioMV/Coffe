"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { api, dateTime, mutation } from "@/lib/client";
import { EntityList } from "@/components/entity-list";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ActionMenu } from "@/components/action-menu";
import { Pagination, usePaged } from "@/components/pagination";
import { Select } from "@/components/select";
import { SkeletonLines } from "@/components/skeleton";
import { toast } from "@/components/toast";
import { Block } from "@/modules/operacion/block";
import type { Execute } from "@/modules/operacion/types";

type Printer = { id: string; name: string; host: string; port: number; width: number; stations: string[]; documents: string[]; autoPrint: boolean; active: boolean; version: number };
type Job = { id: string; kind: string; title: string; status: string; attempts: number; error: string; createdAt: string; printedAt: string | null; printer: { name: string } };
type Data = { printers: Printer[]; stations: { code: string; name: string; active: boolean }[]; agent: { configured: boolean; lastSeenAt: string | null; online: boolean }; jobs: Job[] };

const documentNames: Record<string, string> = { precuenta: "Precuenta", ticket: "Ticket interno de pago" };
const jobStatus: Record<string, string> = { PENDING: "En cola", SENDING: "Enviando", PRINTED: "Impreso", FAILED: "No se imprimió" };

/**
 * Gestión → Impresoras. Las impresoras térmicas están en la red del local y el sistema en internet: un agente en una PC
 * del local pide los trabajos y los envía a cada impresora. Aquí se registran las impresoras, qué imprime cada una y la
 * clave del agente.
 */
export function PrintersPanel({ execute, refresh }: { execute: Execute; refresh: number }) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState("");
  const load = useCallback(() => api<Data>("operations/printers").then(r => { setData(r); setError(""); }).catch(e => setError(e.message)), []);
  useEffect(() => { void load(); }, [load, refresh]);
  // El estado del agente cambia solo (se conecta o se cae): se consulta cada 15 s mientras la pantalla está abierta.
  useEffect(() => { const timer = setInterval(() => void load(), 15000); return () => clearInterval(timer); }, [load]);

  if (error) return <p role="alert" className="error-banner">{error}</p>;
  if (!data) return <SkeletonLines lines={4} label="Cargando impresoras…" />;
  const stationName = (code: string) => data.stations.find(s => s.code === code)?.name ?? code;
  const prints = (p: Printer) => [...p.stations.map(stationName).map(n => `comandas de ${n}`), ...p.documents.map(d => (documentNames[d] ?? d).toLocaleLowerCase("es"))].join(", ") || "nada asignado";
  return <>
    <AgentBlock agent={data.agent} onChange={load} />
    <Block title="Impresoras" note="Térmicas de red (Ethernet o wifi) con IP fija en la red del local. Cada una imprime las comandas de sus estaciones y, si se marca, la precuenta o el ticket de caja." actions={
      <PanelButton label="Agregar impresora" title="Nueva impresora" description="Usa la IP fija que muestra la hoja de autoprueba de la impresora.">
        {close => <PrinterForm stations={data.stations} execute={execute} onDone={close} />}
      </PanelButton>
    }>
      <EntityList items={data.printers} getKey={p => p.id} getName={p => p.name} entity="impresora" plural="impresoras" modal={false}
        empty="Todavía no hay impresoras. Agrega la de cocina, la de barra o la de caja con su IP local."
        getLabel={p => <>{p.name}<small> · {p.host}:{p.port} · {p.width} mm · {prints(p)}{p.autoPrint && p.stations.length ? " · comanda automática" : ""}</small>{!p.active && <small> · Desactivada</small>}</>}
        actions={p => [p.active && { label: "Imprimir prueba", onSelect: () => void execute(`printers/${p.id}/test`, {}) }]}
        render={(p, close) => <PrinterForm printer={p} stations={data.stations} execute={execute} onDone={close} />} />
    </Block>
    <JobsBlock jobs={data.jobs} execute={execute} />
  </>;
}

function AgentBlock({ agent, onChange }: { agent: Data["agent"]; onChange: () => unknown }) {
  const [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false), [token, setToken] = useState("");
  const key = useRef("");
  const server = typeof window === "undefined" ? "" : window.location.origin;
  const generate = async () => {
    key.current ||= crypto.randomUUID();
    setBusy(true);
    try {
      const result = await mutation<{ token: string }>("operations/printers/agent-token", {}, "POST", { "Idempotency-Key": key.current });
      key.current = "";
      setConfirming(false);
      setToken(result.token);
      toast("Clave del agente de impresión generada.");
      await onChange();
    } catch (e) { toast((e as Error).message || "No se pudo generar la clave.", "error"); }
    finally { setBusy(false); }
  };
  const status = !agent.configured ? "Sin configurar: genera la clave e instala el agente en una PC del local."
    : agent.online ? `Conectado · última consulta ${dateTime(agent.lastSeenAt!)}`
    : agent.lastSeenAt ? `Sin conexión desde ${dateTime(agent.lastSeenAt)}: revisa que la PC del agente esté encendida y con internet.` : "Clave generada; el agente aún no se ha conectado.";
  return (
    <Block title="Agente de impresión" note="Programa pequeño que corre en una PC del local (la que esté siempre encendida, p. ej. la de caja). Pide los trabajos al sistema por internet y los envía a las impresoras de la red." actions={
      <Button variant="outline" onClick={() => agent.configured ? setConfirming(true) : void generate()} disabled={busy}>{agent.configured ? "Generar clave nueva" : "Generar clave"}</Button>
    }>
      <p role="status"><strong>{status}</strong></p>
      <ConfirmDialog open={confirming} title="¿Generar una clave nueva?" confirmLabel="Generar clave nueva" danger busy={busy} onConfirm={() => void generate()} onClose={() => setConfirming(false)}>
        La clave actual dejará de funcionar: el agente se desconectará hasta que le pongas la nueva.
      </ConfirmDialog>
      <SidePanel open={Boolean(token)} onClose={() => setToken("")} title="Clave del agente" description="Se muestra una sola vez. Cópiala ahora; si la pierdes, genera otra." modal>
        <p>En la PC del local, junto a <code>print-agent.mjs</code>, crea el archivo <code>.env.agente</code> con:</p>
        <pre className="code-block">{`PRINT_AGENT_SERVER=${server}\nPRINT_AGENT_TOKEN=${token}`}</pre>
        <p>Inícialo con <code>node --env-file=.env.agente print-agent.mjs</code> (requiere Node 22). El estado de arriba pasará a «Conectado».</p>
        <div className="order-actions">
          <Button className="button-primary" onClick={() => void navigator.clipboard.writeText(`PRINT_AGENT_SERVER=${server}\nPRINT_AGENT_TOKEN=${token}`).then(() => toast("Copiado."), () => toast("No se pudo copiar; selecciona el texto.", "error"))}>Copiar</Button>
        </div>
      </SidePanel>
    </Block>
  );
}

function PrinterForm({ printer, stations, execute, onDone }: { printer?: Printer; stations: Data["stations"]; execute: Execute; onDone: () => void }) {
  const key = useRef("");
  const choices = stations.filter(s => s.active || printer?.stations.includes(s.code));
  return (
    <form className="operation-form" onChange={() => { key.current = ""; }} onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const input = {
        ...(printer ? { id: printer.id, version: printer.version } : {}),
        name: String(form.get("name") ?? ""), host: String(form.get("host") ?? ""), port: Number(form.get("port") || 9100), width: Number(form.get("width")),
        stations: form.getAll("stations").map(String), documents: form.getAll("documents").map(String),
        autoPrint: form.get("autoPrint") === "on", active: printer ? form.get("active") === "on" : true
      };
      key.current ||= crypto.randomUUID();
      void execute("printers", input, "POST", key.current).then(ok => { if (ok) { key.current = ""; onDone(); } });
    }}>
      <div className="operation-fields">
        <label>Nombre<input name="name" defaultValue={printer?.name} required maxLength={60} placeholder="Cocina" /></label>
        <label>IP local<input name="host" defaultValue={printer?.host} required inputMode="decimal" placeholder="192.168.1.50" autoComplete="off" /></label>
        <label>Puerto<input name="port" type="number" min={1} max={65535} defaultValue={printer?.port ?? 9100} required /></label>
        <label>Papel<Select name="width" defaultValue={String(printer?.width ?? 80)} options={[{ value: "80", label: "80 mm" }, { value: "58", label: "58 mm" }]} /></label>
      </div>
      <fieldset className="settings-group">
        <legend>Comandas de las estaciones</legend>
        {choices.length ? choices.map(s => <label key={s.code}><input type="checkbox" name="stations" value={s.code} defaultChecked={printer?.stations.includes(s.code)} /> {s.name}</label>)
          : <p className="small-note">No hay estaciones. Créalas en Zonas, estaciones y plano.</p>}
      </fieldset>
      <fieldset className="settings-group">
        <legend>Documentos de caja</legend>
        {Object.entries(documentNames).map(([value, label]) => <label key={value}><input type="checkbox" name="documents" value={value} defaultChecked={printer?.documents.includes(value)} /> {label}</label>)}
      </fieldset>
      <label><input type="checkbox" name="autoPrint" defaultChecked={printer?.autoPrint ?? true} /> Imprimir la comanda sola al confirmarse el pedido</label>
      {printer && <label><input type="checkbox" name="active" defaultChecked={printer.active} /> Activa</label>}
      <Button className="button-primary">{printer ? "Guardar cambios" : "Agregar impresora"}</Button>
    </form>
  );
}

function JobsBlock({ jobs, execute }: { jobs: Job[]; execute: Execute }) {
  const [filter, setFilter] = useState("");
  const shown = filter ? jobs.filter(j => j.status === filter) : jobs;
  const page = usePaged(shown, 10);
  return (
    <Block title="Últimos trabajos" note="Lo que se envió a imprimir. Si una impresora no responde, el sistema reintenta tres veces y avisa a administración.">
      {jobs.length ? <>
        <div className="table-filters"><label>Mostrar<Select value={filter} onChange={e => setFilter(e.target.value)} options={[{ value: "", label: "Todos" }, { value: "FAILED", label: "No se imprimieron" }, { value: "PENDING", label: "En cola" }, { value: "PRINTED", label: "Impresos" }]} /></label></div>
        <div className="table-scroll"><table>
          <caption className="sr-only">Trabajos de impresión</caption>
          <thead><tr><th className="hide-narrow">Fecha</th><th className="hide-narrow">Impresora</th><th>Documento</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody>{page.pageItems.map(j => <tr key={j.id}>
            <td className="hide-narrow">{dateTime(j.createdAt)}</td><td className="hide-narrow">{j.printer.name}</td>
            <td>{j.title}<small className="show-narrow">{j.printer.name} · {dateTime(j.createdAt)}</small></td>
            <td>{jobStatus[j.status] ?? j.status}{j.status === "FAILED" && j.error && <small className="cell-note">{j.error}</small>}</td>
            <td>{j.status === "FAILED" && <div className="row-actions"><ActionMenu label={`Acciones de ${j.title}`} actions={[{ label: "Reintentar", onSelect: () => void execute(`print-jobs/${j.id}/retry`, {}) }]} /></div>}</td>
          </tr>)}</tbody>
        </table></div>
        <Pagination {...page} onPage={page.setPage} label="trabajos" />
      </> : <p className="report-empty">Todavía no se ha enviado nada a imprimir.</p>}
    </Block>
  );
}
