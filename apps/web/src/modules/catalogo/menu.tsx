"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, type Category } from "@/lib/client";
import { useCart } from "./use-cart";
import { ALL, CategoryNav } from "./category-nav";
import { ProductRow } from "./product-row";
import { OrderPanel } from "./order-panel";
import { CheckoutForm } from "./checkout-form";
import { OrderBar } from "./order-bar";
import { GuestAccount } from "@/modules/cuentas/guest-account";
import { SkeletonCards } from "@/components/skeleton";

/** «mine»: el usuario conectado es el mozo de esta atención (o administración); su pedido va directo a cocina. */
type TableInfo = { name: string; zone: string; open: boolean; ordering: boolean; mine?: boolean; otherWaiter?: boolean; id?: string };
type StationFilter = string;

const matches = (text: string, query: string) =>
  text.toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es"));

export function Menu({ tableToken, initialCategories }: { tableToken: string; initialCategories?: Category[] }) {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>(initialCategories ?? []);
  const [table, setTable] = useState<TableInfo | null>(null);
  const [selected, setSelected] = useState(ALL);
  const [station, setStation] = useState<StationFilter>("ALL");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(initialCategories === undefined);
  const [busy, setBusy] = useState(false);
  const [guestReady, setGuestReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sessionKey = useRef("");
  const products = categories.flatMap(c => c.products);
  const staff = Boolean(table?.open && table.mine);
  const cart = useCart(`restaurant-cart:${tableToken || "browse"}`, products);

  useEffect(() => {
    if (initialCategories !== undefined) return;
    api<{ categories: Category[] }>("menu")
      .then(r => setCategories(r.categories))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [initialCategories]);
  useEffect(() => {
    if (tableToken) {
      api<TableInfo>(`tables/resolve/${encodeURIComponent(tableToken)}`)
        .then(async result => {
          setTable(result);
          if (!result.mine && !result.otherWaiter) {
            try {
              sessionKey.current ||= crypto.randomUUID();
              const session = await mutation<{ token: string }>(`public/table-session/${encodeURIComponent(tableToken)}`, {}, "POST", { "Idempotency-Key": sessionKey.current });
              sessionStorage.setItem(`table-account:${tableToken}`, session.token); setGuestReady(true);
              if (!result.open) setTable(await api<TableInfo>(`tables/resolve/${encodeURIComponent(tableToken)}`));
            } catch { /* El personal puede abrir una mesa sin asignación de zona. */ }
          }
        })
        .catch(e => setError(e.message));
    }
  }, [tableToken, attempt]);
  /** Reintenta sin recargar la página: vuelve a pedir la carta y la mesa; el pedido en curso se conserva. */
  function retry() {
    setError("");
    api<{ categories: Category[] }>("menu").then(r => setCategories(r.categories)).catch(e => setError(e.message)).finally(() => setLoading(false));
    setAttempt(a => a + 1);
  }
  useEffect(() => {
    const load = () => api<{ categories: Category[] }>("menu").then(r => setCategories(r.categories)).catch(() => {});
    const stream = new EventSource("/api/v1/events?catalog=1");
    stream.onmessage = () => { void load(); };
    const timer = setInterval(load, 15000);
    return () => { stream.close(); clearInterval(timer); };
  }, []);

  async function send({ guestName, notes }: { guestName: string; notes: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    cart.idempotencyKey.current ||= crypto.randomUUID();
    try {
      let accountSession: string | undefined;
      if (!staff) {
        // Misma sesión que la de la cuenta mostrada en la carta: cuando el mozo confirme este pedido, esa sesión
        // queda verificada y el cliente ve su cuenta. Solo se crea una nueva si no había.
        accountSession = sessionStorage.getItem(`table-account:${tableToken}`) ?? undefined;
        if (!accountSession) {
          const session = await mutation<{ token: string }>(`public/table-session/${encodeURIComponent(tableToken)}`, {}, "POST", { "Idempotency-Key": `${cart.idempotencyKey.current}_session` });
          accountSession = session.token;
          sessionStorage.setItem(`table-account:${tableToken}`, accountSession);
        }
      }
      const result = await mutation<{ order: { id: string }; token: string }>(
        "orders",
        {
          tableToken,
          accountSession,
          guestName,
          notes,
          items: cart.items.map(i => ({
            productId: i.productId,
            quantity: i.quantity,
            notes: i.notes,
            expectedPrice: i.product.price,
            optionIds: i.optionIds ?? []
          }))
        },
        "POST",
        { "Idempotency-Key": cart.idempotencyKey.current }
      );
      cart.clear();
      if (staff && table?.id) {
        router.push(`/panel?vista=tables&mesa=${table.id}`);
        return;
      }
      sessionStorage.setItem(`order:${result.order.id}`, result.token);
      if (accountSession) sessionStorage.setItem(`order-account:${result.order.id}`, accountSession);
      if (tableToken) sessionStorage.setItem(`order-table:${result.order.id}`, tableToken);
      router.push(`/pedido/${result.order.id}#${result.token}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const sections = categories
    .filter(c => selected === ALL || selected === c.id)
    .map(c => ({
      ...c,
      products: c.products.filter(
        p => (station === "ALL" || p.station === station) && matches(`${p.name} ${p.description}`, search)
      )
    }))
    .filter(c => c.products.length);

  const shown = sections.reduce((sum, c) => sum + c.products.length, 0);
  const heading =
    selected === ALL
      ? "Toda la carta"
      : categories.find(c => c.id === selected)?.name ?? "Carta";

  return (
    <div className="page-shell carta-page">
      <header className="page-heading carta-hero">
        <h1>Nuestra carta</h1>
        <p>Elige tus platos de cocina cajamarquina y bebidas preparadas al momento.</p>
      </header>

      {table && (
        <div className={table.open && !table.otherWaiter ? "table-banner" : "info-banner"}>
          <strong>Mesa {table.name} · {table.zone}</strong>
          <span>
            {table.otherWaiter
              ? "Esta mesa está asignada a otro mozo. Selecciona una de tus mesas en el panel."
              : table.open && !table.ordering
              ? "La cuenta está por pagar o ya fue pagada. Consulta a tu mozo antes de agregar platos."
              : staff
              ? "Tomando el pedido de la mesa: se envía directo a cocina."
              : table.open
              ? "Elige tus platos; tu mozo confirmará el pedido."
              : "Pide al mozo que abra tu mesa para comenzar."}
          </span>
          {staff && table.id && (
            <Button asChild variant="ghost">
              <Link href={`/panel?vista=tables&mesa=${table.id}`}>Volver a mis mesas</Link>
            </Button>
          )}
          {table.otherWaiter && (
            <Button asChild variant="ghost">
              <Link href="/panel?vista=tables">Ir a mis mesas</Link>
            </Button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="error-banner banner-row">
          <span>{error}</span>
          <Button variant="ghost" onClick={retry}>
            Volver a cargar
          </Button>
        </div>
      )}

      <div className="carta-layout">
        <CategoryNav categories={categories} selected={selected} onSelect={setSelected} />

        <section className="carta-list" aria-labelledby="carta-seccion">
          <div className="carta-toolbar">
            <label className="search-field">
              <Search aria-hidden />
              <span className="sr-only">Buscar en la carta</span>
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar un plato, sopa o bebida…"
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setSearch("")}
                  aria-label="Limpiar búsqueda"
                >
                  <X aria-hidden />
                </button>
              )}
            </label>

            <div className="carta-station-tabs" role="group" aria-label="Filtrar por cocina o barra">
              <button type="button" className={station === "ALL" ? "active" : ""} onClick={() => setStation("ALL")}>Todo</button>
              {[...new Map(products.map(p => [p.station, p.stationName || (p.station === "BAR" ? "Barra" : p.station === "KITCHEN" ? "Cocina" : p.station)])).entries()].map(([code, name]) => <button key={code} type="button" className={station === code ? "active" : ""} onClick={() => setStation(code)}>{name}</button>)}
            </div>
          </div>

          <div className="carta-list-head-row">
            <h2 id="carta-seccion" className="carta-list-head">{heading}</h2>
            {!loading && shown > 0 && (
              <span className="carta-shown-count">{shown} {shown === 1 ? "opción" : "opciones"}</span>
            )}
          </div>

          {loading && <SkeletonCards count={4} label="Cargando la carta…" />}
          {!loading && !products.length && (
            <p className="empty-state">La carta todavía no tiene platos publicados.</p>
          )}
          {!loading && products.length > 0 && !shown && (
            <p className="empty-state">
              {search
                ? `No encontramos platos con «${search}».`
                : "No hay opciones disponibles con este filtro."}
            </p>
          )}

          {sections.map(section => (
            <div key={section.id} className="carta-group">
              {selected === ALL && <h3 className="carta-group-title">{section.name}</h3>}
              <div className="carta-grid">
                {section.products.map(p => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    quantity={cart.quantityOf(p.id)}
                    disabled={busy || !cart.ready}
                    onAdd={ids => cart.configure(p.id, ids)}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>

        <OrderPanel
          items={cart.items}
          count={cart.count}
          total={cart.total}
          busy={busy}
          hasTable={Boolean(table)}
          canOrder={Boolean(table?.open && table.ordering && !table.otherWaiter)}
          onChange={cart.change}
          onNote={cart.setNote}
          checkout={
            <CheckoutForm
              staff={staff}
              busy={busy}
              onSubmit={data => void send(data)}
              onEdit={() => (cart.idempotencyKey.current = "")}
            />
          }
        />
      </div>

      <OrderBar count={cart.count} total={cart.total} target="pedido-panel" />
      {guestReady && <GuestAccount storageKey={`table-account:${tableToken}`} />}
    </div>
  );
}
