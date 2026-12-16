import { test, expect, type Page } from "@playwright/test";

/**
 * Pedidos del usuario (2026-12-08):
 * - al crear o editar algo aparece un aviso de resultado (antes no se sabía si se había creado);
 * - las categorías y las mesas se ven en una lista y se pueden editar;
 * - las acciones de cada fila viven en el menú «⋮», usable con teclado.
 * Con REVISION_DIR guarda capturas para revisión visual.
 */
const shots = process.env.REVISION_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

async function login(page: Page) {
  await page.goto("/panel");
  await page.getByLabel("Correo", { exact: true }).fill("admin@restaurante.test");
  await page.getByLabel("Contraseña", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pedidos", exact: true })).toBeVisible();
}

test("categorías: crear avisa, se listan, se editan desde «⋮» y filtran la carta", async ({ page }) => {
  const name = `Postres ${Date.now().toString(36)}`;
  await login(page);
  await page.getByRole("button", { name: "Carta", exact: true }).click();

  await page.getByRole("button", { name: "Agregar categoría", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Nueva categoría" });
  await create.getByLabel("Nombre").fill(name);
  await create.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.locator(".toast").filter({ hasText: `Categoría «${name}» creada.` })).toBeVisible();
  await shot(page, "carta-aviso");

  // Repetida (sin distinguir mayúsculas): el error se ve aunque la ventana siga abierta.
  await page.getByRole("button", { name: "Agregar categoría", exact: true }).click();
  await page.getByRole("dialog", { name: "Nueva categoría" }).getByLabel("Nombre").fill(name.toUpperCase());
  await page.getByRole("dialog", { name: "Nueva categoría" }).getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.locator(".toast-error").filter({ hasText: "Ya existe la categoría" })).toBeVisible();
  await page.keyboard.press("Escape");

  const categories = page.getByRole("table", { name: "Categorías de la carta" });
  const row = categories.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Activa");
  await shot(page, "carta-categorias");

  // Menú «⋮» con teclado: Enter abre y enfoca la primera acción; ↓ baja; Esc cierra y devuelve el foco.
  const trigger = row.getByRole("button", { name: `Acciones de ${name}` });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: `Acciones de ${name}` });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Editar" })).toBeFocused();
  // «Ver sus platos» está desactivada (categoría vacía) y se salta; la nueva categoría es la última, así que sigue «Subir».
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Subir en la carta" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Ocultar de la carta" })).toBeFocused();
  await shot(page, "carta-menu");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("menuitem", { name: "Editar" }).click();
  const edit = page.getByRole("dialog", { name: `Editar «${name}»` });
  await edit.getByLabel("Nombre").fill(`${name} caseros`);
  await edit.getByRole("button", { name: "Guardar categoría" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Categoría actualizada." })).toBeVisible();
  await expect(categories.getByRole("row").filter({ hasText: `${name} caseros` })).toBeVisible();

  // Filtro de la tabla de platos por categoría (la nueva no tiene platos).
  await page.getByLabel("Filtrar por categoría").selectOption({ label: `${name} caseros (0)` });
  await expect(page.getByText("Ningún plato coincide con el filtro.")).toBeVisible();
});

