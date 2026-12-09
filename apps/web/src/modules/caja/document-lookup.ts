import { z } from "zod";
import { db } from "@restaurant/database";
import { validDni, validRuc } from "@restaurant/contracts";
import { assert, HttpError } from "@/lib/http";
import { type Actor, requireRole, CASH_DESK } from "@/lib/actor";
import { cacheKey, cacheRead, cacheWrite } from "@/lib/cache";

/**
 * Consulta de DNI (RENIEC) y RUC (SUNAT) para llenar el receptor de boletas y facturas.
 * Proveedor: Decolecta, el mismo que usa SoftAgroX (basta `DOCUMENT_LOOKUP_TOKEN`; `DOCUMENT_LOOKUP_PROVIDER` vacío equivale a `decolecta`).
 * Documentación: https://decolecta.gitbook.io/docs (Authorization: Bearer; GET /v1/reniec/dni y /v1/sunat/ruc).
 *
 * - Solo el servidor llama al proveedor; el token nunca llega al navegador ni a los registros.
 * - El número se valida antes (DNI de 8 dígitos, RUC con dígito verificador) para no gastar consultas.
 * - Las respuestas se guardan en caché: el nombre de un DNI no cambia y el estado del RUC se actualiza a diario.
 * - Cada consulta queda en auditoría con el número enmascarado.
 */
export type DocumentKind = "DNI" | "RUC";
export type LookupResult =
  | { kind: "DNI"; number: string; name: string }
  | { kind: "RUC"; number: string; name: string; address: string; status: string; condition: string };

const DEFAULT_URL = "https://api.decolecta.com";
const TIMEOUT_MS = 6000;
/** Días en caché: el nombre de un DNI no cambia; el estado y la condición del RUC, sí (SUNAT los actualiza a diario). */
const FOUND_TTL = { DNI: 30 * 86400, RUC: 86400 } as const;
const NOT_FOUND_TTL = 3600;

const text = z.string().trim().catch("").transform(v => v.replace(/\s+/g, " "));
const dniBody = z.object({ first_name: text, first_last_name: text, second_last_name: text });
const rucBody = z.object({ razon_social: text, direccion: text, estado: text, condicion: text });

function config() {
  const token = process.env.DOCUMENT_LOOKUP_TOKEN?.trim();
  // Decolecta es el único proveedor: vacío equivale a «decolecta», así basta con pegar el token.
  const provider = process.env.DOCUMENT_LOOKUP_PROVIDER?.trim().toLowerCase() || "decolecta";
  if (provider !== "decolecta" || !token) return null;
  return { token, url: (process.env.DOCUMENT_LOOKUP_URL?.trim() || DEFAULT_URL).replace(/\/+$/, "") };
}

export const documentLookupEnabled = () => Boolean(config());

/** `*****912`: suficiente para reconocer la consulta en auditoría sin guardar el documento completo. */
export const maskDocument = (value: string) => `${"*".repeat(Math.max(value.length - 3, 0))}${value.slice(-3)}`;

const unavailable = () => new HttpError(503, "La consulta de DNI y RUC no responde ahora. Escribe los datos a mano.");

/** Llama al proveedor. `null` = el número no existe; error 503 = token inválido, límite del plan o caída. */
async function fetchProvider(kind: DocumentKind, number: string): Promise<LookupResult | null> {
  const settings = config();
  if (!settings) throw new HttpError(503, "La consulta de DNI y RUC no está configurada. Escribe los datos a mano.");
  const path = kind === "DNI" ? "/v1/reniec/dni" : "/v1/sunat/ruc";
  let response: Response;
  try {
    response = await fetch(`${settings.url}${path}?numero=${number}`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json", Authorization: `Bearer ${settings.token}` }
    });
  } catch { throw unavailable(); }
  // El formato ya se validó aquí: un 400/404/422 del proveedor significa que el número no está en su padrón.
  if ([400, 404, 422].includes(response.status)) return null;
  if (!response.ok) throw unavailable();
  const data: unknown = await response.json().catch(() => null);
  if (kind === "DNI") {
    const parsed = dniBody.safeParse(data);
    if (!parsed.success || !parsed.data.first_name || !parsed.data.first_last_name) return null;
    const { first_name, first_last_name, second_last_name } = parsed.data;
    return { kind, number, name: [first_name, first_last_name, second_last_name].filter(Boolean).join(" ") };
  }
  const parsed = rucBody.safeParse(data);
  if (!parsed.success || !parsed.data.razon_social) return null;
  const { razon_social, direccion, estado, condicion } = parsed.data;
  return { kind, number, name: razon_social, address: direccion, status: estado, condition: condicion };
}

export async function lookupDocument(kind: string, rawNumber: string, actor: Actor): Promise<LookupResult> {
  requireRole(actor, CASH_DESK);
  assert(kind === "DNI" || kind === "RUC", 404, "Ruta no encontrada");
  const number = rawNumber.trim();
  assert(kind === "DNI" ? validDni(number) : validRuc(number), 422, kind === "DNI" ? "El DNI tiene 8 dígitos." : "El RUC no es válido: revisa sus 11 dígitos.");

  const key = cacheKey("lookup", kind, number);
  let result = await cacheRead<LookupResult | { notFound: true }>(key);
  if (!result) {
    result = await fetchProvider(kind, number) ?? { notFound: true };
    await cacheWrite(key, result, "notFound" in result ? NOT_FOUND_TTL : FOUND_TTL[kind]);
  }
  await db.auditLog.create({ data: { actorId: actor.id, action: "document.lookup", resource: `${kind} ${maskDocument(number)}`, detail: { found: !("notFound" in result) } } });
  if ("notFound" in result) throw new HttpError(404, kind === "DNI" ? "No encontramos ese DNI en RENIEC. Escribe el nombre a mano." : "No encontramos ese RUC en SUNAT. Revisa el número.");
  return result;
}
