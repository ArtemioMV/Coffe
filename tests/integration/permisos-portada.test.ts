import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@restaurant/database";
import { defaultHomeContent } from "@/modules/inicio/home-content";
import { expectStatus, product, user } from "./helpers";

// La sesión real (fila en Session) y la cookie simulada: next/headers solo existe dentro de una petición de Next.js.
let token = "";
vi.doMock("next/headers", () => ({ cookies: async () => ({ get: () => (token ? { value: token } : undefined) }), headers: async () => new Headers() }));
const { issueSession } = await import("@/modules/identidad/service");
const permissions = await import("@/modules/identidad/permissions");
const home = await import("@/modules/inicio/home-content");
const api = await import("@/app/api/v1/[...path]/route");
const operations = await import("@/app/api/v1/operations/[...path]/route");

beforeAll(() => { vi.stubEnv("REDIS_CACHE_URL", ""); });
afterAll(async () => {
  // Deja los permisos completos para las demás pruebas.
  const current = await permissions.roleRestrictions();
  await permissions.saveRoleRestrictions({ version: current.version, data: {} }, await user("ADMIN"));
  vi.unstubAllEnvs();
  await db.$disconnect();
});

async function signIn(role: "ADMIN" | "SUPERVISOR" | "KITCHEN" | "CASHIER" | "WAITER") {
  const person = await user(role);
  token = (await issueSession(db, person.id)).token;
  return person;
}
/** Llama a la ruta real, como lo haría el navegador. */
async function call(path: string, method = "GET") {
  const parts = path.split("/");
  const scoped = parts[0] === "operations";
  const handler = scoped ? operations.GET : api.GET;
  const request = new Request(`http://localhost/api/v1/${path}`, { method });
  return (await handler(request, { params: Promise.resolve({ path: scoped ? parts.slice(1) : parts }) })).status;
}
async function restrict(data: Record<string, string[]>) {
  const current = await permissions.roleRestrictions();
  return permissions.saveRoleRestrictions({ version: current.version, data }, await user("ADMIN"));
}

describe("permisos por rol", () => {
  it("quitar una sección la bloquea en el servidor (no solo en el menú) y devolverla la habilita", async () => {
    await restrict({});
    await signIn("KITCHEN");
    expect(await call("inventory")).toBe(200);

    await restrict({ KITCHEN: ["inventory"] });
    expect(await call("inventory")).toBe(403);
    expect(await call("orders")).toBe(200); // lo demás de cocina sigue igual

    const supervisor = await signIn("SUPERVISOR");
    expect(await call("operations/metadata")).toBe(200);
    await restrict({ SUPERVISOR: ["operations", "reports"] });
    expect(await call("operations/metadata")).toBe(403);
    expect(await call("operations/reports")).toBe(403);
    expect(await permissions.withAreas({ ...supervisor, name: "", email: "", points: 0 })).toMatchObject({ areas: ["orders", "cash", "tables", "inventory", "profile"] });

    await restrict({});
    expect(await call("operations/metadata")).toBe(200);
  });

  it("administración no se puede restringir; solo ella guarda y la versión evita pisar cambios ajenos", async () => {
    // ADMIN no está en el esquema: la clave se descarta y administración sigue viendo todo.
    await restrict({ ADMIN: ["reports"] });
    expect(await permissions.areasFor("ADMIN")).toContain("reports");
    // Las secciones fijas (pedidos, perfil) no se aceptan en la lista de quitadas.
    await expect(restrict({ KITCHEN: ["orders"] })).rejects.toThrow();
    await expectStatus(permissions.saveRoleRestrictions({ version: 0, data: {} }, await user("SUPERVISOR")), 403);
    const current = await permissions.roleRestrictions();
    await expectStatus(permissions.saveRoleRestrictions({ version: current.version + 7, data: {} }, await user("ADMIN")), 409);
    await signIn("ADMIN");
    expect(await call("operations/metadata")).toBe(200);
  });

  it("asigna cada ruta exclusiva a su sección y deja libres las compartidas", () => {
    expect(permissions.apiArea("api", ["reports"])).toBe("reports");
    expect(permissions.apiArea("api", ["orders", "x", "payments"])).toBe("cash");
    expect(permissions.apiArea("api", ["orders"])).toBeNull();
    expect(permissions.apiArea("api", ["tables"])).toBeNull();
    expect(permissions.apiArea("operations", ["finance"])).toBe("cash");
    expect(permissions.apiArea("operations", ["count"])).toBe("inventory");
    expect(permissions.apiArea("operations", ["purchases", "x", "receive"])).toBe("operations");
    expect(permissions.apiArea("operations", ["stations"])).toBeNull();
  });
});

describe("portada editable", () => {
  it("sin nada guardado muestra el contenido de siempre; al guardar cambia y valida la foto del plato", async () => {
    const admin = await user("ADMIN");
    const before = await home.homeAdminData();
    if (before.version === 0) expect((await home.homeContent()).slides.map(s => s.id)).toEqual(defaultHomeContent.slides.map(s => s.id));

    const dish = await product();
    const photoSlide = { ...defaultHomeContent.slides[0]!, id: "plato", visual: { kind: "photo" as const, productId: dish.id, alt: "Caldo verde servido" } };
    // Un plato sin foto no puede ir en la portada.
    await expectStatus(home.saveHomeContent({ version: before.version, data: { ...defaultHomeContent, slides: [photoSlide] } }, admin), 422);

    await db.product.update({ where: { id: dish.id }, data: { imageUrl: `/api/v1/product-photos/${dish.id}` } });
    const saved = await home.saveHomeContent({ version: before.version, data: { ...defaultHomeContent, slides: [photoSlide], hours: ["Martes a domingo: 9:00 a 18:00"], paymentMethods: ["EFECTIVO", "YAPE"] } }, admin);
    expect(saved.version).toBe(before.version + 1);

    const shown = await home.homeContent();
    expect(shown.slides).toHaveLength(1);
    expect(shown.slides[0]!.visual).toEqual({ kind: "image", src: `/api/v1/product-photos/${dish.id}`, alt: "Caldo verde servido", photo: true });
    expect(shown.hours).toEqual(["Martes a domingo: 9:00 a 18:00"]);

    // Si el plato se retira, la diapositiva vuelve al emblema en vez de mostrar una imagen rota.
    await db.product.update({ where: { id: dish.id }, data: { active: false } });
    expect((await home.homeContent()).slides[0]!.visual).toMatchObject({ kind: "image", photo: false });

    expect(await db.auditLog.count({ where: { actorId: admin.id, action: "home.save" } })).toBe(1);
    await home.saveHomeContent({ version: saved.version, data: defaultHomeContent }, admin);
  });

  it("rechaza enlaces fuera del sitio, versiones viejas y a quien no es administración", async () => {
    const admin = await user("ADMIN");
    const { version } = await home.homeAdminData();
    const external = { ...defaultHomeContent.slides[0]!, action: { label: "Ir", href: "https://otro-sitio.example" } };
    await expectStatus(home.saveHomeContent({ version, data: { ...defaultHomeContent, slides: [external] } }, admin), 422);
    await expectStatus(home.saveHomeContent({ version: version + 3, data: defaultHomeContent }, admin), 409);
    await expectStatus(home.saveHomeContent({ version, data: defaultHomeContent }, await user("CASHIER")), 403);
  });
});
