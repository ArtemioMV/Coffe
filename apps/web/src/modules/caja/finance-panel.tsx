"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, dateTime, mutation, type User } from "@/lib/client";
import { useRun } from "@/lib/use-run";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import { ActionMenu } from "@/components/action-menu";
import { Select } from "@/components/select";
import { creditNoteReasons, documentStatusLabel, documentTypeLabel, methodLabel } from "./labels";
import { ClosedAccountDocument } from "./closed-account-document";

type Doc = { id: string; series: string; number: number; type: string; status: string; environment: string; total: string; createdAt: string; providerReference: string | null; cdrDescription?: string | null; hasXml?: boolean; hasCdr?: boolean; annulled?: boolean; error: string | null };
type Data = {
  accounts: { id: string; tableName: string; status: string; openedAt: string }[];
  series: { id: string; type: string; series: string }[];
  documents: Doc[];
  payments: { id: string; amount: string; method: string; createdAt: string; order: { number: number; tableName: string }; refunds: { amount: string }[] }[];
  integrations: { fiscal: boolean; sunatDirect?: boolean; sunatEnv?: string };
};

/**
 * Documentos de venta y reembolsos del día a día. Emitir el comprobante de una cuenta recién cobrada se hace desde su
 * detalle en caja; aquí quedan las cuentas ya cerradas, la lista de documentos y los reembolsos.
 * Resultado y errores van al aviso (toast): un mensaje dentro de la sección quedaba tapado por el panel abierto.
 */
