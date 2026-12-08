import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo, type Server } from "node:net";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

/** Impresora térmica falsa: guarda lo que recibe por TCP, como una de red en el puerto 9100. */
function fakePrinter() {
  const received: Buffer[] = [];
  const server: Server = createServer(socket => {
    const chunks: Buffer[] = [];
    socket.on("data", chunk => chunks.push(chunk));
    socket.on("end", () => received.push(Buffer.concat(chunks)));
  });
  return new Promise<{ server: Server; port: number; text: () => string }>(done => server.listen(0, "127.0.0.1", () => done({
    server, port: (server.address() as AddressInfo).port, text: () => received.map(b => b.toString("latin1")).join("\n")
  })));
}

test("administración registra una impresora y el agente del local imprime la comanda al confirmar", async ({ page, baseURL }) => {
  const headers = { Origin: baseURL! };
  const printer = await fakePrinter();
  const name = `Cocina E2E ${Date.now()}`;
  let agent: ChildProcess | undefined;
  try {
    expect((await page.request.post("/api/v1/auth/login", { headers, data: { email: "admin@restaurante.test", password: process.env.SEED_PASSWORD } })).status()).toBe(200);
    await page.goto("/panel?vista=operations");
    await page.getByRole("button", { name: "Impresoras", exact: true }).click();
    // Primera visita: `next dev` compila la ruta en frío y puede pasar de los 5 s por omisión.
    await expect(page.getByRole("heading", { name: "Agente de impresión" })).toBeVisible({ timeout: 30000 });

    await page.getByRole("button", { name: "Agregar impresora" }).click();
    const form = page.getByRole("dialog", { name: "Nueva impresora" });
    await form.getByLabel("Nombre").fill(name);
    await form.getByLabel("IP local").fill("127.0.0.1");
    await form.getByLabel("Puerto").fill(String(printer.port));
    await form.getByRole("group", { name: "Comandas de las estaciones" }).getByLabel("Cocina").check();
    await form.getByLabel("Precuenta").check();
    await form.getByRole("button", { name: "Agregar impresora" }).click();
    await expect(page.locator(".toast")).toContainText("Cambios guardados.");
    await expect(page.getByText(name)).toBeVisible();

    // Clave del agente: se muestra una sola vez, lista para pegar en .env.agente.
    const generate = page.getByRole("button", { name: /^Generar clave/ });
    const rotating = (await generate.textContent())?.includes("nueva");
    await generate.click();
    if (rotating) await page.getByRole("dialog", { name: "¿Generar una clave nueva?" }).getByRole("button", { name: "Generar clave nueva" }).click();
    const config = await page.locator(".code-block").textContent();
    const token = (config ?? "").split("\n").find(line => line.startsWith("PRINT_AGENT_TOKEN"))?.split("=")[1];
    expect(config).toContain(`PRINT_AGENT_SERVER=${new URL(baseURL!).origin}`);
    expect(token?.length).toBeGreaterThanOrEqual(40);
    await page.keyboard.press("Escape");

    agent = spawn(process.execPath, [resolve("scripts/print-agent.mjs")], { env: { ...process.env, PRINT_AGENT_SERVER: baseURL!, PRINT_AGENT_TOKEN: token! }, stdio: "ignore" });

    // Pedido tomado por el personal: nace confirmado y su comanda sale sola en la impresora de Cocina.
    const tableResult = await page.request.post("/api/v1/tables", { headers, data: { name: `Imp-${Date.now()}`, zone: "Pruebas", seats: 2 } });
    expect(tableResult.status()).toBe(201);
    const table = await tableResult.json();
    expect((await page.request.post(`/api/v1/tables/${table.id}/open`, { headers, data: {} })).status()).toBe(201);
    const { categories } = await (await page.request.get("/api/v1/menu")).json();
    const product = categories.flatMap((c: { products: { available: boolean; station: string; name: string }[] }) => c.products)
      .find((p: { available: boolean; station: string }) => p.available && p.station === "KITCHEN");
    const created = await page.request.post("/api/v1/orders", { headers: { ...headers, "Idempotency-Key": crypto.randomUUID() }, data: {
      tableToken: table.qrToken, items: [{ productId: product.id, expectedPrice: product.price, quantity: 2 }]
    } });
    expect(created.status()).toBe(201);
    const { order } = await created.json();

    await expect.poll(printer.text, { timeout: 30000 }).toContain(`Mesa ${table.name}`);
    const ticket = printer.text();
    expect(ticket).toContain("COMANDA - COCINA");
    expect(ticket).toContain(`Pedido #${order.number}`);
    expect(ticket.startsWith("\x1b@")).toBe(true); // ESC @: inicio ESC/POS
    expect(ticket).toContain("\x1dV\x01"); // corte de papel

    // La precuenta pedida desde el ticket también sale por la impresora asignada.
    await page.goto(`/panel/ticket/${order.id}?tipo=precuenta`);
    await page.getByRole("button", { name: "Enviar a la impresora" }).click();
    await expect.poll(printer.text, { timeout: 30000 }).toContain("PRECUENTA");

    await page.goto("/panel?vista=operations");
    await page.getByRole("button", { name: "Impresoras", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Conectado" })).toBeVisible();
    const jobs = page.getByRole("table", { name: "Trabajos de impresión" });
    await expect(jobs.getByRole("row").filter({ hasText: name }).filter({ hasText: "Impreso" })).toHaveCount(2);
  } finally {
    // Limpieza sin aserciones: deja la impresora desactivada para no encolar trabajos de otras pruebas.
    agent?.kill();
    printer.server.close();
    const data = await (await page.request.get("/api/v1/operations/printers")).json().catch(() => null);
    const saved = data?.printers?.find((p: { name: string }) => p.name === name);
    if (saved) await page.request.post("/api/v1/operations/printers", { headers: { ...headers, "Idempotency-Key": crypto.randomUUID() }, data: { ...saved, active: false } });
  }
});
