import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@restaurant/database";
import { lookupDocument, maskDocument } from "@/modules/caja/document-lookup";
import { integrationStatus } from "@/modules/caja/documents";
import { expectStatus, user } from "./helpers";

// Servidor local que responde como Decolecta (https://decolecta.gitbook.io/docs): no se llama a internet.
const calls: { url: string; auth?: string }[] = [];
const server = createServer((req, res) => {
  calls.push({ url: req.url ?? "", auth: req.headers.authorization });
  const url = new URL(req.url ?? "", "http://local");
  const reply = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== "Bearer clave-de-prueba") return reply(401, { error: "Unauthorized" });
  const numero = url.searchParams.get("numero");
  if (url.pathname === "/v1/reniec/dni" && numero === "46027897")
    return reply(200, { first_name: "ROXANA  KARINA", first_last_name: "DELGADO", second_last_name: "HUAMANI", full_name: "DELGADO HUAMANI ROXANA KARINA", document_number: "46027897" });
  if (url.pathname === "/v1/sunat/ruc" && numero === "20100066603")
    return reply(200, { razon_social: "CLIENTE DE PRUEBA S.A.C.", numero_documento: "20100066603", estado: "ACTIVO", condicion: "HABIDO", direccion: "JR. PRUEBA NRO 123 ", distrito: "CAJAMARCA" });
  if (numero === "55555555") return reply(500, { error: "caído" });
  return url.pathname === "/v1/sunat/ruc" ? reply(422, { message: "ruc no valido" }) : reply(400, { error: "Invalid request" });
});

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("DOCUMENT_LOOKUP_PROVIDER", "decolecta");
  vi.stubEnv("DOCUMENT_LOOKUP_TOKEN", "clave-de-prueba");
  vi.stubEnv("DOCUMENT_LOOKUP_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("REDIS_CACHE_URL", ""); // sin caché: cada consulta llega al servidor de prueba
});
afterAll(async () => { vi.unstubAllEnvs(); server.close(); await db.$disconnect(); });

it("DNI y RUC se consultan con el token y dan el nombre y los datos de SUNAT", async () => {
  const cashier = await user("CASHIER");
  expect(integrationStatus().lookup).toBe(true);
  expect(await lookupDocument("DNI", "46027897", cashier)).toEqual({ kind: "DNI", number: "46027897", name: "ROXANA KARINA DELGADO HUAMANI" });
  expect(calls.at(-1)).toEqual({ url: "/v1/reniec/dni?numero=46027897", auth: "Bearer clave-de-prueba" });
  expect(await lookupDocument("RUC", "20100066603", cashier)).toEqual({ kind: "RUC", number: "20100066603", name: "CLIENTE DE PRUEBA S.A.C.", address: "JR. PRUEBA NRO 123", status: "ACTIVO", condition: "HABIDO" });
  // La auditoría guarda el número enmascarado, nunca completo.
  const audit = await db.auditLog.findMany({ where: { actorId: cashier.id, action: "document.lookup" }, orderBy: { createdAt: "asc" } });
  expect(audit.map(a => a.resource)).toEqual([`DNI ${maskDocument("46027897")}`, `RUC ${maskDocument("20100066603")}`]);
  expect(JSON.stringify(audit)).not.toContain("46027897");
});

it("no gasta consultas con números inválidos y distingue «no existe» de «servicio caído»", async () => {
  const cashier = await user("CASHIER");
  const before = calls.length;
  await expectStatus(lookupDocument("DNI", "1234567", cashier), 422);
  await expectStatus(lookupDocument("RUC", "20100066604", cashier), 422); // dígito verificador errado
  expect(calls.length).toBe(before);
  await expectStatus(lookupDocument("DNI", "12345678", cashier), 404);
  await expectStatus(lookupDocument("RUC", "20601030013", cashier), 404);
  await expectStatus(lookupDocument("DNI", "55555555", cashier), 503);
  vi.stubEnv("DOCUMENT_LOOKUP_TOKEN", "otra");
  await expectStatus(lookupDocument("DNI", "46027897", cashier), 503); // token inválido: no disponible, no «no existe»
  vi.stubEnv("DOCUMENT_LOOKUP_TOKEN", "clave-de-prueba");
});

it("solo caja y administración consultan; sin configurar, no hay consulta", async () => {
  await expectStatus(lookupDocument("DNI", "46027897", await user("WAITER")), 403);
  // Basta el token: el proveedor vacío equivale a Decolecta.
  vi.stubEnv("DOCUMENT_LOOKUP_PROVIDER", "");
  expect(integrationStatus().lookup).toBe(true);
  await expect(lookupDocument("DNI", "46027897", await user("ADMIN"))).resolves.toMatchObject({ kind: "DNI" });
  vi.stubEnv("DOCUMENT_LOOKUP_PROVIDER", "otro");
  expect(integrationStatus().lookup).toBe(false);
  vi.stubEnv("DOCUMENT_LOOKUP_PROVIDER", "decolecta");
  // Sin token no hay consulta: el nombre se escribe a mano.
  vi.stubEnv("DOCUMENT_LOOKUP_TOKEN", "");
  expect(integrationStatus().lookup).toBe(false);
  await expectStatus(lookupDocument("DNI", "46027897", await user("ADMIN")), 503);
  vi.stubEnv("DOCUMENT_LOOKUP_TOKEN", "clave-de-prueba");
});
