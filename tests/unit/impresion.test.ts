import { describe, expect, it } from "vitest";
import { columns, pair, printable, renderDocument, renderTest, STRONG, wrap } from "../../apps/web/src/modules/impresion/render";
import { isLocalPrinterHost } from "../../apps/web/src/modules/impresion/network";

/** Ancho visible de una línea: el agente quita el «## » antes de imprimir. */
const visible = (line: string) => (line.startsWith(STRONG) ? line.slice(STRONG.length) : line).length;

describe("texto para impresora térmica", () => {
  it("usa 32 columnas en papel de 58 mm y 48 en 80 mm", () => {
    expect(columns(58)).toBe(32);
    expect(columns(80)).toBe(48);
  });

  it("conserva tildes y ñ, y reemplaza lo que la impresora no puede imprimir", () => {
    expect(printable("Ají de gallina — señor “Ñuñez”…")).toBe('Ají de gallina - señor "Ñuñez"...');
    expect(printable("8/12/26, 3:40 p. m.")).toBe("8/12/26, 3:40 p. m.");
    expect(printable("Chicha 🍹 morada\u0007")).toBe("Chicha morada");
  });

  it("parte en líneas sin cortar palabras ni pasarse del ancho", () => {
    const lines = wrap("Caldo verde con papas nativas y quesillo de Cajamarca bien caliente", 20, "  ");
    expect(lines.every(l => l.length <= 20)).toBe(true);
    expect(lines.slice(1).every(l => l.startsWith("  "))).toBe(true);
    expect(lines.join(" ").replace(/ +/g, " ")).toBe("Caldo verde con papas nativas y quesillo de Cajamarca bien caliente");
    expect(wrap("A".repeat(50), 20).every(l => l.length <= 20)).toBe(true);
  });

  it("alinea el importe a la derecha", () => {
    expect(pair("2 x Humitas", "S/ 24.00", 32)).toEqual(["2 x Humitas" + " ".repeat(32 - 11 - 8) + "S/ 24.00"]);
    const long = pair("1 x Cuy chactado con papas doradas y ensalada", "S/ 120.00", 32);
    expect(long.every(l => l.length <= 32)).toBe(true);
    expect(long[long.length - 1].endsWith("S/ 120.00")).toBe(true);
  });

  const base = {
    width: 58 as const, business: { name: "La Posada Cajamarquina", ruc: "20123456789", address: "Jr. Principal 123" },
    heading: "Pedido #12 · comanda 2", table: "Terraza 4", when: "8/12/26, 3:40 p. m.", guestName: "Ana",
    items: [{ quantity: 2, name: "Humitas de la casa", amount: "24.00", modifiers: ["Extra queso"], notes: "sin ají" }, { quantity: 1, name: "Chicha morada", amount: "7.00" }]
  };

  it("la comanda lleva estación, mesa y platos, sin importes ni datos de caja", () => {
    const text = renderDocument({ ...base, kind: "comanda", station: "Cocina" });
    expect(text).toContain(`${STRONG}COMANDA - COCINA`);
    expect(text).toContain(`${STRONG}Mesa Terraza 4`);
    expect(text).toContain("2 x Humitas de la casa");
    expect(text).toContain("+ Extra queso");
    expect(text).toContain("* sin ají");
    expect(text).not.toContain("S/");
    expect(text).not.toContain("20123456789");
    expect(text.split("\n").every(l => visible(l) <= 32)).toBe(true);
  });

  it("la precuenta suma, muestra saldo y aclara que no es comprobante", () => {
    const text = renderDocument({ ...base, width: 80, kind: "ticket", total: "31.00", payments: [{ method: "Efectivo", amount: "31.00" }], due: "0.00" });
    const lines = text.split("\n");
    expect(lines.every(l => visible(l) <= 48)).toBe(true);
    expect(lines).toContain(`${STRONG}TICKET INTERNO`);
    expect(lines.find(l => l.startsWith(`${STRONG}TOTAL`))?.endsWith("S/ 31.00")).toBe(true);
    expect(text).toContain("RUC 20123456789");
    expect(text.replace(/\n/g, " ")).toContain("No es boleta ni factura electrónica.");
    expect(lines.find(l => l.startsWith("Saldo"))?.endsWith("S/ 0.00")).toBe(true);
  });

  it("la hoja de prueba trae una regla del ancho exacto", () => {
    const lines = renderTest({ name: "Cocina", width: 58 }, "8/12/26").split("\n");
    expect(lines).toContain("12345678901234567890123456789012");
  });
});

describe("IP de la impresora", () => {
  it("acepta solo direcciones de la red del local", () => {
    for (const ok of ["192.168.1.50", "10.0.0.20", "172.16.5.9", "172.31.255.1", "127.0.0.1"]) expect(isLocalPrinterHost(ok)).toBe(true);
    for (const bad of ["8.8.8.8", "172.32.0.1", "192.169.1.1", "impresora.local", "192.168.1", "192.168.1.300", "http://192.168.1.5", ""]) expect(isLocalPrinterHost(bad)).toBe(false);
  });
});
