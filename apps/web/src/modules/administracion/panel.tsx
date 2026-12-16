"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Bell, BellOff, Inbox, LogOut, LayoutDashboard, UtensilsCrossed, Armchair, CookingPot, Package, MessageSquare, Users, RefreshCw, Wallet, AlertTriangle, Share2, UserRound, Maximize2, Minimize2, Menu, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, sessionExpired, SESSION_EVENT, User, Order, Table, Notice } from "@/lib/client";
import { playChime, playNoticeOnce, saveSoundPreference, soundPreference, unlockSound } from "@/lib/notice-sound";
import { useRun } from "@/lib/use-run";
import { brandAssets } from "@/lib/brand";
import { PanelNotices } from "@/modules/notificaciones/panel-notices";
import { TablesView } from "@/modules/mesas/tables-view";
import { AdminSocial } from "@/modules/social/admin-social";
import { AdminHome } from "@/modules/inicio/admin-home";
import { OperationsPanel } from "@/modules/operacion/panel";
import { AdvancedReports } from "@/modules/reportes/panel";
import { PointsPanel } from "@/modules/caja/points-panel";
import { CashDesk } from "@/modules/caja/cash-desk";
import { areaNames, roleNames } from "@/lib/roles";
import { ROLE_AREAS } from "@restaurant/contracts";
import { Access } from "@/modules/identidad/access";
import { OrdersView } from "@/modules/pedidos/orders-view";
import { CatalogView } from "@/modules/catalogo/catalog-admin";
import { InventoryView } from "@/modules/inventario/inventory-view";
import { FeedbackView } from "@/modules/reclamaciones/feedback-view";
import { UsersView } from "@/modules/identidad/users-view";
import { RolePermissions } from "@/modules/identidad/role-permissions";
import { ReportsView } from "@/modules/reportes/overview";
import { ProfileView } from "@/modules/identidad/profile-view";
import { SkeletonCards } from "@/components/skeleton";
import { dismissAllToasts, toast } from "@/components/toast";

const tabLabels: Record<string, string> = areaNames;
const noReload = () => {};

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
  operations: SlidersHorizontal,
  profile: UserRound
};

type PanelProps = { initialUser?: User | null; initialTab?: string; initialTableId?: string; initialAccount?: string };

function remember(params: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(history.state, "", url);
}

