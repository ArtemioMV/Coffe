"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, User, Product, dateTime, type Run } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import type { Ingredient } from "./types";
import { PhysicalCount } from "./physical-count";

export function InventoryView({
  run,
  refresh,
  busy,
  user
}: {
  run: Run;
  refresh: number;
  busy: boolean;
  user: User;
}) {
  const [data, setData] = useState<{
    ingredients: Ingredient[];
    movements: {
      id: string;
      quantity: string;
      reason: string;
      kind: string;
      createdAt: string;
      ingredient: { name: string; unit: string };
    }[];
  }>({ ingredients: [], movements: [] });
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState("");
  const [recipe, setRecipe] = useState<{ ingredientId: string; quantity: string }[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api<typeof data>("inventory")
      .then(r => { setData(r); setLoaded(true); })
      .catch(e => { setError(e.message); setLoaded(true); });
    if (user.role === "ADMIN")
      api<{ products: Product[] }>("catalog")
        .then(r => setProducts(r.products))
        .catch(e => setError(e.message));
  }, [refresh, user.role]);

  const term = query.trim().toLocaleLowerCase("es");
  const stock = usePaged(data.ingredients.filter(i => !term || i.name.toLocaleLowerCase("es").includes(term)), 10);
  const movements = usePaged(data.movements, 10);
  const kindLabel: Record<string, string> = { ENTRADA: "Entrada", MERMA: "Merma", AJUSTE: "Ajuste", CONSUMO: "Consumo", DEVOLUCION: "Devolución", COMPRA: "Compra", PRODUCCION_SALIDA: "Producción (salida)", PRODUCCION_ENTRADA: "Producción (entrada)", CONTEO: "Conteo físico" };

  return (
    <>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {(user.role === "ADMIN" || user.role === "SUPERVISOR") && (
        <div className="section-actions">
          {/* Corregir el saldo a mano se hace solo con el conteo físico (ADMIN y supervisión). */}
          <PanelButton label="Conteo físico" title="Conteo físico" description="Ajusta el saldo al conteo real del almacén; queda registrado con tu usuario." modal>
            {close => <PhysicalCount ingredients={data.ingredients} run={run} busy={busy} close={close} />}
          </PanelButton>
          {user.role === "ADMIN" && <>
          <PanelButton label="Agregar insumo" title="Nuevo insumo" modal variant="default" className="button-primary">
            {close => (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const values = Object.fromEntries(new FormData(e.currentTarget));
                  void run(async () => { await mutation("inventory", values); close(); }, `Insumo «${String(values.name || "").trim()}» registrado.`);
                }}
              >
                <label>Nombre<input name="name" required minLength={2} maxLength={100} /></label>
                <div className="form-grid">
                  <label>Unidad<select name="unit">{["kg", "g", "L", "ml", "unidad"].map(u => <option key={u}>{u}</option>)}</select></label>
                  <label>Stock mínimo<input type="number" step="0.001" min="0" name="minimum" defaultValue="0" required /></label>
                </div>
                <div className="order-actions">
                  <Button className="button-primary" disabled={busy}>Agregar insumo</Button>
                  <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                </div>
              </form>
            )}
          </PanelButton>

          <PanelButton label="Registrar entrada o merma" title="Movimiento de inventario" description="Las entradas suman; las mermas van en negativo. Para corregir el saldo usa «Conteo físico»." modal>
            {close => (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const values = Object.fromEntries(new FormData(e.currentTarget));
                  void run(async () => { await mutation(`inventory/${values.ingredientId}/movements`, values); close(); }, "Movimiento de inventario registrado.");
                }}
              >
                <label>
                  Insumo
                  <select name="ingredientId" required>
                    <option value="">Selecciona</option>
                    {data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                  </select>
                </label>
                <div className="form-grid">
                  <label>
                    Tipo
                    <select name="kind">
                      <option value="ENTRADA">Entrada</option>
                      <option value="MERMA">Merma</option>
                    </select>
                  </label>
                  <label>Cantidad (negativa para merma)<input name="quantity" type="number" step="0.001" required /></label>
                </div>
                <label>Motivo<input name="reason" required minLength={5} maxLength={300} /></label>
                <div className="order-actions">
                  <Button className="button-primary" disabled={busy}>Registrar movimiento</Button>
                  <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                </div>
              </form>
            )}
          </PanelButton>

          <PanelButton label="Receta por plato" title="Receta y consumo por plato" description="El consumo se descuenta al confirmar el pedido. Sin receta, el plato no descuenta insumos." wide>
            {close => (
              <>
                <label>
                  Plato
                  <select
                    value={selected}
                    onChange={e => {
                      setSelected(e.target.value);
                      setRecipe(products.find(p => p.id === e.target.value)?.recipe || []);
                    }}
                  >
                    <option value="">Selecciona</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                {recipe.map((item, index) => (
                  <div className="form-grid recipe-row" key={index}>
                    <label>
                      Insumo
                      <select value={item.ingredientId} onChange={e => setRecipe(recipe.map((r, i) => (i === index ? { ...r, ingredientId: e.target.value } : r)))}>
                        <option value="">Selecciona</option>
                        {data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                      </select>
                    </label>
                    <label>
                      Cantidad por plato
                      <input type="number" min="0.001" step="0.001" value={item.quantity} onChange={e => setRecipe(recipe.map((r, i) => (i === index ? { ...r, quantity: e.target.value } : r)))} />
                    </label>
                    <Button type="button" variant="ghost" onClick={() => setRecipe(recipe.filter((_, i) => i !== index))}>Quitar</Button>
                  </div>
                ))}
                <div className="order-actions">
                  <Button type="button" variant="outline" disabled={!selected} onClick={() => setRecipe([...recipe, { ingredientId: "", quantity: "1" }])}>Añadir insumo a la receta</Button>
                  <Button type="button" className="button-primary" disabled={!selected || busy} onClick={() => void run(async () => { await mutation(`products/${selected}/recipe`, recipe, "PUT"); close(); }, "Receta guardada.")}>Guardar receta</Button>
                </div>
              </>
            )}
          </PanelButton>
          </>}
        </div>
      )}

      <section className="surface" aria-labelledby="inventario-existencias">
        <div className="table-head">
          <h2 id="inventario-existencias">Existencias por unidad</h2>
          <label className="search-field table-search">
            <Search aria-hidden />
            <span className="sr-only">Buscar insumo</span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar insumo" />
          </label>
        </div>
        <div className="table-scroll">
        <table>
          <thead><tr><th>Insumo</th><th className="numeric">Stock</th><th className="numeric hide-narrow">Mínimo</th><th>Estado</th></tr></thead>
          <tbody>
            {stock.pageItems.map(i => (
              <tr key={i.id}>
                <td><strong>{i.name}</strong><small className="show-narrow">Mínimo: {i.minimum} {i.unit}</small></td>
                <td className="numeric">{i.stock} {i.unit}</td>
                <td className="numeric hide-narrow">{i.minimum} {i.unit}</td>
                <td>
                  {Number(i.stock) <= Number(i.minimum)
                    ? <span className="badge status-awaiting_waiter">Stock bajo</span>
                    : <span className="badge status-ready">Disponible</span>}
                </td>
              </tr>
            ))}
            {!stock.total && <tr><td colSpan={4}>{!loaded ? "Cargando inventario…" : term ? `Ningún insumo coincide con «${query}».` : "No hay insumos registrados."}</td></tr>}
          </tbody>
        </table>
        </div>
        <Pagination {...stock} onPage={stock.setPage} label="insumos" />
      </section>

      <section className="surface" aria-labelledby="inventario-movimientos">
        <div className="table-head"><h2 id="inventario-movimientos">Últimos movimientos</h2></div>
        <div className="table-scroll">
        <table>
          <thead><tr><th className="hide-narrow">Fecha</th><th>Insumo</th><th className="numeric">Cantidad</th><th className="hide-narrow">Tipo y motivo</th></tr></thead>
          <tbody>
            {movements.pageItems.map(m => (
              <tr key={m.id}>
                <td className="hide-narrow">{dateTime(m.createdAt)}</td>
                <td><strong>{m.ingredient.name}</strong><small className="show-narrow">{kindLabel[m.kind] ?? m.kind} · {dateTime(m.createdAt)}</small></td>
                <td className="numeric">{m.quantity} {m.ingredient.unit}</td>
                <td className="hide-narrow"><span className="badge">{kindLabel[m.kind] ?? m.kind}</span><small>{m.reason}</small></td>
              </tr>
            ))}
            {!movements.total && <tr><td colSpan={4}>{!loaded ? "Cargando movimientos…" : "Todavía no hay movimientos."}</td></tr>}
          </tbody>
        </table>
        </div>
        <Pagination {...movements} onPage={movements.setPage} label="movimientos" />
      </section>
    </>
  );
}
