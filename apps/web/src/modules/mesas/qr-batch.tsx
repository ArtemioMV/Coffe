"use client";
import Link from "next/link";
import { Button } from "@restaurant/ui";
export function QrBatch({ tables }: { tables: { id: string; name: string; zone: string }[] }) {
  return <div className="page-shell"><div className="batch-controls"><h1>QR de mesas</h1><div className="order-actions"><Button onClick={() => window.print()}>Imprimir o guardar PDF</Button><Button asChild variant="outline"><Link href="/panel?vista=tables">Volver</Link></Button></div><p>Solo se incluyen las mesas activas.</p></div><div className="qr-batch">{tables.map(t => <article key={t.id}><div className="posada-weave" aria-hidden /><h2>Mesa {t.name}</h2><p>{t.zone}</p><img src={`/api/v1/tables/${t.id}/qr`} alt={`QR de mesa ${t.name}`} width={180} height={180} /><p>Escanea para ver la carta</p></article>)}</div></div>;
}
