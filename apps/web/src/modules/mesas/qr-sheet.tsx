"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, Table } from "@/lib/client";
import { brandAssets, brandName } from "@/lib/brand";

export function QrSheet({ id }: { id: string }) {
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();
  const back = () => (history.length > 1 ? router.back() : router.push(`/panel?vista=tables&mesa=${id}`));

  useEffect(() => {
    api<{ tables: Table[] }>("tables")
      .then(r => {
        const found = r.tables.find(t => t.id === id);
        if (!found) throw new Error("Mesa no encontrada");
        setTable(found);
      })
      .catch(e => setError(e.message));
  }, [id]);

  return (
    <div className="page-shell">
      <div className="surface print-controls">
        <div className="posada-weave qr-textil-top" aria-hidden="true" />
        <h1>Hoja QR de mesa</h1>
        <p className="small-note">Lista para imprimir en formato A5 o A4 y colocar en el portamenú de la mesa.</p>
        <div className="print-actions">
          <Button variant="outline" onClick={back}>
            <ArrowLeft size={16} aria-hidden /> Volver
          </Button>
          <Button onClick={() => window.print()} disabled={!table || !table.active} className="button-primary">
            <Printer size={16} aria-hidden /> Imprimir QR para mesa
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}
      {table && !table.active && (
        <p role="alert" className="info-banner">Esta mesa está desactivada. Actívala en el panel antes de colocar su código QR en salón.</p>
      )}

      {table && (
        <article className="qr-print">
          <div className="posada-weave qr-textil-top" aria-hidden="true" />
          <div className="qr-print-logo">
            <Image src={brandAssets.horizontal.src} width={240} height={80} alt={brandName} sizes="240px" />
          </div>
          <span className="eyebrow">BIENVENIDO A NUESTRA CASA</span>
          <h1>Mesa {table.name}</h1>
          <p className="qr-print-zone">{table.zone}</p>

          <div className="qr-print-box">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG generado por la API */}
            <img
              src={`/api/v1/tables/${id}/qr`}
              width={250}
              height={250}
              alt={`QR de mesa ${table.name}`}
            />
          </div>

          <h2>Tu próximo buen momento empieza aquí.</h2>
          <p className="qr-print-copy">
            Apunta la cámara de tu teléfono al código para explorar nuestra carta y enviar tu pedido.
            Tu mozo lo confirmará antes de pasarlo a cocina.
          </p>

          <div className="qr-print-footer">
            {brandName} · ¡Aquishito es pue!
          </div>
          <div className="posada-weave qr-textil-bottom" aria-hidden="true" />
        </article>
      )}
    </div>
  );
}
