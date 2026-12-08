"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { ADJUSTABLE_AREAS, ROLE_AREAS, type AdjustableRole, type PanelArea } from "@restaurant/contracts";
import { api, mutation, type Run } from "@/lib/client";
import { areaNames, roleNames } from "@/lib/roles";

type Removed = Record<AdjustableRole, PanelArea[]>;
type Stored = { version: number; data: Removed };
const roles = Object.keys(ADJUSTABLE_AREAS) as AdjustableRole[];
const adjustable = (role: AdjustableRole, area: PanelArea) => (ADJUSTABLE_AREAS[role] as readonly PanelArea[]).includes(area);
const same = (a: Removed, b: Removed) => roles.every(role => [...a[role]].sort().join() === [...b[role]].sort().join());

/**
 * Permisos por rol: qué secciones del panel ve cada rol. Solo se puede quitar (el máximo de cada rol lo fija el sistema)
 * y el servidor bloquea las rutas de una sección quitada. Administración siempre ve todo, para no quedarse sin acceso.
 */
export function RolePermissions({ run, busy }: { run: Run; busy: boolean }) {
  const [stored, setStored] = useState<Stored | null>(null);
  const [draft, setDraft] = useState<Removed | null>(null);
  const [error, setError] = useState("");

  // Lo marcado y sin guardar no lo pisa ninguna carga que llegue después (antes una recarga del panel lo borraba).
  // Si otra sesión cambió los permisos, guardar responde 409 y lo avisa.
  const touched = useRef(false);
  useEffect(() => {
    api<Stored>("admin/permissions").then(r => { setStored(r); if (!touched.current) setDraft(r.data); setError(""); }).catch(e => setError(e.message));
  }, []);

  const toggle = (role: AdjustableRole, area: PanelArea, allowed: boolean) => {
    touched.current = true;
    setDraft(d => d && { ...d, [role]: allowed ? d[role].filter(a => a !== area) : [...d[role], area] });
  };

  const save = () => {
    if (!stored || !draft) return;
    void run(async () => {
      const saved = await mutation<Stored>("admin/permissions", { version: stored.version, data: draft }, "PUT");
      setStored(saved);
      setDraft(saved.data);
    }, "Permisos guardados. Cada persona los ve al recargar su panel; el sistema los aplica desde ya.");
  };

  return (
    <section className="surface" aria-labelledby="permisos-titulo" aria-busy={!draft && !error}>
      <div className="table-head">
        <h2 id="permisos-titulo">Permisos por rol</h2>
      </div>
      <p className="small-note">Quita a un rol las secciones que no necesita. Pedidos, mesas y Mi perfil no se quitan: son su trabajo diario. Administración siempre ve todo.</p>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {!draft && !error && <p className="small-note">Cargando permisos…</p>}
      {draft && stored && (
        <form onSubmit={e => { e.preventDefault(); save(); }}>
          <div className="permissions-grid">
            {roles.map(role => (
              <fieldset key={role} className="permissions-role">
                <legend>{roleNames[role]}</legend>
                {ROLE_AREAS[role].map(area => {
                  const locked = !adjustable(role, area);
                  return (
                    <label key={area}>
                      <input
                        type="checkbox"
                        checked={locked || !draft[role].includes(area)}
                        disabled={locked || busy}
                        onChange={e => toggle(role, area, e.target.checked)}
                      />
                      {areaNames[area]}{locked && <small> (siempre)</small>}
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <div className="order-actions">
            <Button disabled={busy || same(draft, stored.data)}>Guardar permisos</Button>
            {!same(draft, stored.data) && <Button type="button" variant="ghost" onClick={() => setDraft(stored.data)}>Descartar cambios</Button>}
          </div>
        </form>
      )}
    </section>
  );
}
