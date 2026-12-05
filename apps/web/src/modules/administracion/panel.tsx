"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Bell, BellOff, Inbox, LogOut, LayoutDashboard, UtensilsCrossed, Armchair, CookingPot, Package, MessageSquare, Users, RefreshCw, Wallet, AlertTriangle, Share2, UserRound, Maximize2, Minimize2, X } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, sessionExpired, SESSION_EVENT, User, Order, Table, Notice } from "@/lib/client";
import { brandAssets } from "@/lib/brand";
import { PanelNotices } from "@/modules/notificaciones/panel-notices";
import { TablesView } from "@/modules/mesas/tables-view";
import { AdminSocial } from "@/modules/social/admin-social";
import { OperationsPanel } from "@/modules/operacion/panel";
import { AdvancedReports } from "@/modules/reportes/panel";
import { PointsPanel } from "@/modules/caja/points-panel";
import { CashDesk } from "@/modules/caja/cash-desk";
import { roleNames } from "@/lib/roles";
import { Access } from "@/modules/identidad/access";
import { OrdersView } from "@/modules/pedidos/orders-view";
import { CatalogView } from "@/modules/catalogo/catalog-admin";
import { InventoryView } from "@/modules/inventario/inventory-view";
import { FeedbackView } from "@/modules/reclamaciones/feedback-view";
import { UsersView } from "@/modules/identidad/users-view";
import { ReportsView } from "@/modules/reportes/overview";
import { ProfileView } from "@/modules/identidad/profile-view";
import { SkeletonCards } from "@/components/skeleton";

const tabLabels: Record<string, string> = {
  cash: "Caja",
  orders: "Pedidos",
  tables: "Mesas y QR",
  catalog: "Carta",
  inventory: "Inventario",
  feedback: "Te escuchamos",
  social: "Redes sociales",
  users: "Usuarios",
  reports: "Reportes",
  operations: "Gestión del restaurante",
  profile: "Mi perfil"
};

const icons = {
  cash: Wallet,
  orders: CookingPot,
  tables: Armchair,
  catalog: UtensilsCrossed,
  inventory: Package,
  feedback: MessageSquare,
  social: Share2,
  users: Users,
  reports: LayoutDashboard,
  operations: Package,
  profile: UserRound
};

type PanelProps = { initialUser?: User | null; initialTab?: string; initialTableId?: string };

function remember(params: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(history.state, "", url);
}

