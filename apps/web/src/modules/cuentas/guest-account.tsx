"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@restaurant/ui";
import { money, statusLabels } from "@restaurant/contracts";
import { api, mutation, type Order } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { toast } from "@/components/toast";

type Account = { verified: boolean; status: string; tableName: string; total: string; paid: string; orders?: Order[] };

export function GuestAccount({ orderId, storageKey, tableToken }: { orderId?: string; storageKey?: string; tableToken?: string }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const keys = useRef<Record<string, string>>({});

  useEffect(() => {
    const access = sessionStorage.getItem(storageKey ?? `order-account:${orderId}`);
    if (!access) return;
    setToken(access);
    let active = true;
    const load = () =>
      api<Account>("public/account", { headers: { Authorization: `Bearer ${access}` } })
        .then(r => { if (active) setAccount(r); })
        .catch(e => { if (active) { setMessage(e.message); setAccount(null); } });
    void load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [orderId, storageKey]);

  async function action(bill: boolean) {
    const path = bill ? "public/account/request" : "public/call-waiter";
    keys.current[path] ||= crypto.randomUUID();
    setBusy(true);
    try {
      await mutation(path, {}, "POST", { Authorization: `Bearer ${token}`, "Idempotency-Key": keys.current[path] });
      delete keys.current[path];
      setMessage(bill ? "El personal recibió tu solicitud de cuenta." : "Tu mozo recibió el aviso.");
      toast(bill ? "Solicitud de cuenta enviada." : "Aviso al mozo enviado.");
      if (bill && account) setAccount({ ...account, status: "BILL_REQUESTED" });
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  }

  if (!token) return null;
  const orders = account?.orders ?? [];

  return (
    <section className="surface" aria-label="Cuenta de la mesa">
      <h2>Cuenta de la mesa {account?.tableName}</h2>
      {account?.verified && <p>Total confirmado: {money(account.total)} · Pagado: {money(account.paid)}</p>}
      {account && !account.verified && <p>Si el mozo tomó tu pedido, pídele el código de esta visita para ver la cuenta.</p>}
      {orders.length > 0 && (
        <ul className="order-rounds">
          {orders.map(order => (
            <li key={order.id}>
              <div className="order-round-head">
                <strong>Comanda {order.round}</strong>
                <span className={`badge status-${order.status.toLowerCase()}`}>{statusLabels[order.status] ?? order.status}</span>
              </div>
              <p className="small-note">
                {order.items.map(i => `${i.quantity} × ${i.name}`).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
      {account?.status === "PAID" && <p>Cuenta pagada. Tu mozo verificará y liberará la mesa.</p>}
      <div className="order-actions">
        {account && !account.verified && (
          <PanelButton label="Ingresar código" title="Código de visita" modal>
            {close => (
              <form onSubmit={async event => {
                event.preventDefault();
                const code = new FormData(event.currentTarget).get("code");
                setVerifyError("");
                setBusy(true);
                try {
                  setAccount(await mutation<Account>("public/account/verify", { code }, "POST", { Authorization: `Bearer ${token}` }));
                  setMessage("");
                  close();
                  toast("Código verificado. Ya puedes ver la cuenta.");
                } catch (error) { setVerifyError((error as Error).message); }
                finally { setBusy(false); }
              }}>
                <label>Código de visita<input name="code" required minLength={8} maxLength={8} pattern="[0-9A-Fa-f]{8}" autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
                {verifyError && <p role="alert" className="error-banner">{verifyError}</p>}
                <Button className="button-primary" disabled={busy}>Ver mi cuenta</Button>
              </form>
            )}
          </PanelButton>
        )}
        {tableToken && account?.status === "OPEN" && (
          <Button asChild className="button-primary">
            <Link href={`/carta?mesa=${encodeURIComponent(tableToken)}`}>Agregar más platos</Link>
          </Button>
        )}
        {account?.verified && account.status === "OPEN" && <Button disabled={busy} onClick={() => void action(true)}>Pedir la cuenta</Button>}
        {account && <Button variant="outline" disabled={busy} onClick={() => void action(false)}>Llamar al mozo</Button>}
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
