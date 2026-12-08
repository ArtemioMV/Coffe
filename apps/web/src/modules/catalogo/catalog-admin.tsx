"use client";
import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, mutation, type Product, type Run } from "@/lib/client";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Select } from "@/components/select";
import { CategoriesAdmin, type AdminCategory } from "./categories-admin";

type CatalogData = { categories: AdminCategory[]; products: Product[]; stations?: { code: string; name: string }[] };

function ProductForm({ data, product, close, busy, run }: { data: CatalogData; product?: Product; close: () => void; busy: boolean; run: Run }) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState("");
  const photoHelp = useId();

  useEffect(() => {
    if (!file || file.size > 5 * 1024 * 1024) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const image = file ? preview : remove ? "" : product?.imageUrl;
  return (
    <form onSubmit={e => {
      e.preventDefault();
      setError("");
      const fields = new FormData(e.currentTarget);
      fields.delete("photo");
      const values = { ...Object.fromEntries(fields), ...(!product ? { active: true, available: true } : {}), ...(remove ? { imageUrl: "" } : {}) };
      if (file && file.size > 5 * 1024 * 1024) { setError("La foto debe pesar como máximo 5 MB"); return; }
      const path = product ? `products/${product.id}` : "products";
      const method = product ? "PATCH" : "POST";
      void run(async () => {
        try {
          if (file) {
            const upload = new FormData();
            upload.set("product", JSON.stringify(values));
            upload.set("photo", file);
            await api(path, { method, body: upload });
          } else {
            await mutation(path, values, method);
          }
          close();
        } catch (error) {
          setError(error instanceof Error ? error.message : "No se pudo guardar el plato");
          throw error;
        }
      }, product ? `«${String(fields.get("name"))}» actualizado.` : `«${String(fields.get("name"))}» agregado a la carta.`);
    }}>
      <label>Nombre<input name="name" required minLength={2} maxLength={120} defaultValue={product?.name} /></label>
      <div className="form-grid">
        <label>Precio (S/)<input name="price" type="number" min="0" step="0.01" required defaultValue={product?.price} /></label>
        <label>
          Estación
          <select name="station" defaultValue={product?.station || "KITCHEN"}>
            {(data.stations ?? [{ code: "KITCHEN", name: "Cocina" }, { code: "BAR", name: "Barra" }]).map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        </label>
      </div>
      <label>
        Categoría
        <select name="categoryId" required defaultValue={product?.categoryId}>
          <option value="">Selecciona</option>
          {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>Descripción<textarea name="description" maxLength={1000} defaultValue={product?.description} /></label>
      {image && <img src={image} width={160} height={110} className="catalog-photo-preview" alt={file ? "Vista previa de la foto nueva" : "Foto actual del plato"} />}
      <label>
        Foto referencial
        <input name="photo" type="file" className="catalog-photo-input" accept="image/jpeg,image/png,image/webp" aria-describedby={photoHelp} onChange={e => {
          setFile(e.currentTarget.files?.[0]);
          setRemove(false);
          setError("");
        }} />
        <span id={photoHelp} className="small-note">JPG, PNG o WebP, hasta 5 MB.</span>
      </label>
      {product?.imageUrl && !file && <label><input type="checkbox" checked={remove} onChange={e => setRemove(e.target.checked)} />Quitar la foto actual</label>}
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="order-actions">
        <Button className="button-primary" disabled={busy}>Guardar plato</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}

export function CatalogView({ run, refresh, busy }: { run: Run; refresh: number; busy: boolean }) {
  const [data, setData] = useState<CatalogData>({
    categories: [],
    products: []
  });
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [retiring, setRetiring] = useState<Product | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const [changed, setChanged] = useState(0);
  useEffect(() => {
    api<typeof data>("catalog").then(next => { setData(next); setError(""); setLoaded(true); }).catch(e => setError(e.message));
  }, [refresh, changed]);
  // Cambios hechos por otro usuario (o por cocina al agotar un plato): mismo canal que la carta pública.
  useEffect(() => {
    const stream = new EventSource("/api/v1/events?catalog=1");
    stream.onmessage = () => setChanged(n => n + 1);
    return () => stream.close();
  }, []);

  const term = query.trim().toLocaleLowerCase("es");
  const categoryName = (id?: string) => data.categories.find(c => c.id === id)?.name ?? "";
  const filtered = data.products.filter(p => (!categoryFilter || p.categoryId === categoryFilter) && (!term || `${p.name} ${categoryName(p.categoryId)}`.toLocaleLowerCase("es").includes(term)));
  const paged = usePaged(filtered, 10);
  const counts = new Map<string, number>();
  data.products.forEach(p => { if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1); });
  const patch = (p: Product, change: Partial<Product>, message: string) => void run(() => mutation(`products/${p.id}`, change, "PATCH"), message);

  return (
    <>
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="section-actions">
        <PanelButton label="Agregar plato" title="Agregar a la carta" description="El plato se publica disponible; luego puedes agotarlo o desactivarlo." variant="default" className="button-primary">
          {close => <ProductForm data={data} close={close} busy={busy} run={run} />}
        </PanelButton>
        <PanelButton label="Agregar categoría" title="Nueva categoría" modal>
          {close => (
            <form
              onSubmit={e => {
                e.preventDefault();
                const values = Object.fromEntries(new FormData(e.currentTarget));
                void run(async () => { await mutation("categories", values); close(); }, `Categoría «${String(values.name).trim()}» creada.`);
              }}
            >
              <label>Nombre<input name="name" required minLength={2} maxLength={80} /></label>
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Crear categoría</Button>
                <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              </div>
            </form>
          )}
        </PanelButton>
      </div>

      <SidePanel open={Boolean(editing)} onClose={() => setEditing(null)} title={editing ? `Editar «${editing.name}»` : "Editar plato"}>
        {editing && <ProductForm data={data} product={editing} close={() => setEditing(null)} busy={busy} run={run} />}
      </SidePanel>

      <ConfirmDialog open={Boolean(retiring)} onClose={() => setRetiring(null)} title={`¿Retirar «${retiring?.name ?? ""}» de la carta?`}
        confirmLabel="Retirar de la carta" danger busy={busy}
        onConfirm={() => { const p = retiring; if (p) patch(p, { active: false }, `«${p.name}» retirado de la carta.`); }}>
        <p>Deja de verse en la carta y no se puede pedir. No se borra: puedes volver a publicarlo desde su menú.</p>
      </ConfirmDialog>

      <section className="surface table-scroll" aria-labelledby="carta-tabla" aria-busy={!loaded}>
        <div className="table-head">
          <h2 id="carta-tabla">Platos y bebidas de la carta</h2>
          <div className="table-filters">
            <Select aria-label="Filtrar por categoría" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}
              placeholder="Todas las categorías" options={data.categories.map(c => ({ value: c.id, label: `${c.name} (${counts.get(c.id) ?? 0})` }))} />
            <label className="search-field table-search">
              <Search aria-hidden />
              <span className="sr-only">Buscar plato o categoría</span>
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar plato o categoría" />
            </label>
          </div>
        </div>
        <table>
          <caption className="sr-only">Platos y bebidas de la carta</caption>
          <thead>
            <tr><th>Producto</th><th className="numeric">Precio</th><th>Publicación</th><th><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            {paged.pageItems.map(p => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <small>{categoryName(p.categoryId)}</small>
                </td>
                <td className="numeric">{money(p.price)}</td>
                <td>
                  <span className={`badge ${!p.active ? "status-rejected" : p.available ? "status-ready" : "status-awaiting_waiter"}`}>
                    {!p.active ? "Retirado" : p.available ? "Disponible" : "Agotado"}
                  </span>
                </td>
                <td>
                  <div className="row-actions">
                    <ActionMenu label={`Acciones de ${p.name}`} actions={[
                      { label: "Editar", onSelect: () => setEditing(p) },
                      p.active && (p.available
                        ? { label: "Marcar agotado", onSelect: () => patch(p, { available: false }, `«${p.name}» marcado como agotado.`) }
                        : { label: "Marcar disponible", onSelect: () => patch(p, { available: true }, `«${p.name}» disponible otra vez.`) }),
                      p.active
                        ? { label: "Retirar de la carta", danger: true, onSelect: () => setRetiring(p) }
                        : { label: "Publicar en la carta", onSelect: () => patch(p, { active: true }, `«${p.name}» publicado en la carta.`) }
                    ]} />
                  </div>
                </td>
              </tr>
            ))}
            {!paged.total && <tr><td colSpan={4}>{!loaded ? "Cargando la carta…" : term || categoryFilter ? "Ningún plato coincide con el filtro." : "La carta todavía no tiene platos."}</td></tr>}
          </tbody>
        </table>
        <Pagination {...paged} onPage={paged.setPage} label="platos" />
      </section>

      <CategoriesAdmin categories={data.categories} counts={counts} run={run} busy={busy}
        onShow={id => { setCategoryFilter(id); setQuery(""); document.getElementById("carta-tabla")?.scrollIntoView({ block: "start" }); }} />
    </>
  );
}
