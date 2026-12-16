"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { ADJUSTABLE_AREAS, ROLE_AREAS, type AdjustableRole, type PanelArea } from "@restaurant/contracts";
import { api, mutation, type Run } from "@/lib/client";
import { areaNames, roleNames } from "@/lib/roles";
import { PanelButton } from "@/components/side-panel";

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

  const save = (close: () => void) => {
    if (!stored || !draft) return;
    void run(async () => {
      const saved = await mutation<Stored>("admin/permissions", { version: stored.version, data: draft }, "PUT");
      setStored(saved);
      setDraft(saved.data);
      touched.current = false;
      close();
    }, "Permisos guardados. Cada persona los ve al recargar su panel; el sistema los aplica desde ya.");
  };
  const discard = () => { if (stored) setDraft(stored.data); touched.current = false; };

  return (
    <section className="surface" aria-labelledby="permisos-titulo" aria-busy={!draft && !error}>
      <div className="table-head">
        <h2 id="permisos-titulo">Permisos por rol</h2>
        {draft && stored && (
          <PanelButton label="Editar permisos" title="Permisos por rol"
            description="Quita a un rol las secciones que no necesita. Pedidos, mesas y Mi perfil no se quitan: son su trabajo diario. Administración siempre ve todo.">
            {close => (
        <form onSubmit={e => { e.preventDefault(); save(close); }}>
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
            <Button className="button-primary" disabled={busy || same(draft, stored.data)}>Guardar permisos</Button>
            {!same(draft, stored.data) && <Button type="button" variant="ghost" onClick={discard}>Descartar cambios</Button>}
          </div>
        </form>
            )}
          </PanelButton>
        )}
      </div>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {!stored && !error && <p className="small-note">Cargando permisos…</p>}
      {stored && (
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Secciones que ve cada rol</caption>
            <thead><tr><th>Rol</th><th>Secciones que ve</th></tr></thead>
            <tbody>
              <tr><td><strong>{roleNames.ADMIN}</strong></td><td>Todas</td></tr>
              {roles.map(role => {
                const removed = stored.data[role];
                return (
                  <tr key={role}>
                    <td><strong>{roleNames[role]}</strong></td>
                    <td>
                      {ROLE_AREAS[role].filter(area => !removed.includes(area)).map(area => areaNames[area]).join(" · ")}
                      {removed.length > 0 && <small>Quitadas: {removed.map(area => areaNames[area]).join(", ")}</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
