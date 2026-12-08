import { describe, expect, it } from "vitest";
import { chimeKind } from "../../apps/web/src/lib/notice-sound";

// Títulos tal como los escriben los servicios y el worker: cada tipo de aviso suena distinto.
describe("tono de cada aviso", () => {
  it("plato listo suena como «listo»", () => {
    expect(chimeKind("Mesa 4: Caldo verde listo para recoger")).toBe("ready");
  });
  it("lo que no puede esperar suena urgente", () => {
    for (const title of [
      "Mesa 4: Caldo verde sigue listo para recoger",
      "Mesa 2: solicita al mozo",
      "Mesa 2: solicita la cuenta",
      "Stock bajo mínimo",
      "Libro de Reclamaciones: la hoja #3 vence en 2 día(s) hábil(es)",
      "Falló la impresión en Cocina"
    ]) expect(chimeKind(title), title).toBe("alert");
  });
  it("el resto suena como aviso normal", () => {
    for (const title of ["Pedido #12: comanda nueva", "Mesa 1: pedido #12 por confirmar", "Canje de puntos aplicado a la cuenta", "Turno de caja abierto"])
      expect(chimeKind(title), title).toBe("new");
  });
});
