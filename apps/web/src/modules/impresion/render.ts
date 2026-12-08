/**
 * Texto de impresión para impresoras térmicas ESC/POS (sin dependencias: se prueba en unitarias).
 * - Columnas según el papel: 58 mm = 32 caracteres, 80 mm = 48 (fuente A).
 * - Una línea que empieza con `## ` sale en negrita y doble alto (el agente del local la interpreta; el doble alto no
 *   cambia el número de columnas).
 * - Solo caracteres que la impresora puede imprimir con la página de códigos Windows-1252: tildes, ñ, ¿ ¡ sí;
 *   guiones largos, comillas tipográficas y emojis se reemplazan.
 */
export type PaperWidth = 58 | 80;
export type PrintKind = "comanda" | "precuenta" | "ticket" | "prueba";

export const STRONG = "## ";
export const columns = (width: PaperWidth) => (width === 58 ? 32 : 48);

const replacements: Record<string, string> = { "—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", " ": " ", " ": " ", " ": " " };
/** Deja el texto en caracteres imprimibles (Windows-1252 sin controles). */
export function printable(text: string) {
  return text
    .replace(/[—–‘’“”…   ]/g, c => replacements[c] ?? " ")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[^ -ÿ]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Parte un texto en líneas de `cols` caracteres sin cortar palabras (salvo una palabra más larga que la línea). */
export function wrap(text: string, cols: number, indent = ""): string[] {
  const words = printable(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const prefix = lines.length ? indent : "";
    const candidate = line ? `${line} ${word}` : `${prefix}${word}`;
    if (candidate.length <= cols) { line = candidate; continue; }
    if (line) lines.push(line);
    let rest = `${lines.length ? indent : ""}${word}`;
    while (rest.length > cols) { lines.push(rest.slice(0, cols)); rest = `${indent}${rest.slice(cols)}`; }
    line = rest;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Texto a la izquierda e importe a la derecha; si no cabe, el importe va alineado en la línea siguiente. */
export function pair(left: string, right: string, cols: number): string[] {
  const value = printable(right);
  const lines = wrap(left, cols, "  ");
  const last = lines[lines.length - 1];
  if (last.length + 1 + value.length <= cols) lines[lines.length - 1] = last + " ".repeat(cols - last.length - value.length) + value;
  else lines.push(" ".repeat(Math.max(0, cols - value.length)) + value);
  return lines;
}

const money = (amount: string) => `S/ ${amount}`;
const rule = (cols: number) => "-".repeat(cols);
const strong = (lines: string[]) => lines.map(line => STRONG + line);

export type PrintItem = { quantity: number; name: string; amount?: string; notes?: string; modifiers?: string[] };
export type PrintDocument = {
  kind: PrintKind;
  width: PaperWidth;
  business: { name: string; ruc?: string; address?: string };
  /** «Pedido #12» o «Pedido #12 · comanda 2». */
  heading: string;
  table: string;
  /** Fecha y hora ya en hora de Lima. */
  when: string;
  guestName?: string;
  /** Comanda: estación que la recibe («Cocina», «Barra»). */
  station?: string;
  items: PrintItem[];
  notes?: string;
  total?: string;
  payments?: { method: string; amount: string }[];
  due?: string;
};

const titles: Record<PrintKind, string> = { comanda: "COMANDA", precuenta: "PRECUENTA", ticket: "TICKET INTERNO", prueba: "PRUEBA DE IMPRESION" };

/** Arma el texto completo de una comanda, precuenta o ticket interno. */
export function renderDocument(doc: PrintDocument): string {
  const cols = columns(doc.width);
  const out: string[] = [];
  const comanda = doc.kind === "comanda";
  if (comanda) {
    out.push(...strong(wrap(`${titles.comanda}${doc.station ? ` - ${doc.station.toLocaleUpperCase("es")}` : ""}`, cols)));
    out.push(...strong(wrap(`Mesa ${doc.table}`, cols)));
    out.push(...wrap(doc.heading, cols), ...wrap(`${doc.when}${doc.guestName ? ` - ${doc.guestName}` : ""}`, cols), rule(cols));
  } else {
    out.push(...strong(wrap(doc.business.name, cols)));
    if (doc.business.ruc) out.push(...wrap(`RUC ${doc.business.ruc}`, cols));
    if (doc.business.address) out.push(...wrap(doc.business.address, cols));
    out.push(rule(cols), ...strong(wrap(titles[doc.kind], cols)));
    out.push(...wrap(`${doc.heading} - Mesa ${doc.table}`, cols), ...wrap(`${doc.when}${doc.guestName ? ` - ${doc.guestName}` : ""}`, cols), rule(cols));
  }
  for (const item of doc.items) {
    const label = `${item.quantity} x ${item.name}`;
    out.push(...(comanda || !item.amount ? wrap(label, cols, "    ") : pair(label, money(item.amount), cols)));
    for (const option of item.modifiers ?? []) out.push(...wrap(`  + ${option}`, cols, "    "));
    if (item.notes) out.push(...wrap(`  * ${item.notes}`, cols, "    "));
  }
  out.push(rule(cols));
  if (doc.notes) out.push(...wrap(`Nota: ${doc.notes}`, cols), rule(cols));
  if (!comanda) {
    if (doc.total !== undefined) out.push(...strong(pair("TOTAL", money(doc.total), cols)));
    for (const payment of doc.payments ?? []) out.push(...pair(payment.method, money(payment.amount), cols));
    if (doc.due !== undefined) out.push(...pair("Saldo", money(doc.due), cols));
    out.push(rule(cols), ...wrap("Documento de control interno. No es boleta ni factura electrónica.", cols), "", ...wrap("¡Gracias por compartir nuestra mesa!", cols));
  }
  return out.join("\n");
}

/** Hoja de prueba: muestra el ancho real (regla de columnas), tildes y la negrita. */
export function renderTest(printer: { name: string; width: PaperWidth }, when: string) {
  const cols = columns(printer.width);
  const ruler = Array.from({ length: cols }, (_, i) => String((i + 1) % 10)).join("");
  return [
    ...strong(wrap(titles.prueba, cols)),
    ...wrap(`Impresora: ${printer.name}`, cols),
    ...wrap(`Papel de ${printer.width} mm - ${cols} columnas`, cols),
    ...wrap(when, cols),
    rule(cols),
    ruler,
    "Tildes: á é í ó ú ñ Ñ ¿ ¡",
    rule(cols),
    ...wrap("Si la regla de números entra completa en una sola línea, el ancho está bien configurado.", cols)
  ].join("\n");
}

/** Fecha y hora de Lima en formato corto, solo con caracteres imprimibles. */
export const limaDateTime = (date: Date) => printable(date.toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" }));
