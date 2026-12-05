"use client";
import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, mutation, Product } from "@/lib/client";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";

type Run = (task: () => Promise<unknown>) => Promise<void>;
type CatalogData = { categories: { id: string; name: string }[]; products: Product[]; stations?: { code: string; name: string }[] };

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
      });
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
  const [editing, setEditing] = useState<Product | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  const [changed, setChanged] = useState(0);
  useEffect(() => {
    api<typeof data>("catalog").then(setData).catch(e => setError(e.message));
  }, [refresh, changed]);
  // Cambios hechos por otro usuario (o por cocina al agotar un plato): mismo canal que la carta pública.
  useEffect(() => {
    const stream = new EventSource("/api/v1/events?catalog=1");
    stream.onmessage = () => setChanged(n => n + 1);
    return () => stream.close();
  }, []);

  const term = query.trim().toLocaleLowerCase("es");
  const filtered = data.products.filter(p => !term || `${p.name} ${data.categories.find(c => c.id === p.categoryId)?.name ?? ""}`.toLocaleLowerCase("es").includes(term));
  const paged = usePaged(filtered, 10);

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
                void run(async () => { await mutation("categories", values); close(); });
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

      <section className="surface table-scroll" aria-labelledby="carta-tabla">
        <div className="table-head">
          <h2 id="carta-tabla">Platos y bebidas de la carta</h2>
          <label className="search-field table-search">
            <Search aria-hidden />
            <span className="sr-only">Buscar plato o categoría</span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar plato o categoría" />
          </label>
        </div>
        <table>
          <caption className="sr-only">Platos y bebidas de la carta</caption>
          <thead>
            <tr><th>Producto</th><th>Precio</th><th>Publicación</th><th>Acciones</th></tr>
          </thead>
          <tbody>
            {paged.pageItems.map(p => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <small>{data.categories.find(c => c.id === p.categoryId)?.name}</small>
                </td>
                <td>{money(p.price)}</td>
                <td>
                  <span className={`badge ${!p.active ? "status-rejected" : p.available ? "status-ready" : "status-awaiting_waiter"}`}>
                    {!p.active ? "Desactivado" : p.available ? "Disponible" : "Agotado"}
                  </span>
                </td>
                <td>
                  <div className="order-actions">
                    <Button variant="ghost" onClick={() => setEditing(p)}>Editar</Button>
                    <Button variant="ghost" disabled={busy} onClick={() => void run(() => mutation(`products/${p.id}`, { available: !p.available }, "PATCH"))}>
                      {p.available ? "Agotar" : "Disponible"}
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => void run(() => mutation(`products/${p.id}`, { active: !p.active }, "PATCH"))}>
                      {p.active ? "Desactivar" : "Publicar"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {!paged.total && <tr><td colSpan={4}>{term ? `Ningún plato coincide con «${query}».` : "La carta todavía no tiene platos."}</td></tr>}
          </tbody>
        </table>
        <Pagination {...paged} onPage={paged.setPage} label="platos" />
      </section>
    </>
  );
}
