---
name: diseno-campestre
description: Identidad visual campestre cajamarquina del restaurante y reglas de interfaz (paleta, tipografía, texturas textiles, componentes Tailwind/shadcn, accesibilidad WCAG 2.2 AA, pantallas de carta, checkout, mesero, cocina, caja y libro). Úsala al crear o revisar cualquier pantalla, componente de packages/ui, estilos, tokens de color o textos de interfaz.
---

# Diseño campestre cajamarquino

Fuente: `docs/DISENO.md`. Componentes compartidos en `packages/ui` (hoy solo `button.tsx` con `cva` + `tailwind-merge`); app en `apps/web` con Tailwind CSS 4.

## Concepto

Hospitalidad viva y festiva de casa de campo en Cajamarca («¡Aquishito es pue!»): gastronomía regional auténtica, alegría de compartir, tradición viva, leña y carbón, texturas textiles andinas coloridas y calidez humana. **Fondo limpio y luminoso; superficies blancas bien elevadas; detalles vibrantes en carmín festivo, oro andino y verde valle.**

## Tokens de color (definidos en `apps/web/src/app/theme.css`)

| Token | Hex | Uso |
|---|---|---|
| `--cream` | `#FAF7F2` | Fondo público cálido, limpio y luminoso (patrón sutil) |
| `--paper` | `#FFFFFF` | Tarjetas, formularios y paneles elevados |
| `--carmine` | `#9E1C24` | Color principal de marca (carmín festivo cajamarquino) |
| `--gold` | `#F59E0B` | Acento solar y destacados («Aquishito es pue») |
| `--green` | `#15803D` | Verde valle andino para barra, frescura y confirmaciones |
| `--ink` | `#1C1917` | Texto principal de alto contraste y legibilidad |
| `--muted` | `#78716C` | Textos secundarios y descripciones |
| `--line` | `#E7DFD5` | Bordes suaves de separación |
| `--red` | `#B91C1C` | Errores y alertas críticas |

Paleta propuesta: verificar contraste real de cada combinación (objetivo WCAG 2.2 AA: 4.5:1 texto normal, 3:1 texto grande y componentes). Los estados siempre llevan texto o icono además del color.

## Tipografía

**Estilo decidido por el usuario (2026-11-19): sobrio y compacto.** Base 15 px; `h1` ≤ 2.4rem, `h2` 1.3rem, `h3` 1.05rem; títulos en serif sin negrita. Sin degradados, fondos de puntos, halos, píldoras decorativas, etiquetas flotantes, barras de acento (bordes laterales o superiores gruesos de color; un estado se marca con texto, insignia o contorno de 1 px) ni animaciones; sin estilos inline visuales; sin `<br />` en texto corrido; no inventar horarios, platos ni técnicas. Reglas completas en «Reglas de interfaz» de `AGENTS.md`. Acordeones: `<details className="surface">` con `summary` a todo el ancho y chevron a la derecha (ya definido en `globals.css`).

**Dónde va cada estilo:** base, formularios, panel e impresión en `globals.css`; cabecera y pie en `app/styles/sitio.css`; portada y carrusel en `inicio.css`; carta en `carta.css`; mesas en `mesas.css`. Componentes pequeños por responsabilidad (ver `modules/catalogo/`: hook `use-cart`, `product-row`, `order-panel`…); un archivo de vista no debe pasar de unas 300 líneas. Mesas: tablero con sillas y acciones con `className="capsule"`. Sonido del panel: un solo botón campana / campana tachada.

Serif editorial en títulos públicos + sans serif legible en cuerpo y paneles; máximo dos familias, con caracteres españoles (ñ, tildes, ¿¡) y licencia verificada; servir localmente (`next/font/local` o `next/font/google` autoalojada). Sin manuscritas en precios, formularios ni comandas. Cifras con `tabular-nums` en importes y tablas.

## Texturas y fotografía

- Franja textil discreta en cabecera, pie y divisores; patrones ligeros en CSS/SVG. Trama de lino/lana de baja intensidad solo decorativa.
- Formularios, importes, tablas y comandas sobre superficie sólida. Nada de texto largo sobre fotos.
- Usar referencias reales de tejidos locales con procedencia/licencia; no atribuir motivos genéricos a una comunidad. No presentar imágenes generadas como fotos reales del local.
- Imágenes con `width/height` o espacio reservado, `loading="lazy"` en secundarias. Paneles de cocina sin dependencia de CDN externos.

