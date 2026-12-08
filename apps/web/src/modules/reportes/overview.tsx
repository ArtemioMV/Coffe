"use client";
import { useEffect, useState } from "react";
import { money, statusLabels } from "@restaurant/contracts";
import { api } from "@/lib/client";
import type { Ingredient } from "@/modules/inventario/types";
import { SkeletonLines } from "@/components/skeleton";
import { methodLabel } from "@/modules/caja/labels";

export function ReportsView({ refresh }: { refresh: number }) {
  const [data, setData] = useState<{
    collected: string;
    paymentCount: number;
    byMethod?: { method: string; count: number; total: string }[];
    orders: { status: string; _count: number; _sum: { total: string } }[];
    lowStock: Ingredient[];
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<NonNullable<typeof data>>("reports").then(r => { setData(r); setError(""); }).catch(e => setError(e.message));
  }, [refresh]);

  return (
    <>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {!data && !error && <SkeletonLines lines={3} label="Cargando reportes…" />}
      {data && (
        <>
          <div className="stat-grid">
            <article className="surface">
              <span>Total cobrado registrado</span>
              <strong>{money(data.collected)}</strong>
            </article>
            <article className="surface">
              <span>Pagos registrados</span>
              <strong>{data.paymentCount}</strong>
            </article>
            <article className="surface">
              <span>Insumos bajo mínimo</span>
              <strong>
                {data.lowStock.length}
              </strong>
            </article>
          </div>

          {data.byMethod && data.byMethod.length > 0 && (
            <section className="surface table-scroll">
              <table>
                <caption>Conciliación por método de pago</caption>
                <thead>
                  <tr>
                    <th>Método</th>
                    <th className="numeric">Operaciones</th>
                    <th className="numeric">Importe cobrado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byMethod.map(m => (
                    <tr key={m.method}>
                      <td><strong>{methodLabel(m.method)}</strong></td>
                      <td className="numeric">{m.count}</td>
                      <td className="numeric">{money(m.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="surface table-scroll">
            <table>
              <caption>Pedidos por estado · Histórico completo</caption>
              <thead>
                <tr>
                  <th>Estado</th>
                  <th className="numeric">Cantidad</th>
                  <th className="numeric">Total de pedidos</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map(o => (
                  <tr key={o.status}>
                    <td>
                      <span className={`badge status-${o.status.toLowerCase()}`}>
                        {statusLabels[o.status]}
                      </span>
                    </td>
                    <td className="numeric"><strong>{o._count}</strong></td>
                    <td className="numeric">{money(o._sum.total || 0)}</td>
                  </tr>
                ))}
                {!data.orders.length && <tr><td colSpan={3}>Todavía no hay pedidos registrados.</td></tr>}
              </tbody>
            </table>
            <p className="small-note">
              Total de pedidos y total cobrado son métricas diferentes. Los pagos se registran después de verificar el cobro.
            </p>
          </section>
        </>
      )}
    </>
  );
}
