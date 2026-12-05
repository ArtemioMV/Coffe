import { useEffect, useState, type ReactNode } from "react";
import { Armchair, CheckCircle2, ClipboardList, CookingPot, Search, Utensils } from "lucide-react";
import type { Order } from "@/lib/client";
import { api } from "@/lib/client";

const stages = [
  { status: "PENDING", title: "Nuevos", icon: ClipboardList },
  { status: "PREPARING", title: "En preparación", icon: CookingPot },
  { status: "READY", title: "Listos", icon: CheckCircle2 },
  { status: "DELIVERED", title: "Entregados", icon: Utensils },
] as const;

type StationFilter = string;

export function KitchenBoard({ orders, renderOrder }: {
  orders: Order[];
  renderOrder: (order: Order) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [station, setStation] = useState<StationFilter>("ALL");
  const [stations, setStations] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => { void api<{ stations: typeof stations }>("operations/stations").then(r => setStations(r.stations)).catch(() => {}); }, []);
  const query = search.trim().replace(/^#/, "").toLocaleLowerCase("es");

  const byStation = station === "ALL"
    ? orders
    : orders.filter(o => o.items.some(item => item.station === station)).map(o => ({ ...o, items: o.items.filter(item => item.station === station) }));

  const visible = byStation.filter(o => `${o.accountNumber} ${o.number} mesa ${o.tableName}`.toLocaleLowerCase("es").includes(query));
  const active = orders.filter(o => o.status !== "DELIVERED");
  const delivered = orders.filter(o => o.status === "DELIVERED");
  const deliveredPlates = delivered.reduce((sum, o) => sum + o.items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).reduce((s, i) => s + i.quantity, 0), 0);
  const tables = new Set(active.map(o => o.attentionId).filter(Boolean)).size;
  const preparingCount = orders.filter(o => o.status === "PREPARING").length;
  const readyCount = orders.filter(o => o.status === "READY").length;

  // Consolidado de platos por preparar (PENDING + PREPARING) según la estación seleccionada
  const consolidatedMap = new Map<string, { name: string; quantity: number; station: string }>();
  for (const order of byStation) {
    for (const item of order.items) {
      if (!["PENDING", "PREPARING"].includes(item.status)) continue;
      if (station !== "ALL" && item.station !== station) continue;
      const key = `${item.station}:${item.name}`;
      const prev = consolidatedMap.get(key);
      consolidatedMap.set(key, {
        name: item.name,
        station: item.station,
        quantity: (prev?.quantity ?? 0) + item.quantity
      });
    }
  }
  const consolidated = [...consolidatedMap.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));

  const columns = stages.map(stage => {
    const entries = visible.filter(order => order.items.some(item => item.status === stage.status))
      .map(order => ({ ...order, items: order.items.filter(item => item.status === stage.status) }));
    // En «Nuevos» y «En preparación» se ordena por llegada (FIFO: el que lleva más tiempo esperando va arriba).
    const sorted = ["PENDING", "PREPARING"].includes(stage.status)
      ? [...entries].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      : [...entries].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { ...stage, orders: sorted };
  });

  return (
    <>
      <div className="kitchen-overview">
        <div title="Comandas pendientes o en fuego"><ClipboardList aria-hidden size={18} /><strong>{active.length}</strong> Activas</div>
        <div title="Comandas en fuego"><CookingPot aria-hidden size={18} /><strong>{preparingCount}</strong> En fuego</div>
        <div title="Comandas listas para recoger"><CheckCircle2 aria-hidden size={18} /><strong>{readyCount}</strong> Listas</div>
        <div title="Comandas y platos atendidos"><Utensils aria-hidden size={18} /><strong>{delivered.length}</strong> Atendidas <small className="small-muted">({deliveredPlates} platos)</small></div>
        <div title="Mesas con comandas activas"><Armchair aria-hidden size={18} /><strong>{tables}</strong> Mesas</div>

        <div className="kitchen-station-tabs" role="group" aria-label="Filtrar estación">
          <button type="button" className={station === "ALL" ? "active" : ""} onClick={() => setStation("ALL")}>Todas</button>
          {stations.map(s => <button key={s.code} type="button" className={station === s.code ? "active" : ""} onClick={() => setStation(s.code)}>{s.name}</button>)}
        </div>

        <label className="search-field kitchen-search">
          <Search size={17} aria-hidden />
          <span className="sr-only">Buscar pedido por número o mesa</span>
          <input type="search" placeholder="Buscar pedido o mesa" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
      </div>
      <div className="posada-weave kitchen-divider" aria-hidden />
      {consolidated.length > 0 && (
        <section className="kitchen-consolidated" aria-label="Consolidado por preparar">
          <span className="consolidated-label">Por preparar ahora:</span>
          <div className="consolidated-chips">
            {consolidated.map(entry => (
              <span key={`${entry.station}-${entry.name}`} className={`consolidated-chip ${entry.station === "BAR" ? "is-bar" : ""}`}>
                <strong>×{entry.quantity}</strong> {entry.name}
              </span>
            ))}
          </div>
        </section>
      )}
      <div className="kitchen-board" aria-label="Comandas por etapa">
        {columns.map(({ status, title, icon: Icon, orders: entries }) => (
          <section key={status} className="kitchen-lane" data-stage={status} aria-labelledby={`cocina-${status}`}>
            <header className="kitchen-lane-header">
              <Icon size={19} aria-hidden />
              <h2 id={`cocina-${status}`}>{title}</h2>
              <span className="kitchen-count" aria-label={`${entries.length} pedidos`}>{entries.length}</span>
            </header>
            {status === "DELIVERED" && <p className="kitchen-history-note">De mesas con atención abierta</p>}
            <div className="kitchen-lane-orders">
              {entries.length ? entries.map(renderOrder) : <p className="kitchen-empty">Sin pedidos en esta etapa</p>}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
