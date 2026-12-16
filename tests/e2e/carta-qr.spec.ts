import { expect, test, type APIRequestContext } from "@playwright/test";
import QRCode from "qrcode";

async function prepareTable(request: APIRequestContext, origin: string) {
  const headers = { Origin: origin };
  const login = await request.post("/api/v1/auth/login", {
    headers, data: { email: "admin@restaurante.test", password: process.env.SEED_PASSWORD }
  });
  expect(login.ok()).toBe(true);
  const created = await request.post("/api/v1/tables", {
    headers, data: { name: `QR ${Date.now()}`, zone: "Pruebas", seats: 4 }
  });
  expect(created.status()).toBe(201);
  const table = await created.json() as { id: string; name: string; qrToken: string };
  expect((await request.post(`/api/v1/tables/${table.id}/open`, { headers, data: {} })).status()).toBe(201);
  return `${origin}/carta?mesa=${table.qrToken}`;
}

test("agregar primero y escanear después conserva cantidades e indicaciones", async ({ page, request, baseURL }) => {
  const url = await prepareTable(request, baseURL!);
  const code = await QRCode.toDataURL(url, { width: 420 });
  await page.addInitScript(dataUrl => {
    const root = window as Window & { testCamera?: { started: number; stopped: number } };
    root.testCamera = { started: 0, stopped: 0 };
    navigator.mediaDevices.getUserMedia = async () => {
      root.testCamera!.started++;
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 420;
      canvas.height = 420;
      const stream = canvas.captureStream();
      const track = stream.getVideoTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { root.testCamera!.stopped++; stop(); };
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      return stream;
    };
  }, code);

  const response = await page.goto("/carta");
  expect(response?.headers()["permissions-policy"]).toContain("camera=(self)");
  await page.getByRole("button", { name: "Agregar Caldo verde", exact: true }).click();
  const cart = page.getByRole("complementary", { name: "Tu pedido" });
  await cart.getByRole("button", { name: "Sumar uno de Caldo verde" }).click();
  await cart.getByRole("button", { name: "Añadir indicación" }).click();
  await cart.getByLabel("Indicación para Caldo verde").fill("Sin picante");
  await cart.getByRole("button", { name: "Escanear QR de la mesa" }).click();
  await page.waitForURL(url);
  await expect.poll(() => page.evaluate(() => (window as Window & { testCamera?: unknown }).testCamera))
    .toMatchObject({ started: 1, stopped: 1 });
  await expect(cart.getByLabel("Indicación para Caldo verde")).toHaveValue("Sin picante");
  await expect(cart.locator(".stepper span")).toHaveText("2");
  await page.reload();
  await expect(cart.locator(".stepper span")).toHaveText("2");
  await cart.getByRole("button", { name: "Revisar pedido" }).click();
  await cart.getByRole("button", { name: "Enviar al mozo" }).click();
  await expect(page.getByRole("heading", { name: "Por confirmar", exact: true })).toBeVisible();
});

test("escanea primero desde una foto si se deniega la cámara y luego envía el pedido", async ({ page, request, baseURL }) => {
  const url = await prepareTable(request, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Permiso denegado", "NotAllowedError"); };
  });
  await page.goto("/carta");
  await page.getByRole("button", { name: "Escanear QR de la mesa" }).click();
  const scanner = page.getByRole("dialog", { name: "Escanear QR de la mesa" });
  await expect(scanner.getByText(/La cámara no está disponible/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const input = scanner.getByLabel("Foto del QR", { exact: true });
  await input.setInputFiles({
    name: "otro-qr.png", mimeType: "image/png",
    buffer: await QRCode.toBuffer("https://example.com/carta?mesa=0000000000000000", { width: 420 })
  });
  await expect(scanner.getByRole("alert")).toContainText("El código no corresponde a una mesa");
  await input.setInputFiles({
    name: "mesa-desconocida.png", mimeType: "image/png",
    buffer: await QRCode.toBuffer(`${baseURL}/carta?mesa=mesa_inexistente_1234`, { width: 420 })
  });
  await expect(scanner.getByRole("alert")).toContainText("El código no pertenece a una mesa disponible");
  await expect(scanner).toBeVisible();
  await input.setInputFiles({ name: "qr-mesa.png", mimeType: "image/png", buffer: await QRCode.toBuffer(url, { width: 420 }) });
  await page.waitForURL(url);
  await page.getByRole("button", { name: "Agregar Caldo verde", exact: true }).click();
  const cart = page.getByRole("complementary", { name: "Tu pedido" });
  await cart.getByRole("button", { name: "Revisar pedido" }).click();
  await cart.getByRole("button", { name: "Enviar al mozo" }).click();
  await expect(page.getByRole("heading", { name: "Por confirmar", exact: true })).toBeVisible();
});

test("al volver al QR se suman los platos iguales y se conserva el borrador con otra indicación", async ({ page, request, baseURL }) => {
  const url = await prepareTable(request, baseURL!);
  const cart = page.getByRole("complementary", { name: "Tu pedido" });
  const add = page.getByRole("button", { name: "Agregar Caldo verde", exact: true });

  await page.goto(url);
  await add.click();
  await page.goto("/carta");
  await add.click();
  await page.goto(url);
  await expect(cart.locator(".stepper span")).toHaveText("2");
  await page.reload();
  await expect(cart.locator(".stepper span")).toHaveText("2");

  await page.goto("/carta");
  await add.click();
  await cart.getByRole("button", { name: "Añadir indicación" }).click();
  await cart.getByLabel("Indicación para Caldo verde").fill("Sin picante");
  await page.goto(url);
  await expect(cart.locator(".stepper span")).toHaveText("2");
  await page.getByRole("link", { name: "Ver borrador de la carta" }).click();
  await expect(cart.getByLabel("Indicación para Caldo verde")).toHaveValue("Sin picante");
});
