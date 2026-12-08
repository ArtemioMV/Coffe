"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@restaurant/ui";
import { cents, decimal, money } from "@restaurant/contracts";
import { dateTime, Order } from "@/lib/client";
import { api, mutation } from "@/lib/client";
import { brandAssets } from "@/lib/brand";
import { Select } from "@/components/select";

type NetworkPrinters = { printers: { id: string; name: string; stations: string[]; documents: string[] }[]; agent: { online: boolean; configured: boolean } };

export type TicketData = {
  order: Order;
  /** Pedido completo de la mesa (todas sus comandas confirmadas). Nulo para cocina. */
  account: { number: number; orders: Order[]; total: string; paid: string } | null;
  business: { name: string; ruc: string; address: string };
  payments: { amount: string; method: string }[];
};

const typeNames: Record<string, string> = {
  precuenta: "precuenta",
  comanda: "comanda",
  ticket: "ticket de pago"
};

/** Vista de impresión. Cálculos exactos en céntimos enteros; cocina solo ve su comanda. */
export function Ticket({ data = null, error = "", type: initialType }: { data?: TicketData | null; error?: string; type: string }) {
  const router = useRouter();
  const kitchenOnly = Boolean(data && data.account === null);
  const [selectedType, setSelectedType] = useState(initialType);
  const type = kitchenOnly ? "comanda" : selectedType;
  const [network, setNetwork] = useState<NetworkPrinters | null>(null), [printerId, setPrinterId] = useState("");
  const [printMessage, setPrintMessage] = useState(""), [sending, setSending] = useState(false);
  const printKeys = useRef<Record<string, string>>({});
  useEffect(() => { if (data) void api<NetworkPrinters>("operations/printers/available").then(setNetwork).catch(() => {}); }, [data]);
  const back = () => (history.length > 1 ? router.back() : router.push("/panel"));

  const whole = type !== "comanda" && data?.account && data.account.orders.length ? data.account : null;
  const items = data ? (whole ? whole.orders.flatMap(o => o.items) : data.order.items).filter(i => !["CANCELLED", "REJECTED"].includes(i.status)) : [];
  const notes = data ? (whole ? whole.orders.map(o => o.notes).filter(Boolean).join(" · ") : data.order.notes) : "";
  const totalCents = data ? cents(whole ? whole.total : data.order.total) : 0;
  const paidCents = data ? cents(whole ? whole.paid : data.order.paid) : 0;
  const dueCents = Math.max(0, totalCents - paidCents);

  // Impresora que corresponde sin elegir: la comanda va a las de sus estaciones; precuenta y ticket a las marcadas.
  const stations = new Set(data?.order.items.map(i => i.station) ?? []);
  const routed = network?.printers.filter(p => type === "comanda" ? p.stations.some(s => stations.has(s)) : p.documents.includes(type)) ?? [];
  function sendToPrinter() {
    if (!data) return;
    const slot = `${type}:${printerId}`;
    printKeys.current[slot] ||= crypto.randomUUID();
    setSending(true);
    void mutation<{ printers: string[] }>(`operations/print/${data.order.id}`, { type, ...(printerId ? { printerId } : {}) }, "POST", { "Idempotency-Key": printKeys.current[slot] })
      .then(r => { delete printKeys.current[slot]; setPrintMessage(`Enviado a ${r.printers.join(" y ")}.${network?.agent.online ? "" : " El agente de impresión no está conectado: saldrá cuando se conecte."}`); })
      .catch(e => setPrintMessage(e.message))
      .finally(() => setSending(false));
  }

  const heading = data
    ? type === "comanda" && data.order.round > 1
      ? `Pedido #${data.order.accountNumber} · comanda ${data.order.round}`
      : `Pedido #${whole?.number ?? data.order.accountNumber}`
    : "";

  return (
    <div className="page-shell">
      <div className="surface print-controls">
        <div className="posada-weave qr-textil-top" aria-hidden="true" />
        <h1>Imprimir {typeNames[type] ?? type}</h1>
        {!kitchenOnly && (
          <label>
            Tipo de documento
            <select value={type} onChange={e => setSelectedType(e.target.value)}>
              <option value="precuenta">Precuenta para la mesa</option>
              <option value="comanda">Comanda interna de cocina</option>
              <option value="ticket">Ticket interno de pago</option>
            </select>
          </label>
        )}
        <div className="print-actions">
          <Button variant="outline" onClick={back}>
            <ArrowLeft size={16} aria-hidden /> Volver
          </Button>
          <Button onClick={() => window.print()} disabled={!data} className="button-primary">
            <Printer size={16} aria-hidden /> Imprimir documento
          </Button>
        </div>
        {/* Impresoras de red configuradas en Gestión → Impresoras; sin ninguna, solo queda el diálogo del navegador. */}
        {data && !!network?.printers.length && (
          <div className="print-network">
            <label>
              Impresora del local
              <Select value={printerId} onChange={e => { setPrinterId(e.target.value); setPrintMessage(""); }}
                options={[{ value: "", label: routed.length ? `La que corresponde (${routed.map(p => p.name).join(", ")})` : "La que corresponde (ninguna configurada)" }, ...network.printers.map(p => ({ value: p.id, label: p.name }))]} />
            </label>
            <Button variant="outline" disabled={sending || (!printerId && !routed.length)} onClick={sendToPrinter}>
              <Printer size={16} aria-hidden /> Enviar a la impresora
            </Button>
          </div>
        )}
        <p role="status" className="small-note">{printMessage}</p>
        <p className="small-note">
          «Imprimir documento» usa el diálogo del navegador (térmica de 58 u 80 mm o una impresora común).
        </p>
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}

      {data && (
        <article className="thermal-ticket">
          {type !== "comanda" && <Image src={brandAssets.wordmark.src} width={180} height={60} alt="" className="ticket-brand" loading="eager" unoptimized />}
          <h2>{data.business.name || "La Posada Cajamarquina"}</h2>
          {data.business.ruc && <p>RUC {data.business.ruc}</p>}
          {data.business.address && <p>{data.business.address}</p>}
          <h3 className="ticket-kind">{type.toUpperCase()}</h3>
          <p>
            {heading} · Mesa {data.order.tableName}<br />
            {dateTime(data.order.createdAt)}
            {data.order.guestName ? ` · ${data.order.guestName}` : ""}
          </p>

          <div className="ticket-lines">
            {items.map(i => (
              <div className="receipt-line" key={i.id}>
                <div>
                  {i.quantity} × {i.name}
                  {type === "comanda" && (
                    <small className="ticket-station">[{i.station === "BAR" ? "BARRA" : i.station === "KITCHEN" ? "COCINA" : i.station}]</small>
                  )}
                  {i.notes && <small className="ticket-item-note">*{i.notes}</small>}
                  {i.modifiers?.map(option => <small key={option.id} className="ticket-item-note">+ {option.name}</small>)}
                </div>
                {type !== "comanda" && <span>{money(decimal(cents(i.price) * i.quantity))}</span>}
              </div>
            ))}
          </div>

          {notes && <p className="ticket-order-note">Nota: {notes}</p>}

          {type !== "comanda" && (
            <>
              <div className="cart-total ticket-total">
                <strong>TOTAL</strong>
                <strong>{money(decimal(totalCents))}</strong>
              </div>
              {data.payments.map((p, i) => (
                <p key={i} className="ticket-payment-line">{p.method}: {money(p.amount)}</p>
              ))}
              <p className="ticket-due-line">
                Saldo: {money(decimal(dueCents))}
              </p>
            </>
          )}

          <p className="ticket-disclaimer">
            Documento de control interno.<br />
            No es boleta ni factura electrónica.
          </p>
          <p className="ticket-thanks">
            ¡Gracias por compartir nuestra mesa!
          </p>
        </article>
      )}
    </div>
  );
}
