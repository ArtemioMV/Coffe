"use client";
import { useEffect, useState } from "react";
import { cents } from "@restaurant/contracts";
import { api, dateTime, type Run } from "@/lib/client";
import { Select } from "@/components/select";
import { IssueDocument, type AccountDocument } from "./issue-document";

type ClosedAccount = { id: string; tableName: string; openedAt: string };
type Detail = { total: string; tip: string; documents: AccountDocument[] };

/**
 * Comprobante de una cuenta ya cerrada: se elige la cuenta y se usa el mismo formulario que en su detalle de caja
 * (validación del receptor y consulta de DNI/RUC incluidas). Antes era un segundo formulario, sin esas comprobaciones.
 */
export function ClosedAccountDocument({ accounts, run, busy }: { accounts: ClosedAccount[]; run: Run; busy: boolean }) {
  const [accountId, setAccountId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setDetail(null); setError("");
    if (!accountId) return;
    let active = true;
    api<Detail>(`accounts/${accountId}`)
      .then(next => { if (active) setDetail(next); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [accountId]);

  if (!accounts.length) return <p className="empty-state">Todas las cuentas pagadas ya tienen su comprobante.</p>;
  return (
    <>
      <label>Cuenta
        <Select value={accountId} onChange={e => setAccountId(e.target.value)} placeholder="Elige la cuenta"
          options={accounts.map(a => ({ value: a.id, label: `Mesa ${a.tableName} · ${dateTime(a.openedAt)}` }))} />
      </label>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {accountId && !detail && !error && <p className="small-note">Cargando la cuenta…</p>}
      {detail && <IssueDocument key={accountId} accountId={accountId} amountCents={cents(detail.total) - cents(detail.tip)} documents={detail.documents} run={run} busy={busy} />}
    </>
  );
}