export function FinancePanel({ user, refresh = 0, onMutate }: { user: User; refresh?: number; onMutate?: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [annulling, setAnnulling] = useState<Doc | null>(null);
  const keys = useRef<Record<string, string>>({});
  const load = useCallback(() => api<Data>("operations/finance").then(next => { setData(next); setLoadError(""); }), []);
  useEffect(() => { void load().catch(e => setLoadError(e.message)); }, [load, refresh]);
  const documents = usePaged(data?.documents ?? [], 8);

  // Mismo comportamiento que las demás acciones del panel (lib/use-run.ts): recarga la lista y avisa a caja.
  const { run, busy } = useRun(async () => { await load(); onMutate?.(); });
  /** Operación idempotente: la misma clave mientras no cambie el formulario, para no duplicar si se reintenta. */
  const action = (scope: string, path: string, input: unknown, done: string, close?: () => void) => run(async () => {
    keys.current[scope] ||= crypto.randomUUID();
    await mutation(`operations/${path}`, input, "POST", { "Idempotency-Key": keys.current[scope] });
    delete keys.current[scope];
    close?.();
  }, done);

  const name = (d: Doc) => `${documentTypeLabel(d.type)} ${d.series}-${d.number}`;

  return (
    <section className="surface" aria-labelledby="documentos-titulo">
      <div className="table-head">
        <h2 id="documentos-titulo">Documentos y reembolsos</h2>
        {data && (
          <div className="order-actions">
            {user.role !== "SUPERVISOR" && (
              <PanelButton label="Emitir para cuenta cerrada" title="Comprobante de una cuenta cerrada" description="Para una cuenta recién cobrada, emítelo desde su detalle arriba. Aquí aparecen las cuentas pagadas que aún no tienen boleta ni factura.">
                {close => <ClosedAccountDocument accounts={data.accounts} busy={busy} run={(task, success) => run(async () => { await task(); close(); }, success)} />}
              </PanelButton>
            )}
            {["ADMIN", "SUPERVISOR"].includes(user.role) && (
              <PanelButton label="Registrar reembolso" title="Reembolso autorizado" description="Se registra en tu turno abierto y revierte los puntos correspondientes." modal>
                {close => (
                  <form
                    onChange={() => { delete keys.current.refund; }}
                    onSubmit={e => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void action("refund", `payments/${f.get("paymentId")}/refund`, { amount: f.get("amount"), reason: f.get("reason"), reduceCharge: f.get("reduceCharge") === "on" }, `Reembolso de ${money(String(f.get("amount")))} registrado.`, close);
                    }}
                  >
                    <label>Pago<Select name="paymentId" required placeholder="Elige el pago" options={data.payments.map(p => ({ value: p.id, label: `Mesa ${p.order.tableName} · #${p.order.number} · ${methodLabel(p.method)} ${money(p.amount)} · ${dateTime(p.createdAt)}${p.refunds.length ? " · con devoluciones" : ""}` }))} /></label>
                    <label>Importe (S/)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required /></label>
                    <label>Motivo<input name="reason" minLength={5} maxLength={300} required /></label>
                    <label><input name="reduceCharge" type="checkbox" defaultChecked /> Devolver consumo (reduce también el cargo)</label>
                    <p className="small-note">Si corriges un pago para volver a cobrarlo, desmarca la reducción del cargo.</p>
                    <div className="order-actions">
                      <Button className="button-primary" disabled={busy}>Registrar reembolso</Button>
                      <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                    </div>
                  </form>
                )}
              </PanelButton>
            )}
          </div>
        )}
      </div>

      {loadError && <p role="alert" className="error-banner">{loadError}</p>}
      {!data && !loadError && <p className="small-note">Cargando documentos…</p>}
      {data && (
        <>
          <p className="small-note">
            Facturación electrónica: {data.integrations.sunatDirect ? `SUNAT directo (${data.integrations.sunatEnv === "prod" ? "Producción" : "Beta"})` : data.integrations.fiscal ? "configurada (externa)" : "requiere credenciales SUNAT"}.
          </p>
          {documents.total ? (
            <div className="table-scroll">
              <table>
                <caption className="sr-only">Documentos emitidos</caption>
                <thead><tr><th>Documento</th><th className="hide-narrow">Fecha</th><th className="numeric">Importe</th><th className="hide-narrow">Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  {documents.pageItems.map(d => {
                    const statusLabel = documentStatusLabel(d.status, d.annulled);
                    return (
                    <tr key={d.id}>
                      <td>
                        <strong>{name(d)}</strong>
                        {d.environment === "beta" && d.type !== "TICKET" && <small>Prueba (beta), sin valor tributario</small>}
                        <small className="show-narrow">{statusLabel} · {dateTime(d.createdAt)}</small>
                      </td>
                      <td className="hide-narrow">{dateTime(d.createdAt)}</td>
                      <td className="numeric">{money(d.total)}</td>
                      <td className="hide-narrow">{statusLabel}{d.cdrDescription && <small>{d.cdrDescription}</small>}{d.error && <small>{d.error}</small>}</td>
                      <td>
                        <div className="row-actions">
                          <ActionMenu label={`Acciones de ${name(d)}`} actions={[
                            d.type !== "TICKET" && { label: "Ver e imprimir", onSelect: () => router.push(`/panel/documento/${d.id}`) },
                            d.hasXml && { label: "Descargar XML", onSelect: () => { window.location.href = `/api/v1/operations/documents/${d.id}/xml`; } },
                            d.hasCdr && { label: "Descargar CDR", onSelect: () => { window.location.href = `/api/v1/operations/documents/${d.id}/cdr`; } },
                            d.status === "FAILED" && { label: "Reintentar envío", disabled: busy, onSelect: () => void action(`retry-${d.id}`, `documents/${d.id}/retry`, {}, `${name(d)}: reintento solicitado.`) },
                            user.role === "ADMIN" && d.status === "ISSUED" && ["BOLETA", "FACTURA"].includes(d.type) && !d.annulled && { label: "Anular con nota de crédito", danger: true, onSelect: () => setAnnulling(d) }
                          ]} />
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="report-empty">Todavía no hay documentos emitidos.</p>}
          <Pagination {...documents} onPage={documents.setPage} label="documentos" />
        </>
      )}

      <SidePanel open={Boolean(annulling)} onClose={() => setAnnulling(null)} title={annulling ? `Anular ${name(annulling)}` : ""} description="Se emite una nota de crédito por el total. El comprobante queda anulado cuando SUNAT acepta la nota." modal>
        {annulling && data && (
          <form
            onChange={() => { delete keys.current[`nc-${annulling.id}`]; }}
            onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget), target = annulling;
              void action(`nc-${target.id}`, `documents/${target.id}/credit-note`, { seriesId: f.get("seriesId"), reasonCode: f.get("reasonCode"), reason: f.get("reason") }, `Nota de crédito de ${name(target)} registrada; se envía a SUNAT.`, () => setAnnulling(null));
            }}
          >
            {(() => {
              const options = data.series.filter(s => s.type === "NOTA_CREDITO" && s.series.startsWith(annulling.type === "FACTURA" ? "F" : "B"));
              return options.length
                ? <label>Serie de la nota de crédito<Select name="seriesId" required options={options.map(s => ({ value: s.id, label: s.series }))} /></label>
                : <p className="info-banner">No hay una serie de nota de crédito que empiece con {annulling.type === "FACTURA" ? "F" : "B"}. Créala en Gestión del restaurante → Configuración y personal.</p>;
            })()}
            <label>Motivo<Select name="reasonCode" required defaultValue="01" options={[...creditNoteReasons]} /></label>
            <label>Detalle<input name="reason" minLength={5} maxLength={250} required /></label>
            <div className="order-actions">
              <Button className="button-primary" disabled={busy}>Emitir nota de crédito</Button>
              <Button type="button" variant="ghost" onClick={() => setAnnulling(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </SidePanel>
    </section>
  );
}