export function Panel({ initialUser, initialTab, initialTableId, initialAccount }: PanelProps = {}) {
  const [user, setUser] = useState<User | null>(initialUser ?? null);
  const [booted, setBooted] = useState(initialUser !== undefined);
  // Sin vista en la URL se abre la primera pestaña del rol (caja para el cajero).
  const [tab, setTabState] = useState(initialTab && initialTab in tabLabels ? initialTab : "");
  // Cuenta que Caja abre seleccionada (al venir de «Cobrar en caja» en Pedidos o Mesas).
  const [cashAccount, setCashAccount] = useState<string | null>(initialAccount ?? null);
  const setTab = (next: string) => {
    setTabState(next);
    setCashAccount(null);
    remember({ vista: next, mesa: null, cuenta: null });
  };
  const collect = (account: string) => {
    setCashAccount(account);
    setTabState("cash");
    remember({ vista: "cash", mesa: null, cuenta: account });
  };
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [showNotices, setShowNotices] = useState(false);
  const [connection, setConnection] = useState("Conectando…");
  const [dataStatus, setDataStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [dataRevision, setDataRevision] = useState(0);
  const [lastSync, setLastSync] = useState("");
  const [sound, setSound] = useState(false);
  const soundRef = useRef(false);
  // Celular y tableta: el menú del panel se pliega tras el botón hamburguesa (antes era una tira de pestañas con scroll lateral).
  const [navOpen, setNavOpen] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onChange = () => setIsFullscreen(document.fullscreenElement === workspace.current && workspace.current !== null);
    document.addEventListener("fullscreenchange", onChange);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowNotices(false);
        setNavOpen(false);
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
    const panel = workspace.current;
    if (!panel) return;
    try {
      if (document.fullscreenElement === panel) await document.exitFullscreen();
      else await panel.requestFullscreen();
    } catch {
      setError("El navegador no pudo cambiar el modo de pantalla completa.");
    }
  }
  useEffect(() => { soundRef.current = sound; }, [sound]);
  // La campana recuerda si estaba activa. El navegador exige un clic o una tecla antes de sonar:
  // el audio se reanuda con la primera interacción en la página.
  useEffect(() => {
    if (!soundPreference()) return;
    setSound(true);
    const unlock = () => void unlockSound();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, []);
  const known = useRef(new Set<string>());
  const latestLoad = useRef(0);

  // Si la sesión vence o se cierra en otra pestaña, se vuelve al ingreso en lugar de mostrar un panel vacío.
  const fail = useCallback((e: unknown) => {
    if (sessionExpired(e)) {
      dismissAllToasts();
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
      setDataRevision(request);
      setLastSync(new Date().toLocaleTimeString("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch (e) {
      if (request !== latestLoad.current) return;
      if (sessionExpired(e)) fail(e);
      else setDataStatus("unavailable");
    }
  }, [user, fail]);

  // Acciones del panel: al terminar bien recargan los datos y avisan; los hijos reciben `run` (ver lib/use-run.ts).
  const afterAction = useCallback(async () => { setError(""); setRefresh(v => v + 1); await load(); }, [load]);
  const { run, busy } = useRun(afterAction, fail);
  const { run: runLogout, busy: leaving } = useRun(noReload, fail);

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
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => void api<{ notifications: Notice[] }>("notifications")
      .then(r => {
        if (!active) return;
        r.notifications.forEach(n => known.current.add(n.id));
        setNotices(r.notifications);
        const after = Math.max(0, ...r.notifications.map(n => n.sequence));
        stream = new EventSource(`/api/v1/events?after=${after}`);
        stream.onopen = () => {
          setConnection("En línea");
          void load();
        };
        stream.onerror = () => setConnection("Reconectando · consulta de respaldo activa");
        stream.onmessage = message => {
          const notice = JSON.parse(message.data) as Notice | { type: "refresh" };
          // Cambio del negocio que no requiere acción de esta persona: solo se actualiza la pantalla.
          if ("type" in notice) { void load(); return; }
          if (!known.current.has(notice.id)) {
            known.current.add(notice.id);
            // Mismo canal que los avisos de resultado: antes eran dos cajas en la misma esquina y se tapaban.
            toast(notice.title, "notice", notice.body || undefined);
            if (soundRef.current) playNoticeOnce(notice.id, notice.title);
          }
          void load();
        };
      })
      .catch(e => {
        if (!active) return;
        if (sessionExpired(e)) fail(e);
        else {
          setConnection("Reconectando · consulta de respaldo activa");
          retry = setTimeout(connect, 3000);
        }
      });
    connect();
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => {
      active = false;
      stream?.close();
      clearTimeout(retry);
      clearInterval(timer);
    };
  }, [user, load, fail]);

  function enter(next: User) {
    setUser(next);
    setDataStatus("loading");
    setLastSync("");
    setError("");
    window.dispatchEvent(new Event(SESSION_EVENT));
  }

  if (!booted)
    return (
      <div className="page-shell">
        <p className="empty-state">Preparando tu espacio campestre…</p>
      </div>
    );

  if (!user) return <Access onUser={enter} initialError={error} />;

  // Secciones del rol con los permisos que fijó administración (el servidor las manda con el usuario y también las exige).
  const tabs: readonly string[] = user.areas ?? ROLE_AREAS[user.role];

  // Una vista de la URL que no corresponde al rol cae en la primera disponible.
  const activeTab = tabs.includes(tab) ? tab : tabs[0];
  const onCollect = tabs.includes("cash") ? collect : undefined;

  // Un aviso ya resuelto (p. ej. «por confirmar» después de confirmar) no cuenta como pendiente.
  const unread = notices.filter(n => !n.readAt && !n.acknowledgedAt).length;

  /** Al activar suena una muestra: así se comprueba el volumen del equipo antes de que llegue un aviso real. */
  async function toggleSound() {
    const next = !sound;
    if (next && await unlockSound()) playChime("new");
    saveSoundPreference(next);
    setSound(next);
  }

  return (
    <div className="workspace" ref={workspace}>
      <aside className="workspace-nav">
        <div className="workspace-brand">
          <Image src={brandAssets.symbol.src} width={48} height={48} alt="" />
          <div>
            <span className="eyebrow">TU ESPACIO</span>
            <h2>{roleNames[user.role]}</h2>
          </div>
        </div>
        <p className="workspace-user-name">{user.name}</p>

        <button type="button" className="button button-outline workspace-menu-toggle" aria-expanded={navOpen} aria-controls="panel-nav" onClick={() => setNavOpen(v => !v)}>
          {navOpen ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />}
          <span className="sr-only">{navOpen ? "Cerrar menú del panel" : "Abrir menú del panel"}: </span>
          {user.role === "CUSTOMER" && activeTab === "orders" ? "Mis pedidos" : tabLabels[activeTab]}
        </button>

        <nav id="panel-nav" aria-label="Panel" className={navOpen ? "is-open" : undefined}>
          {tabs.map(t => {
            const Icon = icons[t as keyof typeof icons];
            return (
              <button
                key={t}
                onClick={() => { setTab(t); setNavOpen(false); }}
                className={activeTab === t ? "active" : ""}
                aria-current={activeTab === t ? "page" : undefined}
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
          disabled={busy || leaving}
          onClick={() =>
            void runLogout(async () => {
              await mutation("auth/logout", {});
              latestLoad.current += 1;
              dismissAllToasts();
              setUser(null);
              window.dispatchEvent(new Event(SESSION_EVENT));
            }, "Sesión cerrada.")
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
              onClick={() => void toggleSound()}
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
          onRead={id => void run(() => mutation(`notifications/${id}`, {}, "PATCH"), false)}
        />

        <div key={activeTab} className="workspace-stage">
        {activeTab === "cash" && dataStatus === "loading" && <SkeletonCards count={3} label="Cargando caja…" />}
        {activeTab === "cash" && lastSync && <CashDesk orders={orders} user={user} run={run} busy={busy} refresh={dataRevision} initialAccount={cashAccount} />}
        {activeTab === "orders" && dataStatus === "loading" && <SkeletonCards count={4} label="Cargando pedidos…" />}
        {activeTab === "orders" && dataStatus === "ready" && <OrdersView orders={orders} tables={tables} user={user} run={run} busy={busy} onCollect={onCollect} />}
        {activeTab === "tables" && (
          <TablesView
            tables={tables}
            orders={orders}
            user={user}
            run={run}
            busy={busy}
            initialTableId={initialTableId}
            onSelect={id => remember({ mesa: id })}
            onCollect={onCollect}
          />
        )}
        {activeTab === "catalog" && <CatalogView run={run} refresh={refresh} busy={busy} />}
        {activeTab === "inventory" && <InventoryView run={run} refresh={refresh} busy={busy} user={user} />}
        {activeTab === "feedback" && <FeedbackView run={run} refresh={dataRevision} busy={busy} />}
        {activeTab === "social" && user.role === "ADMIN" && <><AdminHome run={run} busy={busy} /><AdminSocial run={run} busy={busy} onError={fail} /></>}
        {activeTab === "users" && <><UsersView run={run} refresh={refresh} busy={busy} user={user} /><RolePermissions run={run} busy={busy} /></>}
        {activeTab === "reports" && <><ReportsView refresh={refresh} /><AdvancedReports refresh={refresh} /></>}
        {activeTab === "operations" && <OperationsPanel user={user} reload={refresh} />}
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
      </div>
    </div>
  );
}
