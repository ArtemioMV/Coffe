"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Button } from "@restaurant/ui";
import type { Execute } from "./types";
import { PanelButton } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
type State = { state: { status: string; database: string; redis: { cache: string; queue: string } }; pending: number; events: { id: string; type: string; attempts: number; failed: boolean }[]; alerts: { id: string; kind: string }[] };
export function DiagnosticsPanel({ execute, refresh = 0 }: { execute: Execute; refresh?: number }) {
  const [data, setData] = useState<State | null>(null), [audit, setAudit] = useState<{ id: string; action: string; actorId: string; resource: string }[]>([]), [error, setError] = useState("");
  useEffect(() => { void Promise.all([api<State>("operations/diagnostics"), api<{ entries: typeof audit }>("operations/audit")]).then(([state, result]) => { setData(state); setAudit(result.entries); }).catch(e => setError(e.message)); }, [refresh]);
  return <section className="surface"><h2>Operación y auditoría</h2>{error && <p role="alert">{error}</p>}{data && <><p>Base: {data.state.database} · Redis caché: {data.state.redis.cache} · Redis colas: {data.state.redis.queue} · Outbox pendiente: {data.pending}</p>
    {data.events.map(e => <p key={e.id}>{e.type} · Intentos {e.attempts} · {e.failed ? "Entrega fallida" : "Pendiente"} <Button variant="outline" onClick={() => void execute(`outbox/${e.id}/retry`, {})}>Reintentar entrega</Button></p>)}
    {data.alerts.map(a => <p key={a.id}>{a.kind} · {a.id}</p>)}
  </>}
    <div className="section-actions">
      <PanelButton label="Ver auditoría" title="Últimas acciones auditadas" description="Quién hizo qué y cuándo." wide>
        <AuditTable entries={audit} />
      </PanelButton>
    </div>
  </section>;
}

/** Auditoría paginada dentro del panel lateral. */
function AuditTable({ entries }: { entries: { id: string; action: string; actorId: string; resource: string }[] }) {
  const paged = usePaged(entries, 15);
  if (!entries.length) return <p className="report-empty">Sin acciones registradas.</p>;
  return <>
    <div className="report-scroll"><table><thead><tr><th>Acción</th><th>Responsable</th><th>Recurso</th></tr></thead><tbody>{paged.pageItems.map(e => <tr key={e.id}><td>{e.action}</td><td>{e.actorId}</td><td>{e.resource}</td></tr>)}</tbody></table></div>
    <Pagination {...paged} onPage={paged.setPage} label="acciones" />
  </>;
}
