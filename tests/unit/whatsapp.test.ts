import { describe, expect, it } from "vitest";
import { whatsappNumber } from "../../apps/web/src/lib/env";
import { settingsInput } from "../../packages/contracts/src/settings";

describe("número de WhatsApp del local", () => {
  it("acepta formatos habituales y devuelve solo dígitos con código de país", () => {
    expect(whatsappNumber("+51 987 654 321")).toBe("51987654321");
    expect(whatsappNumber("51-987-654-321")).toBe("51987654321");
    expect(whatsappNumber("(51) 987654321")).toBe("51987654321");
  });

  it("completa un celular peruano de 9 dígitos con 51", () => {
    expect(whatsappNumber("987654321")).toBe("51987654321");
  });

  it("vacío o inválido no muestra el botón", () => {
    expect(whatsappNumber("")).toBe("");
    expect(whatsappNumber("abc")).toBe("");
    expect(whatsappNumber("12345")).toBe("");
    expect(whatsappNumber("1234567890123456")).toBe("");
  });

  it("la configuración del panel valida el campo y lo deja vacío por defecto", () => {
    expect(settingsInput.parse({}).whatsapp).toBe("");
    expect(settingsInput.parse({ whatsapp: "+51 987 654 321" }).whatsapp).toBe("+51 987 654 321");
    expect(settingsInput.safeParse({ whatsapp: "llámame" }).success).toBe(false);
  });
});
