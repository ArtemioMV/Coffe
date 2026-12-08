import { describe, expect, it } from "vitest";
import { ADJUSTABLE_AREAS, ROLE_AREAS, allowedAreas, roleRestrictionsInput } from "../../packages/contracts/src/permissions";
import { homeContentInput, slideInput } from "../../packages/contracts/src/home";

const none = roleRestrictionsInput.parse({});

describe("permisos por rol", () => {
  it("sin restricciones cada rol ve sus secciones de siempre, en el mismo orden", () => {
    expect(allowedAreas("CASHIER", none)).toEqual(["cash", "orders", "tables", "reports", "profile"]);
    expect(allowedAreas("ADMIN", none)).toEqual([...ROLE_AREAS.ADMIN]);
  });

  it("quitar solo resta y nunca deja al rol sin su sección principal ni su perfil", () => {
    const restricted = roleRestrictionsInput.parse({ SUPERVISOR: ["cash", "inventory", "reports", "operations"] });
    expect(allowedAreas("SUPERVISOR", restricted)).toEqual(["orders", "tables", "profile"]);
    expect(() => roleRestrictionsInput.parse({ CASHIER: ["cash"] })).toThrow();
    expect(() => roleRestrictionsInput.parse({ WAITER: ["tables"] })).not.toThrow(); // clave ajena: se descarta
    expect(allowedAreas("WAITER", roleRestrictionsInput.parse({ WAITER: ["tables"] }))).toEqual([...ROLE_AREAS.WAITER]);
  });

  it("lo que se puede quitar está dentro de lo que el rol ya tiene, y nunca es su primera sección ni el perfil", () => {
    for (const [role, areas] of Object.entries(ADJUSTABLE_AREAS)) {
      const own = ROLE_AREAS[role as keyof typeof ROLE_AREAS];
      for (const area of areas) {
        expect(own).toContain(area);
        expect(area).not.toBe(own[0]);
        expect(area).not.toBe("profile");
      }
    }
  });
});

describe("contenido de la portada", () => {
  const slide = { id: "a", tone: "verde", eyebrow: "Hola", title: "Título", text: "Texto", action: { label: "Ver", href: "/carta" }, visual: { kind: "emblem" } };

  it("los enlaces solo llevan a páginas del propio sitio", () => {
    expect(slideInput.parse(slide).secondary).toBeNull();
    for (const href of ["https://otro.example", "//otro.example", "javascript:alert(1)", "carta"]) {
      expect(slideInput.safeParse({ ...slide, action: { label: "Ver", href } }).success).toBe(false);
    }
    expect(slideInput.safeParse({ ...slide, action: { label: "Ver", href: "/#ubicanos" } }).success).toBe(true);
  });

  it("horario y medios de pago vacíos por omisión, y solo medios de pago conocidos", () => {
    const base = { slides: [slide], experiencesTitle: "Experiencia" };
    const parsed = homeContentInput.parse(base);
    expect(parsed.hours).toEqual([]);
    expect(parsed.paymentMethods).toEqual([]);
    expect(homeContentInput.safeParse({ ...base, paymentMethods: ["BITCOIN"] }).success).toBe(false);
    expect(homeContentInput.safeParse({ ...base, slides: [] }).success).toBe(false);
  });

  it("una nota escrita lleva entre 1 y 5 renglones", () => {
    const note = (lines: string[]) => slideInput.safeParse({ ...slide, visual: { kind: "note", style: "nota", title: "Nota", lines } }).success;
    expect(note(["Uno"])).toBe(true);
    expect(note([])).toBe(false);
    expect(note(["1", "2", "3", "4", "5", "6"])).toBe(false);
  });
});