export function Panel({ initialUser, initialTab, initialTableId }: PanelProps = {}) {
  const [user, setUser] = useState<User | null>(initialUser ?? null);
  const [booted, setBooted] = useState(initialUser !== undefined);
  // Sin vista en la URL se abre la primera pestaña del rol (caja para el cajero).
  const [tab, setTabState] = useState(initialTab && initialTab in tabLabels ? initialTab : "");
  const setTab = (next: string) => {
    setTabState(next);
    remember({ vista: next, mesa: null });
  };
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [showNotices, setShowNotices] = useState(false);
  const [connection, setConnection] = useState("Conectando…");
  const [dataStatus, setDataStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [lastSync, setLastSync] = useState("");
  const [liveToast, setLiveToast] = useState<Notice | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sound, setSound] = useState(false);
  const soundRef = useRef(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowNotices(false);
        setLiveToast(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const search = document.querySelector<HTMLInputElement>(".workspace-main input[type='search'], .workspace-main .search-field input");
        if (search) {
          e.preventDefault();
          search.focus();
          search.select();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // El navegador puede rechazar pantalla completa fuera de un gesto válido.
    }
  }
  soundRef.current = sound;
  const audio = useRef<AudioContext | null>(null);
  const known = useRef(new Set<string>());
  const latestLoad = useRef(0);

  // Si la sesión vence o se cierra en otra pestaña, se vuelve al ingreso en lugar de mostrar un panel vacío.
  const fail = useCallback((e: unknown) => {
    if (sessionExpired(e)) {
      setUser(null);
      setError("Tu sesión terminó. Vuelve a ingresar.");
      window.dispatchEvent(new Event(SESSION_EVENT));
      return true;
    }
    setError((e as Error).message);
    return false;
  }, []);

  const load = useCallback(async () => {
    if (!user) return;
    const request = ++latestLoad.current;
    const withTables = ["ADMIN", "SUPERVISOR", "WAITER", "CASHIER"].includes(user.role);
    try {
      const [orderData, noticeData, tableData] = await Promise.all([
        api<{ orders: Order[] }>("orders"),
        api<{ notifications: Notice[] }>("notifications"),
        withTables ? api<{ tables: Table[] }>("tables") : Promise.resolve(null)
      ]);
      if (request !== latestLoad.current) return;
      setOrders(orderData.orders);
      setNotices(noticeData.notifications);
      if (tableData) setTables(tableData.tables);
      if (user.role === "CUSTOMER") {
        api<{ user: User | null }>("auth/me").then(r => {
          if (r.user && (r.user.points !== user.points || r.user.name !== user.name)) setUser(r.user);
        }).catch(() => {});
      }
      setDataStatus("ready");
      setLastSync(new Date().toLocaleTimeString("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch (e) {
      if (request !== latestLoad.current) return;
      if (sessionExpired(e)) fail(e);
      else setDataStatus("unavailable");
    }
  }, [user, fail]);

  useEffect(() => {
    if (initialUser !== undefined) return;
    api<{ user: User | null }>("auth/me")
      .then(r => setUser(r.user))
      .catch(e => setError(e.message))
      .finally(() => setBooted(true));
  }, [initialUser]);

  useEffect(() => {
    void load();
    return () => { latestLoad.current += 1; };
  }, [load]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let stream: EventSource | undefined;
    void api<{ notifications: Notice[] }>("notifications")
      .then(r => {
        if (!active) return;
        r.notifications.forEach(n => known.current.add(n.id));
        setNotices(r.notifications);
        const after = Math.max(0, ...r.notifications.map(n => n.sequence));
        stream = new EventSource(`/api/v1/events?after=${after}`);
        stream.onopen = () => setConnection("En línea");
        stream.onerror = () => setConnection("Reconectando · consulta de respaldo activa");
        stream.onmessage = message => {
          const notice = JSON.parse(message.data) as Notice;
          if (!known.current.has(notice.id)) {
            known.current.add(notice.id);
            setLiveToast(notice);
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(() => setLiveToast(null), 4500);
            if (soundRef.current && audio.current) {
              const play = () => {
                const key = `notice-sound:${notice.id}`;
                if (localStorage.getItem(key)) return;
                localStorage.setItem(key, "played");
                const context = audio.current!;
                const oscillator = context.createOscillator();
                const gain = context.createGain();
                oscillator.frequency.value = notice.title.includes("listo") ? 880 : 620;
                gain.gain.value = 0.08;
                oscillator.connect(gain);
                gain.connect(context.destination);
                oscillator.start();
                oscillator.stop(context.currentTime + 0.22);
              };
              if (navigator.locks) void navigator.locks.request("restaurant-audio", play);
              else play();
            }
          }
          void load();
        };
      })
      .catch(e => {
        if (!active) return;
        if (sessionExpired(e)) fail(e);
        else setConnection("Consulta periódica");
      });
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => {
      active = false;
      stream?.close();
      clearInterval(timer);
    };
  }, [user, load, fail]);

  function enter(next: User) {
    setUser(next);
    setDataStatus("loading");
    setError("");
    window.dispatchEvent(new Event(SESSION_EVENT));
  }

  const run = async (task?: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task?.();
      setRefresh(v => v + 1);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  if (!booted)
    return (
      <div className="page-shell">
        <p className="empty-state">Preparando tu espacio campestre…</p>
      </div>
    );

  if (!user) return <Access onUser={enter} initialError={error} />;

  const tabs =
    user.role === "ADMIN"
      ? ["orders", "cash", "tables", "catalog", "inventory", "operations", "feedback", "social", "users", "reports", "profile"]
      : user.role === "SUPERVISOR" ? ["orders", "cash", "tables", "inventory", "reports", "operations", "profile"]
      : user.role === "WAITER"
      ? ["orders", "tables", "profile"]
      : user.role === "KITCHEN"
      ? ["orders", "inventory", "profile"]
      : user.role === "CASHIER"
      ? ["cash", "orders", "tables", "reports", "profile"]
      : ["orders", "profile"];

  // Una vista de la URL que no corresponde al rol cae en la primera disponible.
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  // Un aviso ya resuelto (p. ej. «por confirmar» después de confirmar) no cuenta como pendiente.
  const unread = notices.filter(n => !n.readAt && !n.acknowledgedAt).length;

  async function activateSound() {
    audio.current ??= new AudioContext();
    await audio.current.resume();
    setSound(v => !v);
  }

  return (
    <div className="workspace">
      <aside className="workspace-nav">
        <div className="workspace-brand">
          <Image src={brandAssets.symbol.src} width={48} height={48} alt="" />
          <div>
            <span className="eyebrow">TU ESPACIO</span>
            <h2>{roleNames[user.role]}</h2>
          </div>
        </div>
        <p className="workspace-user-name">{user.name}</p>

        <nav aria-label="Panel">
          {tabs.map(t => {
            const Icon = icons[t as keyof typeof icons];
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={activeTab === t ? "active" : ""}
              >
                <Icon size={19} aria-hidden />
                {user.role === "CUSTOMER" && t === "orders" ? "Mis pedidos" : tabLabels[t]}
              </button>
            );
          })}
        </nav>

        {user.role === "CUSTOMER" && (
          <PointsPanel orders={orders} run={run} />
        )}

        <Button
          variant="ghost"
          className="workspace-logout"
          onClick={() =>
            void run(async () => {
              await mutation("auth/logout", {});
              setUser(null);
              window.dispatchEvent(new Event(SESSION_EVENT));
            })
          }
        >
          <LogOut size={16} /> Cerrar sesión
        </Button>
      </aside>

      <div className="workspace-main">
        <div className="workspace-top">
          <div>
            <span className="eyebrow">OPERACIÓN DEL RESTAURANTE</span>
            <h1>{user.role === "KITCHEN" && activeTab === "orders" ? "Resumen de cocina" : tabLabels[activeTab]}</h1>
            <span className="connection" aria-live="polite">
              <span
                className={`status-dot ${
                  dataStatus === "unavailable"
                    ? "offline"
                    : connection === "En línea"
                    ? ""
                    : "reconnecting"
                }`}
              />
              {dataStatus === "unavailable" ? "Datos sin actualizar" : `${connection}${lastSync ? ` · ${lastSync}` : ""}`}
            </span>
          </div>

          <div className="toolbar">
            <Button variant="outline" aria-label="Actualizar" onClick={() => void run()} disabled={busy}>
              <RefreshCw aria-hidden className={busy ? "animate-spin" : ""} />
              <span className="desktop-label">Actualizar</span>
            </Button>
            <Button
              variant="outline"
              className="icon-button"
              onClick={() => void activateSound()}
              aria-pressed={sound}
              aria-label={sound ? "Silenciar avisos" : "Activar sonido de avisos"}
              title={sound ? "Sonido activo: pulsa para silenciar" : "Sonido apagado: pulsa para activar"}
            >
              {sound ? <Bell aria-hidden /> : <BellOff aria-hidden />}
            </Button>
            {canFullscreen && (
              <Button
                variant="outline"
                className="icon-button"
                onClick={() => void toggleFullscreen()}
                aria-pressed={isFullscreen}
                aria-label={isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
                title={isFullscreen ? "Salir de pantalla completa" : "Ver en pantalla completa"}
              >
                {isFullscreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setShowNotices(visible => !visible)}
              aria-label={unread ? `Notificaciones, ${unread} sin leer` : "Notificaciones"}
              aria-expanded={showNotices}
              aria-controls={showNotices ? "notificaciones" : undefined}
            >
              <Inbox aria-hidden />
              {unread > 0 && (
                <span className="notice-count" aria-hidden>
                  {unread}
                </span>
              )}
            </Button>
          </div>
        </div>

        {(error || dataStatus === "unavailable") && (
          <p role="alert" className="error-banner workspace-alert">
            <AlertTriangle size={15} aria-hidden />
            {error || "No se pudo actualizar el panel. Pulsa Actualizar para reintentar."}
          </p>
        )}

        <PanelNotices
          open={showNotices}
          onClose={() => setShowNotices(false)}
          notices={notices}
          busy={busy}
          onRead={id => void run(() => mutation(`notifications/${id}`, {}, "PATCH"))}
        />

        <div key={activeTab} className="workspace-stage">
        {activeTab === "cash" && dataStatus === "loading" && <SkeletonCards count={3} label="Cargando caja…" />}
        {activeTab === "cash" && dataStatus === "ready" && <CashDesk orders={orders} user={user} run={run} busy={busy} refresh={refresh} />}
        {activeTab === "orders" && dataStatus === "loading" && <SkeletonCards count={4} label="Cargando pedidos…" />}
        {activeTab === "orders" && dataStatus === "ready" && <OrdersView orders={orders} tables={tables} user={user} run={run} busy={busy} />}
        {activeTab === "tables" && (
          <TablesView
            tables={tables}
            orders={orders}
            user={user}
            run={run}
            busy={busy}
            initialTableId={initialTableId}
            onSelect={id => remember({ mesa: id })}
          />
        )}
        {activeTab === "catalog" && <CatalogView run={run} refresh={refresh} busy={busy} />}
        {activeTab === "inventory" && <InventoryView run={run} refresh={refresh} busy={busy} user={user} />}
        {activeTab === "feedback" && <FeedbackView run={run} refresh={refresh} busy={busy} />}
        {activeTab === "social" && user.role === "ADMIN" && <AdminSocial run={run} busy={busy} onError={fail} />}
        {activeTab === "users" && <UsersView run={run} refresh={refresh} busy={busy} user={user} />}
        {activeTab === "reports" && <><ReportsView refresh={refresh} /><AdvancedReports refresh={refresh} /></>}
        {activeTab === "operations" && <OperationsPanel user={user} />}
        {activeTab === "profile" && (
          <ProfileView
            user={user}
            onUser={next => {
              setUser(next);
              window.dispatchEvent(new Event(SESSION_EVENT));
            }}
          />
        )}
        </div>
        {liveToast && (
          <div className="sync-toast" role="status" aria-live="polite">
            <div className="sync-toast-body">
              <strong>{liveToast.title}</strong>
              {liveToast.body && <p>{liveToast.body}</p>}
            </div>
            <button type="button" className="sync-toast-close" aria-label="Cerrar aviso" onClick={() => setLiveToast(null)}>
              <X size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
