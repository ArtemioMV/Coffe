"use client";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import { money, type RestaurantSettings } from "@restaurant/contracts";
import { PanelButton } from "@/components/side-panel";
import { Block } from "./block";
import type { Execute } from "./types";

type Key = keyof RestaurantSettings;
const labels: Record<Key, string> = {
  businessName: "Razón social o nombre", ruc: "RUC", address: "Dirección", whatsapp: "WhatsApp del local (con código de país; vacío oculta el botón)",
  validationSeconds: "Primer aviso de pedido por QR (segundos)", escalationSeconds: "Escalar pedido por QR (segundos)", pickupSeconds: "Primer aviso de plato listo (segundos)", pickupEscalationSeconds: "Escalar plato listo (segundos)",
  autoReleaseMinutes: "Liberación automática de mesa (minutos; 0 la desactiva)", autoValidateTrusted: "Autovalidar la visita tras una comanda confirmada",
  taxRate: "Tasa de IGV incluida en precios (0.18 = 18 %)", servicePercent: "Recargo de servicio (%)", allowNegativeStock: "Permitir stock negativo",
  pointsPerSol: "Puntos por sol pagado", redemptionPoints: "Puntos por bloque de canje", redemptionCents: "Céntimos de descuento por bloque",
  claimHolidays: "Feriados (AAAA-MM-DD, separados por coma)"
};
/** Los mismos datos, agrupados como los piensa el local (antes eran 17 campos seguidos sin orden). */
const groups: { title: string; keys: Key[] }[] = [
  { title: "Datos del negocio", keys: ["businessName", "ruc", "address", "whatsapp"] },
  { title: "Avisos al personal", keys: ["validationSeconds", "escalationSeconds", "pickupSeconds", "pickupEscalationSeconds", "autoReleaseMinutes", "autoValidateTrusted"] },
  { title: "Caja e inventario", keys: ["taxRate", "servicePercent", "allowNegativeStock"] },
  { title: "Puntos de clientes", keys: ["pointsPerSol", "redemptionPoints", "redemptionCents"] },
  { title: "Libro de Reclamaciones", keys: ["claimHolidays"] }
];

function SettingsForm({ config, execute, close }: { config: { version: number; data: RestaurantSettings }; execute: Execute; close: () => void }) {
  const [values, setValues] = useState(config.data);
  const set = (key: Key, value: string | number | boolean) => setValues(old => ({ ...old, [key]: value }));
  return (
    <form onSubmit={e => { e.preventDefault(); void execute("settings", { version: config.version, data: values }, "PUT").then(ok => { if (ok) close(); }); }}>
      {groups.map(group => (
        <fieldset key={group.title} className="settings-group">
          <legend>{group.title}</legend>
          {group.keys.map(key => {
            const value = values[key];
            return typeof value === "boolean"
              ? <label key={key}><input type="checkbox" checked={value} onChange={e => set(key, e.target.checked)} />{labels[key]}</label>
              : <label key={key}>{labels[key]}<input type={typeof value === "number" ? "number" : "text"} value={String(value)} onChange={e => set(key, typeof value === "number" ? Number(e.target.value) : e.target.value)} /></label>;
          })}
        </fieldset>
      ))}
      <div className="order-actions">
        <Button className="button-primary">Guardar configuración</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}

/** Configuración del restaurante: resumen a la vista y el formulario completo en el panel lateral, como el resto de Gestión. */
export function RestaurantSettingsBlock({ config, execute }: { config: { version: number; data: RestaurantSettings }; execute: Execute }) {
  const d = config.data;
  return (
    <Block title="Configuración del restaurante" actions={
      <PanelButton label="Editar configuración" title="Configuración del restaurante" description="Datos del negocio, avisos, caja, puntos y plazos del Libro de Reclamaciones.">
        {close => <SettingsForm config={config} execute={execute} close={close} />}
      </PanelButton>
    }>
      <dl className="settings-summary">
        <div><dt>Negocio</dt><dd>{d.businessName || "Sin razón social"}{d.ruc ? ` · RUC ${d.ruc}` : " · sin RUC"}</dd></div>
        <div><dt>Avisos</dt><dd>QR a {d.validationSeconds} s (escala a {d.escalationSeconds} s) · plato listo a {d.pickupSeconds} s</dd></div>
        <div><dt>Caja</dt><dd>IGV {Math.round(Number(d.taxRate) * 100)} % · recargo {d.servicePercent} %{d.allowNegativeStock ? " · stock negativo permitido" : ""}</dd></div>
        <div><dt>Puntos</dt><dd>{d.pointsPerSol} por sol · {d.redemptionPoints} puntos = {money(d.redemptionCents / 100)}</dd></div>
      </dl>
    </Block>
  );
}
