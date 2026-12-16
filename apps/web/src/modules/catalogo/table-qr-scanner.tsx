"use client";

import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { PanelButton } from "@/components/side-panel";
import { api, ApiError } from "@/lib/client";

export function TableQrScanner() {
  return (
    <PanelButton label="Escanear QR de la mesa" title="Escanear QR de la mesa" modal className="order-qr-link">
      {close => <Scanner close={close} />}
    </PanelButton>
  );
}

/** Lee el código en el navegador. Solo se abre la carta del restaurante actual. */
function tableToken(value: string) {
  try {
    const url = new URL(value, window.location.origin);
    const token = url.searchParams.get("mesa");
    if (url.origin === window.location.origin && url.pathname === "/carta" && token && /^[\w-]{16,150}$/.test(token)) {
      return token;
    }
  } catch {
    // El código puede contener texto en vez de un enlace.
  }
  return null;
}

function readFrame(context: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, 960 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (context.canvas.width !== w) context.canvas.width = w;
  if (context.canvas.height !== h) context.canvas.height = h;
  context.drawImage(source, 0, 0, w, h);
  return context.getImageData(0, 0, w, h);
}

function Scanner({ close }: { close: () => void }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const accepted = useRef(false);
  const active = useRef(false);
  const validation = useRef<AbortController | null>(null);
  const [camera, setCamera] = useState<"starting" | "live" | "unavailable">("starting");
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState("");

  async function acceptCode(value: string) {
    if (accepted.current || validation.current) return;
    const token = tableToken(value);
    if (!token) {
      setError("El código no corresponde a una mesa de este restaurante.");
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const encoded = encodeURIComponent(token);
    validation.current = controller;
    setValidating(true);
    setError("");
    try {
      await api(`tables/resolve/${encoded}`, { signal });
      if (signal.aborted) return;
      accepted.current = true;
      close();
      router.push(`/carta?mesa=${encoded}`);
    } catch (e) {
      if (!signal.aborted) {
        setError(e instanceof ApiError && e.status === 404
          ? "El código no pertenece a una mesa disponible. Escanea otro QR."
          : "No pudimos comprobar la mesa. Inténtalo nuevamente.");
      }
    } finally {
      if (validation.current === controller) validation.current = null;
      if (active.current && !signal.aborted) setValidating(false);
    }
  }

  const acceptCameraCode = useEffectEvent(acceptCode);

  useEffect(() => {
    active.current = true;
    const deactivate = () => {
      active.current = false;
      validation.current?.abort();
    };
    const video = videoRef.current;
    if (!navigator.mediaDevices?.getUserMedia || !video) {
      setCamera("unavailable");
      return deactivate;
    }
    let closed = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let lastCode = "";
    const stop = () => {
      clearInterval(timer);
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    };

    async function start(preview: HTMLVideoElement) {
      try {
        const { default: decode } = await import("jsqr");
        if (closed) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
        if (closed) { stop(); return; }
        preview.srcObject = stream;
        await preview.play();
        if (closed) return;
        const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("No se pudo leer la imagen");
        setCamera("live");
        timer = setInterval(() => {
          if (accepted.current || validation.current || !preview.videoWidth || !preview.videoHeight || preview.readyState < 2) return;
          const frame = readFrame(context, preview, preview.videoWidth, preview.videoHeight);
          const code = decode(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data;
          if (code && code !== lastCode) {
            lastCode = code;
            void acceptCameraCode(code);
          }
        }, 180);
      } catch {
        stop();
        if (!closed) setCamera("unavailable");
      }
    }

    void start(video);
    return () => {
      deactivate();
      closed = true;
      stop();
    };
  }, []);

  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setError("La foto debe pesar como máximo 15 MB.");
      return;
    }
    setReadingPhoto(true);
    setError("");
    const url = URL.createObjectURL(file);
    try {
      const picture = new Image();
      picture.src = url;
      const [{ default: decode }] = await Promise.all([import("jsqr"), picture.decode()]);
      if (!active.current || accepted.current) return;
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("No se pudo leer la foto");
      const frame = readFrame(context, picture, picture.naturalWidth, picture.naturalHeight);
      const code = decode(frame.data, frame.width, frame.height)?.data;
      if (code) await acceptCode(code);
      else setError("No encontramos un QR en la foto. Prueba con una imagen más cercana.");
    } catch {
      if (active.current) setError("No se pudo leer la foto. Elige otra imagen del QR.");
    } finally {
      URL.revokeObjectURL(url);
      if (active.current) setReadingPhoto(false);
    }
  }

  return (
    <div className="qr-scanner">
      <p role="status">{camera === "starting" ? "Abriendo la cámara…" : camera === "live"
        ? "Apunta al código QR impreso de tu mesa."
        : "La cámara no está disponible aquí. Puedes usar una foto del QR o escanearlo con la Cámara del celular."}</p>
      <video ref={videoRef} className="qr-preview" aria-label="Vista previa de la cámara" hidden={camera !== "live"} autoPlay muted playsInline />
      <label>Foto del QR<input type="file" accept="image/*" disabled={readingPhoto || validating} onChange={e => void readPhoto(e)} /></label>
      {camera === "unavailable" && <label>Tomar foto del QR<input type="file" accept="image/*" capture="environment" disabled={readingPhoto || validating} onChange={e => void readPhoto(e)} /></label>}
      {readingPhoto && <p role="status">Leyendo la foto…</p>}
      {validating && <p role="status">Comprobando la mesa…</p>}
      {error && <p role="alert" className="error-banner">{error}</p>}
    </div>
  );
}