test("mesas: crear avisa, lista con «⋮», editar datos y renovar QR con confirmación", async ({ page }) => {
  const name = `T${Date.now().toString(36).slice(-5)}`;
  await login(page);
  await page.getByRole("button", { name: "Mesas y QR", exact: true }).click();

  await page.getByRole("button", { name: "Agregar una mesa", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Nueva mesa" });
  await create.getByLabel("Nombre o número").fill(name);
  await create.getByLabel("Asientos").fill("2");
  await create.getByRole("button", { name: "Agregar mesa y generar QR" }).click();
  await expect(page.locator(".toast").filter({ hasText: `Mesa ${name} creada con su QR.` })).toBeVisible();

  await page.getByRole("button", { name: "Lista", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Libre");
  await shot(page, "mesas-lista");

  await row.getByRole("button", { name: `Acciones de la mesa ${name}` }).click();
  await shot(page, "mesas-menu");
  await page.getByRole("menuitem", { name: "Editar datos de la mesa" }).click();
  const edit = page.getByRole("dialog", { name: `Editar la mesa ${name}` });
  await edit.getByLabel("Asientos").fill("6");
  // La zona se elige entre las registradas en Gestión (la semilla crea Jardín y Terraza); ya no se escribe.
  await edit.getByLabel("Zona").selectOption("Terraza");
  await edit.getByRole("button", { name: "Guardar mesa" }).click();
  await expect(page.locator(".toast").filter({ hasText: `Mesa ${name} actualizada.` })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Terraza");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("6");

  // Acción que invalida algo: pide confirmación y «Cancelar» no cambia nada.
  await page.getByRole("row").filter({ hasText: name }).getByRole("button", { name: `Acciones de la mesa ${name}` }).click();
  await page.getByRole("menuitem", { name: "Renovar QR" }).click();
  const confirm = page.getByRole("dialog", { name: `¿Renovar el QR de la mesa ${name}?` });
  await expect(confirm).toBeVisible();
  await shot(page, "mesas-confirmar");
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirm).toBeHidden();

  // Vista de salón: la acción principal a la vista y el resto en «⋮».
  await page.getByRole("button", { name: "Salón", exact: true }).click();
  await page.locator(".mesa-tile").filter({ hasText: `Mesa ${name}` }).click();
  const detail = page.getByRole("complementary", { name: `Mesa ${name}` });
  await expect(detail.getByRole("button", { name: "Abrir atención" })).toBeVisible();
  await expect(detail.getByText("6 asientos")).toBeVisible();
  await shot(page, "mesas-salon");
});

// Pedido del usuario (2026-12-16): cada dato se edita en un solo lugar. El personal (alta, rol, PIN, desactivar)
// vive en Usuarios; Gestión → Configuración ya no tiene «Personal» ni «PIN del personal».
test("usuarios: alta del personal y cambio de PIN desde la misma sección", async ({ page }) => {
  const name = `Personal ${Date.now().toString(36)}`;
  await login(page);
  await page.getByRole("button", { name: "Usuarios", exact: true }).click();

  await page.getByRole("button", { name: "Dar de alta personal", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Nueva cuenta del personal" });
  await create.getByLabel("Nombre").fill(name);
  await create.getByLabel("Correo").fill(`${name.replace(" ", "-").toLowerCase()}@restaurante.test`);
  await create.getByLabel("Contraseña inicial").fill(`Prueba-${Date.now()}`);
  await create.getByLabel("Rol").selectOption("WAITER");
  await create.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.locator(".toast").filter({ hasText: `Cuenta de ${name} creada.` })).toBeVisible();

  await page.getByRole("searchbox", { name: "Buscar por nombre o correo" }).fill(name);
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Mozo");
  await row.getByRole("button", { name: `Acciones de ${name}` }).click();
  await page.getByRole("menuitem", { name: "Cambiar PIN" }).click();
  const pin = page.getByRole("dialog", { name: `PIN de ${name}` });
  await pin.getByLabel("PIN de 4 a 6 dígitos").fill("482915");
  await pin.getByRole("button", { name: "Guardar PIN" }).click();
  await expect(page.locator(".toast").filter({ hasText: `PIN de ${name} actualizado.` })).toBeVisible();

  await page.getByRole("button", { name: "Gestión del restaurante", exact: true }).click();
  await page.getByRole("button", { name: "Configuración", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Series de comprobantes" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "PIN del personal" })).toHaveCount(0);
});

test("selector con el diseño del panel", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Carta", exact: true }).click();
  const select = page.getByLabel("Filtrar por categoría");
  await expect(select).toHaveCSS("height", "36px");
  await select.click();
  await shot(page, "selector-abierto");
  await page.keyboard.press("Escape");
});

test("catálogo avanzado: tabla paginada; ficha y combos se editan en panel lateral desde «⋮»", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Gestión del restaurante", exact: true }).click();
  await page.getByRole("button", { name: "Catálogo avanzado", exact: true }).click();
  const table = page.getByRole("table", { name: "Productos del catálogo avanzado" });
  await page.getByPlaceholder("Buscar producto o categoría").fill("Caldo verde");
  await expect(table.getByRole("row")).toHaveCount(2); // cabecera + el producto buscado

  // Ficha: panel lateral; guardar sin cambios confirma con el aviso y cierra el panel.
  await table.getByRole("button", { name: "Acciones de Caldo verde" }).click();
  await page.getByRole("menuitem", { name: "Editar ficha" }).click();
  const ficha = page.getByRole("dialog", { name: "Ficha de «Caldo verde»" });
  await expect(ficha.getByLabel("Preparación estimada (minutos)")).toBeVisible();
  await ficha.getByRole("button", { name: "Guardar ficha del producto" }).click();
  await expect(page.locator(".toast").filter({ hasText: "Cambios guardados." })).toBeVisible();
  await expect(ficha).toBeHidden();

  // Opciones y combos: otro panel lateral, se cierra con «Cancelar» sin guardar.
  await table.getByRole("button", { name: "Acciones de Caldo verde" }).click();
  await page.getByRole("menuitem", { name: "Opciones y combos" }).click();
  const combos = page.getByRole("dialog", { name: "Opciones y combos de «Caldo verde»" });
  await expect(combos.getByRole("button", { name: "Añadir grupo" })).toBeVisible();
  await combos.getByRole("button", { name: "Cancelar" }).click();
  await expect(combos).toBeHidden();
});
