"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@restaurant/ui";
import { api, mutation } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { Block } from "@/modules/operacion/block";
import type { SocialLinks, SocialSettings } from "./links";

const fields = [
  ["instagram", "Perfil de Instagram"],
  ["tiktok", "Perfil de TikTok"],
  ["facebook", "Publicación o página de Facebook"],
  ["instagramPost", "Publicación pública de Instagram"],
  ["tiktokVideo", "Video público de TikTok"]
] as const satisfies ReadonlyArray<readonly [keyof SocialLinks, string]>;

const placeholders: Record<keyof SocialLinks, string> = {
  facebook: "https://www.facebook.com/posadacajamarquina/posts/... (uno o varios enlaces, uno por línea)",
  instagram: "https://www.instagram.com/posadacajamarquina/",
  tiktok: "https://www.tiktok.com/@posadacajamarquina",
  instagramPost: "https://www.instagram.com/reel/DJu4_fpSaXW/ (uno o varios enlaces, uno por línea)",
  tiktokVideo: "https://www.tiktok.com/@posadacajamarquina/video/1234567890123456789 (uno o varios enlaces, uno por línea)"
};

export function AdminSocial({ busy, onError, run }: {
  busy: boolean;
  onError: (error: unknown) => void;
  run: (task: () => Promise<unknown>) => Promise<void>;
}) {
  const [settings, setSettings] = useState<SocialSettings | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "error" | "ready">("loading");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (loadStatus !== "loading") return;
    let active = true;
    api<{ settings: SocialSettings }>("admin/social").then(result => {
      if (!active) return;
      setSettings(result.settings);
      setLoadStatus("ready");
    }).catch(error => {
      if (!active) return;
      setLoadStatus("error");
      onError(error);
    });
    return () => { active = false; };
  }, [loadStatus, onError]);

  function save(event: FormEvent<HTMLFormElement>, close: () => void) {
    event.preventDefault();
    if (!settings) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      const result = await mutation<{ settings: SocialSettings }>("admin/social", { ...values, version: settings.version }, "PUT");
      setSettings(result.settings);
      setSaved(true);
      close();
    });
  }

  if (loadStatus === "error") return <Button type="button" onClick={() => setLoadStatus("loading")}>Reintentar carga</Button>;
  if (!settings) return <p role="status">Cargando redes sociales…</p>;

  const filled = fields.filter(([key]) => settings[key]).map(([, label]) => label);
  return (
    <Block title="Redes sociales" note="Perfiles y publicaciones públicas que se muestran en la portada." actions={
      <PanelButton label="Editar redes" title="Redes sociales" description="Pega enlaces públicos: posts de Facebook, videos de TikTok o reels de Instagram.">
        {close => (
      <form onSubmit={e => save(e, close)} onChange={() => setSaved(false)} key={settings.version}>
        {fields.map(([key, label]) => {
          const isMulti = key === "facebook" || key === "instagramPost" || key === "tiktokVideo";
          return (
            <label key={key}>
              {label}
              {isMulti ? (
                <textarea
                  name={key}
                  rows={2}
                  maxLength={4096}
                  defaultValue={settings[key] ?? ""}
                  placeholder={placeholders[key]}
                  disabled={busy}
                />
              ) : (
                <input
                  name={key}
                  type="url"
                  maxLength={512}
                  defaultValue={settings[key] ?? ""}
                  placeholder={placeholders[key]}
                  disabled={busy}
                />
              )}
            </label>
          );
        })}
        <div className="order-actions">
          <Button type="submit" className="button-primary" disabled={busy}>Guardar redes sociales</Button>
          <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
        </div>
      </form>
        )}
      </PanelButton>
    }>
      <p className="small-note">{filled.length ? `Configurado: ${filled.join(", ")}.` : "Sin redes configuradas: la portada no muestra la sección de redes."}</p>
      <p role="status" className="small-note">{saved ? "Redes sociales guardadas." : ""}</p>
    </Block>
  );
}