## Componentes

Tokens compartidos de color, espacio, tipo, radios y foco sobre Tailwind/shadcn/ui. Personalizar: botones, tarjetas de plato, categorías, etiquetas, formularios, tablas, diálogos, hojas móviles (sheet) y avisos. Iconos Lucide solo con función (hamburguesa, cerrar, buscar, + / −, imprimir, chevron, estrellas, herramientas del panel). **Sin iconos de relleno**: nada de iconos en círculos o cuadritos de color, medallones, números «01», rombitos bajo títulos ni un icono delante de cada enlace o plato; la personalidad va en tipografía, voz y piezas propias (comanda o nota de papel del carrusel). Ver «Reglas de interfaz» en `AGENTS.md`. **No mezclar Bootstrap** (heredado del PHP) con el sistema nuevo en una pantalla migrada.

## Pantallas y prioridades

| Área | Debe mostrar |
|---|---|
| Inicio | Foto real, nombre, gastronomía, carta y ubicación |
| Carta (móvil primero) | Categorías, búsqueda, foto, descripción, disponibilidad, precio, «Agregar» |
| Carrito / confirmación | Resumen, modalidad, datos necesarios, observaciones, total y **una** confirmación |
| Seguimiento | Estados, fecha, detalle y ayuda |
| Mesero | Zonas/mesas, pedidos y bandeja fija de listos con acción |
| Cocina/barra | Tarjetas grandes por estación: mesa, edad del pedido, observaciones; sin textura detrás |
| Caja/admin | Filtros, montos alineados a la derecha, acciones claras y auditoría |
| Libro | Acceso visible, formulario comprensible, constancia y seguimiento privado |

Público: más textura y fotografía. Paneles: misma paleta, menos ornamento. Prototipar primero carta móvil, cocina y alerta de plato listo.

## Accesibilidad y estados (obligatorio)

- Controles táctiles ≥ 44 × 44 px; foco visible (`focus-visible:ring`); todo usable con teclado; etiquetas reales; errores junto al campo y resumen al enviar.
- Avisos en regiones `aria-live` sin interrumpir continuamente; respetar `prefers-reduced-motion`. Sonido/vibración/color siempre con texto.
- Diseñar estados: carga, vacío, error, agotado, sesión vencida, permiso denegado, desconexión y datos desactualizados.
- Checkout no muestra éxito antes de la confirmación del servidor. Cocina muestra última sincronización y pendientes aunque desaparezca el toast.

## Componentes del panel (usar siempre estos, no reinventar)

