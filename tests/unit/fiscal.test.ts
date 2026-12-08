import { describe, expect, it } from "vitest";
import { BOLETA_ID_THRESHOLD_CENTS, customerProblem, validRuc } from "@restaurant/contracts";

describe("RUC", () => {
  it("acepta RUC con dígito verificador correcto (módulo 11)", () => {
    expect(validRuc("20100066603")).toBe(true);
    expect(validRuc("10123456781")).toBe(true);
  });
  it("rechaza dígito verificador, prefijo o longitud incorrectos", () => {
    expect(validRuc("20100066604")).toBe(false);
    expect(validRuc("30100066603")).toBe(false);
    expect(validRuc("2010006660")).toBe(false);
    expect(validRuc("")).toBe(false);
  });
});

describe("receptor del comprobante", () => {
  it("factura: exige RUC válido y razón social", () => {
    expect(customerProblem("FACTURA", "20100066603", "Empresa SAC", 1000)).toBeNull();
    expect(customerProblem("FACTURA", "20100066604", "Empresa SAC", 1000)).toMatch(/RUC/);
    expect(customerProblem("FACTURA", "20100066603", "", 1000)).toMatch(/razón social/);
  });
  it("boleta: documento opcional por debajo de S/ 700, pero si se da debe ser válido", () => {
    expect(customerProblem("BOLETA", "", "", BOLETA_ID_THRESHOLD_CENTS - 1)).toBeNull();
    expect(customerProblem("BOLETA", "12345678", "Ana Pérez", 5000)).toBeNull();
    expect(customerProblem("BOLETA", "1234", "", 5000)).toMatch(/DNI/);
  });
  it("boleta desde S/ 700: exige DNI (o CE) y nombre", () => {
    expect(customerProblem("BOLETA", "", "", BOLETA_ID_THRESHOLD_CENTS)).toMatch(/S\/ 700/);
    expect(customerProblem("BOLETA", "12345678", "", BOLETA_ID_THRESHOLD_CENTS)).toMatch(/nombre/);
    expect(customerProblem("BOLETA", "001234567", "John Smith", BOLETA_ID_THRESHOLD_CENTS)).toBeNull();
  });
  it("ticket interno: sin requisitos", () => {
    expect(customerProblem("TICKET", "", "", 999999)).toBeNull();
  });
});
