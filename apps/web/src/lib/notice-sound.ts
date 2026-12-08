"use client";

/**
 * Sonido de los avisos del panel (cocina, mozos, caja y administración reciben el mismo canal).
 * Tonos de campana, con ataque corto y caída larga, pensados para oírse en un salón con ruido:
 * - «ready»: plato o pedido listo para recoger → tres notas que suben (y vibración en celulares).
 * - «alert»: llaman al mozo, piden la cuenta, reclamo, stock bajo o un fallo → tres toques iguales, urgentes.
 * - «new»: cualquier otro aviso (pedido nuevo, por confirmar…) → «din-don».
 * El navegador solo deja sonar audio después de un clic o una tecla: `unlockSound()` se llama en ese momento.
 */
export type ChimeKind = "ready" | "alert" | "new";

const PREFERENCE_KEY = "panel-sound";
const PLAYED_KEY = "panel-sound-played";
/** [frecuencia en Hz, inicio en segundos] de cada golpe de campana. */
const patterns: Record<ChimeKind, [number, number][]> = {
  ready: [[784, 0], [988, 0.16], [1319, 0.32]],
  alert: [[880, 0], [880, 0.2], [880, 0.4]],
  new: [[1319, 0], [1047, 0.24]]
};
const vibrations: Partial<Record<ChimeKind, number[]>> = { ready: [150, 80, 150], alert: [250, 100, 250] };

let context: AudioContext | null = null;

/**
 * Según el título del aviso (los escriben pedidos, cuentas, inventario y el worker):
 * el recordatorio «sigue listo para recoger» y las solicitudes de la mesa son urgentes; «listo para recoger», listo.
 */
export function chimeKind(title: string): ChimeKind {
  if (/sigue listo|solicita|reclamaci|vence|stock bajo|rechaz|fall[óo]/i.test(title)) return "alert";
  if (/\blist[oa]s?\b/i.test(title)) return "ready";
  return "new";
}

export const soundPreference = () => typeof localStorage !== "undefined" && localStorage.getItem(PREFERENCE_KEY) === "on";
export function saveSoundPreference(on: boolean) {
  try { if (on) localStorage.setItem(PREFERENCE_KEY, "on"); else localStorage.removeItem(PREFERENCE_KEY); } catch { /* modo privado */ }
}

/** Crea o reanuda el audio; debe llamarse dentro de un clic o una tecla. */
export async function unlockSound() {
  context ??= new AudioContext();
  if (context.state !== "running") await context.resume().catch(() => {});
  return context.state === "running";
}

/** Un golpe de campana: fundamental + parcial inarmónico (×2.76), como una campana pequeña. */
function strike(audio: AudioContext, output: AudioNode, frequency: number, start: number) {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.9, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
  gain.connect(output);
  for (const [ratio, level] of [[1, 1], [2.76, 0.35]] as const) {
    const oscillator = audio.createOscillator(), partial = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency * ratio;
    partial.gain.value = level;
    oscillator.connect(partial).connect(gain);
    oscillator.start(start);
    oscillator.stop(start + 0.95);
  }
}

export function playChime(kind: ChimeKind) {
  if (context?.state === "running") {
    const now = context.currentTime + 0.02;
    // El compresor sube el volumen percibido sin saturar cuando suenan varias notas juntas.
    const compressor = context.createDynamicsCompressor();
    const master = context.createGain();
    master.gain.value = 0.55;
    compressor.connect(master).connect(context.destination);
    for (const [frequency, offset] of patterns[kind]) strike(context, compressor, frequency, now + offset);
  }
  const pattern = vibrations[kind];
  if (pattern && "vibrate" in navigator) navigator.vibrate(pattern);
}

/**
 * Suena una sola vez por aviso aunque el panel esté abierto en varias pestañas: un candado del navegador
 * y una lista corta de avisos ya sonados (las últimas 50; antes quedaba una clave por aviso para siempre).
 */
export function playNoticeOnce(id: string, title: string) {
  const play = () => {
    let played: string[] = [];
    try { played = JSON.parse(localStorage.getItem(PLAYED_KEY) ?? "[]"); } catch { /* lista dañada: se rehace */ }
    if (played.includes(id)) return;
    try { localStorage.setItem(PLAYED_KEY, JSON.stringify([...played, id].slice(-50))); } catch { /* modo privado */ }
    playChime(chimeKind(title));
  };
  if (navigator.locks) void navigator.locks.request("restaurant-audio", play);
  else play();
}
