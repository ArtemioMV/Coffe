"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@restaurant/ui";
import { BOLETA_ID_THRESHOLD_CENTS, customerProblem, money, decimal } from "@restaurant/contracts";
import { api, mutation, type Run } from "@/lib/client";
import { Select } from "@/components/select";
import { useDocumentLookup, type LookupState } from "./use-document-lookup";
import { documentStatusLabel, documentTypeLabel } from "./labels";

type Kind = "BOLETA" | "FACTURA" | "TICKET";
export type AccountDocument = { id: string; type: string; series: string; number: number; status: string; environment: string; annulled: boolean };
type SeriesData = { series: { id: string; type: string; series: string }[]; integrations: { fiscal: boolean; lookup: boolean } };


/**
 * Comprobante de una cuenta ya pagada, desde su propio detalle en caja (antes había que buscar la cuenta en una
 * lista de «Mesa X · código» dentro de otro panel). Muestra los documentos que ya tiene y, si falta, el formulario.
 * `amountCents`: importe del comprobante (venta + recargo, sin propina).
 */
export function IssueDocument({ accountId, amountCents, documents, run, busy }: { accountId: string; amountCents: number; documents: AccountDocument[]; run: Run; busy: boolean }) {
  const [data, setData] = useState<SeriesData | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("BOLETA");
  const [doc, setDoc] = useState("");
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    api<SeriesData>("operations/document-series").then(r => { if (active) setData(r); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);

  const live = documents.filter(d => d.status !== "REJECTED" && !d.annulled);
  const hasFiscal = live.some(d => d.type === "BOLETA" || d.type === "FACTURA");
  const hasTicket = live.some(d => d.type === "TICKET");
  // Sin facturación electrónica configurada solo se ofrece el ticket interno: antes venía marcada «Boleta» y la caja
  // tenía que cambiarla a mano en cada cobro para poder emitir.
  const fiscalReady = Boolean(data?.integrations.fiscal);
  const kinds = (["BOLETA", "FACTURA", "TICKET"] as Kind[]).filter(k => k === "TICKET" ? !hasTicket : !hasFiscal && fiscalReady);
  const current = kinds.includes(kind) ? kind : kinds[0];
  const options = data?.series.filter(s => s.type === current) ?? [];
  const problem = current ? customerProblem(current, doc, name, amountCents) : null;
  // DNI en boleta y RUC en factura se consultan solos; el nombre se llena si estaba vacío o lo puso una consulta anterior.
  const autoName = useRef("");
  const lookup = useDocumentLookup(current === "FACTURA" ? "RUC" : current === "BOLETA" ? "DNI" : null, doc, Boolean(data?.integrations.lookup), result => {
    if (name.trim() && name !== autoName.current) return;
    autoName.current = result.name;
    setName(result.name);
  });

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTried(true);
    if (!current || problem) return;
    const seriesId = String(new FormData(e.currentTarget).get("seriesId") || options[0]?.id || "");
    if (!seriesId) return;
    const label = documentTypeLabel(current);
    void run(async () => {
      await mutation(`operations/accounts/${accountId}/document`, { type: current, seriesId, customerDocument: doc.trim(), customerName: name.trim() }, "POST", { "Idempotency-Key": key.current });
      key.current = crypto.randomUUID();
      setDoc(""); setName(""); setTried(false);
    }, current === "TICKET" ? `${label} registrado.` : `${label} registrada; se envía a SUNAT en segundos.`);
  }

  return (
    <section className="cash-documents" aria-labelledby={`comprobante-${accountId}`}>
      <h3 id={`comprobante-${accountId}`}>Comprobante</h3>
      {!!documents.length && (
        <ul className="cash-document-list">
          {documents.map(d => (
            <li key={d.id}>
              <span><strong>{documentTypeLabel(d.type)} {d.series}-{d.number}</strong>{d.environment === "beta" && d.type !== "TICKET" && <small>Prueba (beta), sin valor tributario</small>}</span>
              <span>{documentStatusLabel(d.status, d.annulled)}</span>
              {d.type !== "TICKET" && <Link className="text-link" href={`/panel/documento/${d.id}`}>Ver e imprimir</Link>}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="error-banner">{error}</p>}
      {!data && !error && <p className="small-note">Cargando series…</p>}
      {data && !fiscalReady && !hasFiscal && <p className="small-note">Boleta y factura se habilitan cuando se configure la facturación electrónica.</p>}

      {data && current && (
        <form onSubmit={submit} onChange={() => { key.current = crypto.randomUUID(); }} noValidate>
          <fieldset className="choice-group">
            <legend>Tipo de comprobante</legend>
            {kinds.map(k => (
              <label key={k} className="choice">
                <input type="radio" name="kind" value={k} checked={current === k} onChange={() => { setKind(k); setTried(false); }} />
                {documentTypeLabel(k)}
              </label>
            ))}
          </fieldset>

          {!options.length ? (
            <p className="info-banner">No hay una serie de {documentTypeLabel(current).toLocaleLowerCase("es")}. Créala en Gestión del restaurante → Configuración y personal.</p>
          ) : (
            <>
              {options.length > 1 && <label>Serie<Select name="seriesId" options={options.map(s => ({ value: s.id, label: s.series }))} /></label>}
              {current !== "TICKET" && (
                <div className="form-grid">
                  <label>
                    {current === "FACTURA" ? "RUC del cliente" : `DNI del cliente${amountCents >= BOLETA_ID_THRESHOLD_CENTS ? "" : " (opcional)"}`}
                    <input value={doc} onChange={e => setDoc(e.target.value.replace(/\s/g, ""))} inputMode={current === "FACTURA" ? "numeric" : "text"} maxLength={current === "FACTURA" ? 11 : 12}
                      autoComplete="off" aria-invalid={tried && Boolean(problem)} aria-describedby={`receptor-${accountId}`} />
                  </label>
                  <label>
                    {current === "FACTURA" ? "Razón social" : `Nombre del cliente${amountCents >= BOLETA_ID_THRESHOLD_CENTS ? "" : " (opcional)"}`}
                    <input value={name} onChange={e => setName(e.target.value)} maxLength={160} autoComplete="off" />
                  </label>
                </div>
              )}
              {current !== "TICKET" && <LookupNote state={lookup} />}
              {tried && problem
                ? <p id={`receptor-${accountId}`} role="alert" className="field-error">{problem}</p>
                : <p id={`receptor-${accountId}`} className="small-note">{current === "TICKET" ? "Documento interno: no reemplaza a la boleta ni a la factura." : `Importe del comprobante: ${money(decimal(amountCents))} (sin propina).`}</p>}
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Emitir {documentTypeLabel(current).toLocaleLowerCase("es")}</Button>
              </div>
            </>
          )}
        </form>
      )}
    </section>
  );
}

/** Resultado de la consulta de DNI o RUC, anunciado a lectores de pantalla sin interrumpir. */
function LookupNote({ state }: { state: LookupState }) {
  const { status, result, message } = state;
  let note = "", warning = "";
  if (status === "loading") note = "Consultando el documento…";
  else if (status === "error") note = message ?? "";
  else if (result?.kind === "DNI") note = "Nombre según RENIEC.";
  else if (result?.kind === "RUC") {
    note = `Según SUNAT: ${[result.status, result.condition, result.address].filter(Boolean).join(" · ")}.`;
    // SUNAT observa las facturas a contribuyentes dados de baja o no habidos: se avisa antes de emitir.
    if (result.status !== "ACTIVO" || result.condition !== "HABIDO") warning = `Este RUC figura como ${[result.status, result.condition].filter(Boolean).join(" y ").toLocaleLowerCase("es")}: confirma los datos con el cliente antes de emitir la factura.`;
  }
  return (
    <div role="status" aria-live="polite">
      {note && <p className="small-note">{note}</p>}
      {warning && <p className="field-error">{warning}</p>}
    </div>
  );
}
