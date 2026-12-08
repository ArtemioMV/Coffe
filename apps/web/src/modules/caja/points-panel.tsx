"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { money, decimal } from "@restaurant/contracts";
import { api, mutation, type Order, type Run } from "@/lib/client";
export function PointsPanel({ orders, run }: { orders: Order[]; run: Run }) {
  const [balance, setBalance] = useState<{ points: number; redemptionPoints: number; redemptionCents: number } | null>(null);
  const keys = useRef(new Map<string, string>()), [busyId, setBusyId] = useState<string | null>(null), [error, setError] = useState("");
  useEffect(() => { let active = true; void api<NonNullable<typeof balance>>("operations/loyalty").then(data => { if (active) { setBalance(data); setError(""); } }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, [orders]);
  const accounts = orders.map(o => ({ ...o, attentionId: o.attentionId || o.accountId })).filter((o, i, all) => o.attentionId && o.accountStatus === "OPEN" && all.findIndex(p => p.attentionId === o.attentionId) === i);
  if (!balance) return error ? <p role="status">{error}</p> : null;
  return <div className="customer-points-box"><p>Tu saldo: <strong>{balance.points} puntos</strong>. Cada {balance.redemptionPoints} puntos permite descontar {money(decimal(balance.redemptionCents))}.</p>
    {accounts.map(o => <Button key={o.attentionId} variant="outline" disabled={busyId !== null || balance.points < balance.redemptionPoints} onClick={() => {
      const id = o.attentionId!;
      const k = keys.current.get(id) ?? crypto.randomUUID();
      keys.current.set(id, k);
      setBusyId(id);
      void run(async () => {
        try {
          await mutation(`operations/accounts/${id}/redeem`, { blocks: 1, version: o.accountVersion }, "POST", { "Idempotency-Key": k });
          keys.current.delete(id);
        } finally { setBusyId(null); }
      }, `Canje aplicado en la mesa ${o.tableName}.`);
    }}>Canjear en mesa {o.tableName}</Button>)}
  </div>;
}
