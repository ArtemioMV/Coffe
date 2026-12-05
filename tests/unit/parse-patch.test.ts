import { describe, expect, it } from "vitest";
import { parsePatch, productInput, tableInput } from "../../packages/contracts/src/index";

describe("parsePatch: una edición parcial no repone valores por defecto", () => {
  it("editar solo la descripción no reactiva ni vuelve disponible el plato ni borra sus datos", () => {
    const data = parsePatch(productInput, { description: "Nueva" });
    expect(data).toEqual({ description: "Nueva" });
    expect(data).not.toHaveProperty("available");
    expect(data).not.toHaveProperty("active");
    expect(data).not.toHaveProperty("imageUrl");
    expect(data).not.toHaveProperty("allergens");
  });

  it("conserva los valores explícitos, también false", () => {
    expect(parsePatch(productInput, { available: false, price: "12.50" })).toEqual({ available: false, price: "12.50" });
  });

  it("cambiar los asientos de una mesa desactivada no la reactiva", () => {
    expect(parsePatch(tableInput, { seats: 6 })).toEqual({ seats: 6 });
  });

  it("sigue validando lo enviado", () => {
    expect(() => parsePatch(productInput, { price: "abc" })).toThrow();
    expect(() => parsePatch(tableInput, { seats: 0 })).toThrow();
  });
});
