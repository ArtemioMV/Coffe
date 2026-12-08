/**
 * La impresora debe estar en la red del local: IPv4 privada (10.x, 172.16–31.x, 192.168.x) o el propio equipo del
 * agente (127.x). Así una configuración errada o maliciosa no convierte al agente en un puente hacia internet.
 * `scripts/print-agent.mjs` aplica la misma regla antes de conectarse.
 */
export function isLocalPrinterHost(host: string) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const [a, b, c, d] = match.slice(1).map(Number);
  if ([a, b, c, d].some(n => n > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