| Necesidad | Componente | Regla |
|---|---|---|
| Acciones de una fila, tarjeta o mesa | `ActionMenu` (`components/action-menu.tsx`) | A la vista solo la acción principal (Abrir atención, Tomar pedido, Liberar mesa, Cobrar en caja); el resto en «⋮». Etiqueta `Acciones de <nombre>`. Las destructivas llevan `danger: true` (van al final, en rojo, separadas). |
| Resultado de guardar, crear, borrar | `toast()` (`components/toast.tsx`) | Todo `run(tarea, "Mensaje.")` del panel ya avisa; nombra lo creado («Categoría «Postres» creada.»). `false` solo si la propia pantalla ya muestra el cambio. Éxito 4 s; errores 9 s, con `role="alert"`. Se ve encima de las ventanas modales. |
| Acción que borra, desactiva o invalida | `ConfirmDialog` | Título en pregunta, consecuencia en una frase, botón con el verbo («Desactivar mesa»), «Cancelar» al lado. |
| Motivo obligatorio (rechazar, anular, cancelar) | `ReasonDialog` | 5–300 caracteres. Nunca `prompt()` ni `confirm()` del navegador. |
| Desplegables | `Select` (`components/select.tsx`) o `<select>` | Mismo alto `--control-height`. En Chrome/Edge la lista abierta toma el estilo del panel (`appearance: base-select`, en `styles/controles.css`). |
| Lista de registros editables | `EntityList` o tabla + `ActionMenu` | Con `usePaged` + `Pagination`, estado de carga («Cargando…») y estado vacío con texto. |
| Bloque de una sección (Gestión) | `Block` (`modules/operacion/block.tsx`) | Título + botón que abre `PanelButton` con el formulario + lista o resumen. Nunca formularios sueltos uno tras otro ni formularios largos a la vista (Configuración y Redes muestran un resumen y se editan en el panel). |
| Tamaño del formulario | `PanelButton` / `SidePanel` | Tres tamaños, nada más: **`modal`** (448 px) para formularios cortos, hasta ~6 campos (alta de mesa, zona, proveedor, serie, reembolso); **lateral** (480 px, sin opción) para formularios largos (plato, diapositiva, configuración, redes); **`wide`** (704 px) para tablas o matrices (compra, receta, auditoría). Formularios largos agrupados con `<fieldset>` y `legend`. A la vista solo quedan los que son la pantalla misma (Mi perfil, matriz de permisos). |
| Avisos en vivo (SSE) | `toast(título, "notice", detalle)` | Un solo sistema de avisos: no crear otro flotante. Errores de acciones solo con `toast`; el banner `error-banner` queda para fallos de carga. |
| Filtros, buscador, cambio de vista y «Agregar…» de una sección | `.table-head` + `.table-filters` (`styles/controles.css`) | Título a la izquierda; todos los controles juntos en **una sola fila a la derecha**, en este orden: selector(es), buscador, cambio de vista, botón principal. Nunca un selector en otra fila debajo de los botones ni un botón suelto en medio. `Block` ya lo usa. Bajo 720 px pasan bajo el título a lo ancho. Los filtros de estado tipo pastilla (Todas / Libres…) van en su propia fila, debajo. |
| Navegación del panel en celular | Botón hamburguesa `.workspace-menu-toggle` | ≤ 820 px muestra la sección actual y abre `#panel-nav`; se cierra al elegir y con Esc. |

Lista de control antes de entregar una pantalla del panel:
- Cada acción tiene respuesta visible (aviso, cambio en la lista o error); nada «no hace nada».
- Errores del servidor en lenguaje del local, junto al campo o en aviso de error; el formulario conserva lo escrito.
- Botones deshabilitados solo mientras la solicitud está en curso (`busy`).
- Menús y ventanas usables con teclado: Enter abre, flechas recorren, Esc cierra y el foco vuelve al botón que los abrió.
- Cambiar rol, desactivar cuentas o renovar QR nunca ocurre con un solo clic: siempre ventana con confirmación.
- Cifras en tablas a la derecha (`td.numeric`).
- Sin saltos de diseño: lo que está arriba de la página no llega por streaming con `fallback={null}` ni se pide desde el navegador si puede venir del servidor; los textos que rotan reservan la altura del más largo. Sin `location.reload()`: reintentar solo los datos.
- Un editor con cambios sin guardar no se recarga con el `refresh` del panel (los avisos en vivo y el refresco silencioso lo disparan a cada rato y borraban lo marcado): cargar una vez y dejar que el 409 por versión avise si otra sesión cambió los datos.
- No mostrar lo que aún no existe: sin «Saldo» ni «Imprimir precuenta» mientras ninguna comanda esté confirmada; sin cuadro «elige una cuenta» si no hay cuentas.
- Tablas a 390 px: las columnas secundarias llevan `hide-narrow` y su dato se repite bajo el nombre con `<small className="show-narrow">`; la tabla va dentro de `.table-scroll`.
- Áreas táctiles: los puntos de un carrusel miden 44 × 44 px aunque el punto dibujado sea pequeño (`::after`).

Textos de la portada: salen de `HomeContent` (Panel → «Portada y redes»), no del código. Las páginas públicas no muestran horarios ni medios de pago que administración no haya escrito ahí.

## Lenguaje

Español de Perú, cercano y claro, en minúscula de oración («Agregar al pedido»). Moneda `S/ 12.50` con `money()`. Fechas en `America/Lima`. Términos del local: mesa, mozo/mesero, comanda, carta.

Para revisar una pantalla ya escrita, combinar con `web-design-guidelines`; para dirección estética general, `frontend-design`; para componentes, `shadcn`.
