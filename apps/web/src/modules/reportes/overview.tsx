"use client";
import { useEffect, useState } from "react";
import { money, statusLabels } from "@restaurant/contracts";
import { api } from "@/lib/client";
import type { Ingredient } from "@/modules/inventario/types";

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
    api<NonNullable<typeof data>>("reports").then(setData).catch(e => setError(e.message));
  }, [refresh]);

  return (
    <>
      {error && <p role="alert" className="error-banner">{error}</p>}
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
                    <th>Operaciones</th>
                    <th>Importe cobrado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byMethod.map(m => (
                    <tr key={m.method}>
                      <td><strong>{m.method}</strong></td>
                      <td>{m.count}</td>
                      <td>{money(m.total)}</td>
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
                  <th>Cantidad</th>
                  <th>Total de pedidos</th>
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
                    <td><strong>{o._count}</strong></td>
                    <td>{money(o._sum.total || 0)}</td>
                  </tr>
                ))}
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
