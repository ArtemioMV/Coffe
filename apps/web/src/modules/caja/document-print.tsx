"use client";
import { useRouter } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import type { DocumentPrintData } from "./documents";

const dateTime = (iso: string) => new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

/** Representación impresa de boleta, factura o nota de crédito electrónica (80 mm). */
export function DocumentPrint({ data, error }: { data?: DocumentPrintData; error?: string }) {
  const router = useRouter();
  const pending = data && data.status !== "ISSUED";
  return (
    <div className="page-shell">
      <div className="surface print-controls">
        <h1>Representación impresa</h1>
        <div className="print-actions">
          <Button variant="outline" onClick={() => router.push("/panel?vista=cash")}>
            <ArrowLeft size={16} aria-hidden /> Volver
          </Button>
          <Button onClick={() => window.print()} disabled={!data} className="button-primary">
            <Printer size={16} aria-hidden /> Imprimir
          </Button>
        </div>
        {pending && <p className="small-note">Este comprobante aún no está aceptado por SUNAT. Entrégalo cuando figure como aceptado.</p>}
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}

      {data && (
        <article className="thermal-ticket">
          {data.environment === "beta" && <p className="ticket-test-mark">PRUEBA — SIN VALOR TRIBUTARIO</p>}
          <h2>{data.business.name}</h2>
          <p>RUC {data.business.ruc}</p>
          <p>{data.business.address}</p>
          <h3 className="ticket-kind">{data.title}<br />{data.code}</h3>
          <p>Emisión: {dateTime(data.issuedAt)}</p>
          {data.customer.document ? <p>{data.customer.label} {data.customer.document} · {data.customer.name}</p> : <p>{data.customer.name}</p>}
          {data.reference && <p>Afecta a: {data.reference.label}. Motivo: {data.reference.reason}</p>}

          <div className="ticket-lines">
            {data.items.map(i => (
              <div className="receipt-line" key={i.id}>
                <div>{i.quantity} × {i.name}</div>
                <span>{money(i.amount)}</span>
              </div>
            ))}
          </div>

          <div className="receipt-line"><span>Op. gravada</span><span>{money(data.amounts.taxable)}</span></div>
          <div className="receipt-line"><span>IGV {data.amounts.taxPercent}%</span><span>{money(data.amounts.tax)}</span></div>
          {data.amounts.service && <div className="receipt-line"><span>Recargo al consumo</span><span>{money(data.amounts.service)}</span></div>}
          <div className="cart-total ticket-total"><strong>TOTAL</strong><strong>{money(data.amounts.total)}</strong></div>

          {data.qrSvg && <div className="ticket-qr" aria-label="Código QR de SUNAT" role="img" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />}
          {data.hash && <p className="ticket-hash">Resumen: {data.hash}</p>}
          <p className="ticket-disclaimer">Representación impresa de la {data.title.toLowerCase()}. Consulte su validez en www.sunat.gob.pe</p>
        </article>
      )}
    </div>
  );
}
