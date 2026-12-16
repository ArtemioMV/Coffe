# Restaurante campestre · Cajamarca

Instrucciones comunes para agentes de código (Codex, Claude Code y otros).
Sistema integral para un restaurante campestre: carta, pedidos por QR, mesas, cocina/barra, caja, puntos, Libro de Reclamaciones.
Idioma del producto y de la documentación: **español (Perú)**. Moneda PEN (`S/`), zona horaria `America/Lima`.

## Estado del repositorio

Monorepo npm workspaces, Node ≥ 22.12. La aplicación heredada PHP + MySQL (UKUMARI) **fue retirada** el 2026-11-19 (ver «Coordinación»).

- `apps/web`: Next.js 16 + React 19 + Tailwind 4. API en `src/app/api/v1/[...path]/route.ts`, SSE en `src/app/api/v1/events/route.ts`, lógica en `src/modules/*`. Lee también `apps/web/AGENTS.md` (reglas que genera `next dev`).
- `apps/worker`: BullMQ; despacha el outbox, envía correos (recuperación, constancias del libro) y recordatorios de recogida a 60/120 s.
- `packages/contracts` (Zod, dinero, máquina de estados), `packages/database` (Prisma 6.19.3, migraciones, semilla), `packages/ui`.
- `compose.yml`: pila completa (Nginx, web, worker, migrate, PostgreSQL 17, un Redis para caché y cola, backup); solo Nginx publica puerto. `compose.dev.yml`: abre PostgreSQL y Redis en 127.0.0.1 para `npm run dev`. `compose.tls.yml`: HTTPS. `Dockerfile`: imágenes `web` y `ops`. `infra/nginx/`: proxy.
- `design/marca/`: kit de marca (no se publica). `apps/web/public/brand/` solo lleva lo que la web carga.
- Pruebas: `tests/unit` (Vitest), `tests/integration` (Vitest + PostgreSQL embebido efímero), `tests/e2e` (Playwright).
- Documentación: mapa completo en `README.md`. Fuente de flujos: `docs/ARQUITECTURA_RESTAURANTE.md`; migraciones en `docs/DATOS.md`; arranque en `INSTALL.md`.
- Variables: `.env.example` es la plantilla única y **nunca lleva valores secretos** (el token real va solo en `.env`). `npm run env:setup` (con `-- --prune` para quitar obsoletas) mantiene `.env` alineado. Toda variable nueva se agrega primero a `.env.example` y, si la lee la web o el worker, también a su servicio en `compose.yml`; `npm run env:check` lo comprueba (también avisa de variables que ya nadie usa).

## Comandos

```powershell
npm run env:setup                                      # crea claves faltantes en .env sin mostrarlas
npm run stack:up                                       # pila completa tras Nginx → http://localhost:8080
npm run stack:down                                     # detiene la pila (conserva datos)
npm run infra:up                                       # solo PostgreSQL + Redis en 127.0.0.1, para desarrollar con npm run dev
npm run db:deploy; npm run db:seed                     # migraciones y semilla (modo infra:up)
npm run dev                                            # web en http://localhost:3000 (modo infra:up)
npm run worker                                         # worker de outbox (modo infra:up)
npm run typecheck                                      # tipos
npm test                                               # unitarias
npm run test:integration                               # servicios + PostgreSQL real (no necesita Docker)
npm run test:e2e                                       # Playwright sobre base efímera
```

## Reglas de oro

- Lógica de negocio en `apps/web/src/modules/*/service.ts`; las rutas solo autentican, validan con Zod y delegan.
- Precios y totales en servidor y en céntimos enteros (`cents`/`decimal`); nunca floats para dinero.
- Escrituras de negocio en `serial()` junto con historial, evento outbox (`event()`) y auditoría.
- Permisos por rol **y** por propiedad del recurso; los recursos ajenos responden 404.
- Nunca leer, imprimir ni commitear `.env`. Nunca `docker compose down -v`, `prisma migrate reset` ni `prisma db push` sobre datos que importen.
- Antes de decir que algo está terminado: `npm run typecheck`, `npm test` y `npm run test:integration`, mostrando la salida. Si tocaste variables, `npm run env:check`; antes de un commit, `npm run secrets:scan`.
- Puede haber otro agente trabajando en paralelo: vuelve a leer un archivo justo antes de editarlo y no reviertas cambios ajenos.
- **Nada de comandos enormes en la terminal (pedido del usuario).** El antivirus de Windows marca como amenaza los comandos muy largos con código incrustado: `node -e "…"`, `python -c`, heredocs de decenas de líneas, `powershell -EncodedCommand` o cadenas en base64. Para editar archivos usa la herramienta de edición. Si hace falta un script, guárdalo como archivo corto con nombre claro (`scripts/` si es del proyecto, `.cache/` si es temporal) y ejecútalo por su nombre. Mantén cada comando de terminal en una o pocas líneas legibles.

## Skills

Fuente única: `.agents/skills/` (índice en `.agents/skills/README.md`). Codex las lee de ahí.
`.claude/skills/` es una copia para Claude Code: **no la edites**; tras cambiar una skill ejecuta `npm run skills:sync`.

| Área | Skill |
|---|---|
| Pedidos, mesas, comandas | `pedidos-flujo` |
| Rutas de la API | `api-endpoint` |
| Dinero, pagos, puntos | `caja-pagos-puntos` |
| Avisos, SSE, worker | `notificaciones-tiempo-real` |
| Esquema y migraciones | `prisma-esquema-migraciones` |
| Libro, sugerencias, valoraciones | `atencion-consumidor` |
| Interfaz y estilos | `diseno-campestre` |
| Seguridad | `seguridad-revision` |
| Docker, `.env`, entorno local | `docker-operacion` |
| Pruebas | `pruebas-restaurante` |

Para cualquier bug, `systematic-debugging`; antes de declarar algo terminado, `verification-before-completion`.

## Reglas de interfaz (decididas por el usuario, obligatorias)

El usuario rechazó explícitamente el estilo recargado. Al tocar la web:

- **Sobrio y compacto.** Base 15 px; `h1` ≤ 2.4rem (portada incluida), `h2` 1.3rem, `h3` 1.05rem; títulos grandes en serif **sin negrita**. No subir tamaños.
- **Sin fondos decorativos.** Nada de degradados, fondos de puntos o texturas, halos, brillos, sombras grandes ni fondos de color en cabeceras de tarjeta. Fondos lisos: crema (`--cream`) y blanco (`--paper`). La única franja permitida es `.posada-weave` (6 px).
- **Sin barras de acento (pedido del usuario, 2026-12-15).** Nada de bordes laterales o superiores gruesos de color (`border-left: 3px`, `inset 3px 0 0`, `border-top: 4px`) en avisos, tarjetas, filas, pestañas activas, toasts ni notas. Bordes de 1 px; un estado se marca con texto, insignia o el contorno completo (`border-color`). Solo quedan el borde dorado de cabecera y pie y el subrayado de la página actual en el menú público.
- **Sin píldoras ni etiquetas decorativas** («A la leña», «100% ingredientes», «Plato bandera», etiquetas flotantes tipo «¡Aquishito es pue!», barras superiores de colores). Las insignias (`.badge`) solo para estados reales (pedido listo, agotado…). Los botones de acción pequeños de las mesas usan forma de cápsula (`.capsule`), pedido expreso del usuario: es un botón, no una etiqueta.
- **Sin iconos de relleno (pedido del usuario, 2026-11-25).** Nada de iconos dentro de círculos o cuadritos de color, medallones, números decorativos «01/02», rombitos bajo los títulos, ni un icono delante de cada enlace, plato o botón. La personalidad sale de la tipografía (serif, números de imprenta), la voz de los textos y piezas propias como la comanda o la nota de papel del carrusel. Solo se permiten iconos con función: menú hamburguesa, cerrar, buscar, + / − de cantidades, imprimir, chevron de acordeón, estrellas de reseña, la marca de WhatsApp y los iconos de herramientas del panel del personal.
- **Un solo tamaño de control (pedido del usuario, 2026-11-25).**
  - Botones, campos, selectores, filtros y pestañas miden `--control-height`: 36 px, 44 px en táctil.
  - Texto de controles y etiquetas: `--control-text` (14 px), mismo grosor en todas las etiquetas.
  - Casillas y opciones de 18 px.
  - Nunca fijar alturas ni tamaños de letra propios en un control. La prueba `tests/e2e/controles.spec.ts` falla si algo se sale.
- **Controles de una sección en una sola fila (pedido del usuario, 2026-12-16).** Título a la izquierda y, a la derecha y juntos, selector, buscador, cambio de vista y botón «Agregar…» (`.table-head` + `.table-filters`; `Block` ya lo hace). Nunca un selector en una fila debajo de los botones ni un botón suelto en medio de la cabecera.
- **Cada dato se edita en un solo lugar (pedido del usuario, 2026-12-16).** Antes de agregar un formulario, busca si ese dato ya se edita en otra pantalla; si es así, enlaza o explica dónde se cambia, no lo dupliques.
- **Sin acordeones para formularios ni listas largas (pedido del usuario, 2026-11-25).**
  - Formularios largos: botón que abre `SidePanel`/`PanelButton` (panel lateral; en celular sube desde abajo).
  - Formularios cortos y confirmaciones: `PanelButton modal` (ventana flotante).
  - Listas de registros editables: `EntityList`.
  - Toda lista que pueda crecer lleva `usePaged` + `Pagination` (`components/pagination.tsx`).
  - El acordeón solo queda para mostrar contenido secundario («Ver platos», textos legales).
- **Acciones en el menú «⋮» y aviso de resultado (pedido del usuario, 2026-12-08).**
  - A la vista solo la acción principal de cada fila o mesa; el resto va en `ActionMenu`.
  - Todo guardado avisa con `toast` (vía `run(tarea, "Mensaje.")`).
  - Lo destructivo pide `ConfirmDialog`; los motivos se piden con `ReasonDialog`, nunca con `prompt()`/`confirm()`.
  - Detalle en la skill `diseno-campestre`, sección «Componentes del panel».
- **Color con sentido.** Cabecera y pie en granate con borde dorado; el carrusel de portada usa fondos sólidos de la marca (granate, verde, dorado claro). Nada de color decorativo dentro de tarjetas, formularios o del panel.
- **Sin animaciones decorativas** (flotar, girar, pulsar). Solo transiciones cortas de color y el chevron del acordeón.
- **Sin estilos inline** (`style={{…}}`) para fuentes, colores, fondos, bordes o sombras: todo en `apps/web/src/app/globals.css` o en el archivo de su área en `app/styles/`, con las variables de `theme.css`. Inline solo para maquetación puntual (`display`, `gap`…).
- **Sin `<br />` para maquetar texto corrido**; dejar que el texto fluya. Solo en tickets y constancias (líneas de dirección).
- **No inventar datos del negocio** (horarios, platos, ingredientes, métodos de cocción, cumplimiento legal). Usar solo lo que está en la base de datos o en `docs/`; si falta, dejarlo fuera.
- Comprobar a 390 px que `document.documentElement.scrollWidth` no supere el ancho de la pantalla.

## Coordinación entre agentes

### 2026-12-16 · Claude Code: cada dato en un solo lugar y controles alineados

- **Edición duplicada retirada** (regla nueva en «Reglas de interfaz»):
  - **Platos:** Catálogo avanzado ya no edita nombre, precio, categoría, estación, foto, descripción ni disponibilidad (eso es de Carta). `saveAdvancedProduct` acepta solo minutos, alérgenos, características y visibilidad QR, con versión (409). Prueba `tests/integration/ficha-avanzada.test.ts`.
  - **Personal:** el alta y el PIN pasan a Usuarios («Dar de alta personal», «⋮ → Cambiar PIN», este último solo para personal activo que no es ADMIN). Gestión → «Configuración y personal» se llama ahora **«Configuración»**. La API sigue en `operations/staff` y `operations/staff/:id/pin`.
  - **Zonas:** se crean, renombran y desactivan solo en Gestión → Zonas. El formulario de mesa elige entre las zonas activas (`GET tables/zones`). El plano guarda solo posición y tipo: `saveTableLayout` ya no cambia la zona. El servidor rechaza con 422 asignar una mesa a una zona desactivada; un nombre nuevo que llegue por la API se registra como zona (`modules/mesas/zones.ts`). La semilla crea las zonas Jardín y Terraza y enlaza las mesas. Prueba `tests/integration/zonas-mesas.test.ts`.
  - **Stock:** corregir el saldo a mano se hace solo con «Conteo físico», que pasa de Gestión → Compras a Inventario (ADMIN y supervisión). El movimiento manual queda en «Entrada o merma» (sin «Ajuste» en la pantalla; la API aún lo acepta).
  - Revisado sin duplicados: categorías (solo Carta), recetas (solo Inventario), alta de insumos (solo Inventario), configuración vs. portada (campos distintos).
- **Controles alineados:** `.table-filters` (`styles/controles.css`) pone selector, buscador, cambio de vista y botón en una sola fila a la derecha del título, y bajo 720 px a lo ancho. Aplicado en Mesas (zona + Salón/Lista + «Agregar una mesa»), Carta (ya no se baja «Agregar plato»), Usuarios, Pedidos («Mostrar»), plano de mesas y todo `Block`. Se borraron `.filter-row`, `.mesas-overview` y `.mesa-zone-select`. Recorrido visual temporal de todas las pestañas (ADMIN, cocina, mozo) a 1440 y 390 px, ya borrado.
- **Pruebas:** E2E nuevo «usuarios: alta del personal y cambio de PIN» en `acciones-menu.spec`; `acciones-menu` elige la zona con `selectOption`; `controles.spec` y `qa-panel.spec` usan la pestaña «Configuración».
- **Verificación:** `typecheck` OK; 397 unitarias; 120 de integración; E2E 39/39.
- **Árbol compartido:** el commit lleva solo estos cambios. Quedan sin confirmar, de otro agente en curso: avisos (`toast.tsx`, `use-run.ts`), turno de caja, carta pública, acceso, seguimiento, libro, `confirmaciones.spec.ts` y la parte de avisos de `controles.css`.

### 2026-12-15 (2) · Claude Code: auditoría de tablas, acordeones, formularios y barras de acento

- **Barras de acento retiradas** (regla nueva en «Reglas de interfaz»): avisos `.info-banner`/`.table-banner`, pestaña activa del panel, puntos del cliente, notas de cocina, KPI, turno de caja, cuenta elegida en Caja (ahora contorno), plato en el pedido, comandas de cocina (la atrasada lleva contorno rojo), mesas, toasts (borde completo del color del tipo), frase del carrusel, nota «comanda», panel de WhatsApp, menú móvil y rondas de la mesa. Borrado `.textil-divider` (sin uso) y los modificadores que solo coloreaban esas barras.
- **Paginación:** Reportes (filas por dimensión, reposición, turnos y alertas) y alertas de Diagnóstico, con nombres legibles (`alertLabels` en `reportes/panel.tsx`). Tablas sin paginar a propósito, por tamaño acotado: diapositivas (máx. 6), series, medios de pago, estados de pedido, consumo de una cuenta e historial reciente de mesa (5).
- **Formularios sueltos pasados a paneles:** «Catálogo avanzado» era un formulario largo en la página; ahora es una tabla paginada con buscador y «⋮ → Editar ficha / Opciones y combos» en panel lateral. «Mi perfil» muestra un resumen y cambia nombre y contraseña en ventanas flotantes. «Permisos por rol» muestra un resumen por rol y se edita en panel lateral (lo marcado sin guardar se conserva al cerrar y recargar).
- **Se quedan en la página a propósito:** formularios públicos (ingreso, carta, Libro, sugerencias, seguimiento) y, en Caja, el cobro y la emisión de comprobante dentro del detalle de la cuenta elegida (son el contenido de ese detalle).
- **Acordeones:** solo «Ver platos» y los textos legales de reseñas; ninguno envuelve formularios ni listas.
- **Pruebas:** `perfil.spec` y `portada-permisos.spec` siguen el flujo con ventanas; nueva prueba de Catálogo avanzado en `acciones-menu.spec`. Verificación: `typecheck` OK; 397 unitarias; 115 de integración; E2E 35/35.

### 2026-12-15 · Claude Code: revisión del pulido de pantallas de otro agente, puertos de desarrollo y categorías

- **Puertos de desarrollo** (`d6212ce`): Windows reserva rangos dinámicos (hoy 56295–56394) y `infra:up` no podía publicar Redis en 56379. Ahora PostgreSQL 35432 y Redis 36379, por debajo de 49152. Un `.env` antiguo se migra con `npm run env:setup -- --update-dev-ports` (respalda y no muestra valores).
- **Carta** (`856e04d`): la tabla «Categorías» va primero, con cuántas hay y cuántas se ven, su botón «Agregar categoría» y paginación (12); bajo «Platos y bebidas» se ve el total y los disponibles.
- **Pulido de pantallas sin firmar en el árbol** (revisado y aprobado): fuera animaciones decorativas (`livePulse`, `stepPulse`, degradado del seguimiento, salto de `.kpi-chip`); columnas secundarias `hide-narrow`/`show-narrow` en inventario, mesas, compras, documentos, libro, portada y auditoría; cifras alineadas (`numeric`); `toast` en insumos, movimientos, receta, corrección de pedido y respuesta del libro; estilos que faltaban (`edit-line`, `split-items`, `icon-button`, `recipe-row`); `Run` único de `lib/client`; impresoras en panel lateral; casillas de `OperationForm` al lado de su texto.
- **Buscadores:** `.search-field` (la caja con borde) mide `--control-height`; el `input` de dentro, sin borde, mide 2 px menos. `controles.spec` y `caja.spec` miden ahora la caja visible, no el campo interno.
- **Verificación:** `typecheck` OK; 397 unitarias; 115 de integración; E2E 34/34; `secrets:scan` (árbol e historial) sin hallazgos; pila Docker reconstruida y sana.

### 2026-12-09 (2) · Claude Code: variables alineadas y restos sin uso retirados

- **Redis:** un solo Redis ya no tiene dos URL ni dos puertos. `REDIS_CACHE_URL`/`REDIS_QUEUE_URL`/`REDIS_CACHE_PORT`/`REDIS_QUEUE_PORT` pasan a `REDIS_URL` y `REDIS_PORT` (56379). `readiness()` y Diagnóstico informan un solo estado de Redis. El `.env` local ya se actualizó con `env:setup -- --prune`; en el servidor, lo mismo antes de `stack:up`.
- **Docker:** la web no recibía `BUSINESS_WHATSAPP` (el botón de WhatsApp solo salía con el número puesto en el panel). Nombre por defecto «La Posada Cajamarquina» en `compose.yml`, `Dockerfile` y `/business` (antes «Restaurante campestre»).
- **Decolecta:** basta `DOCUMENT_LOOKUP_TOKEN`; el proveedor vacío equivale a `decolecta`.
- **Nuevo `npm run env:check`** (`scripts/env-check.mjs`): plantilla ↔ código ↔ `compose.yml`. **`npm run secrets:scan`** ahora revisa también `.env.example` (ninguna clave secreta con valor) y reconoce tokens de Decolecta; se había pegado un token real en la plantilla, no llegó a ningún commit y se retiró.
- **Código sin uso:** `catalogWatchers` (siempre 0) y `REDIS_NAMESPACE` (sin uso). Los motivos de nota de crédito estaban copiados en servidor y pantalla: ahora `creditNoteReasons` en `caja/labels.ts`.

### 2026-12-09 · Claude Code: impresoras configurables desde el panel y agente de impresión del local

Decisión del usuario: impresoras administrables desde el panel; el sistema irá en un servidor en internet, así que no puede conectarse a las impresoras del local.

- **Modelo «el local pide los trabajos».** `PrintJob` en la base; el agente `scripts/print-agent.mjs` (Node 22, sin dependencias) corre en una PC del local, pide trabajos por HTTPS saliente (`POST /api/v1/print-agent/jobs/claim`, espera hasta 20 s) y los envía por TCP ESC/POS al puerto 9100. Informa el resultado en `jobs/:id/result`.
  - Arriendo de 60 s: si el agente no responde, el trabajo vuelve a la cola. 3 intentos; luego `FAILED` y aviso `print.failed` («Falló la impresión en …») a ADMIN y a quien lo pidió. Reintento desde el panel.
  - Clave del agente: solo su hash SHA-256 en `PrintAgent` (fila única), comparada con `timingSafeEqual`; se muestra una vez y generar otra invalida la anterior. «Conectado» si consultó en el último minuto.
  - Solo IP privadas (`isLocalPrinterHost`), en el servidor y otra vez en el agente.
- **Panel:** Gestión del restaurante → **Impresoras** (solo ADMIN): agente (estado y clave), impresoras (`EntityList`; nombre, IP, puerto, 58/80 mm, estaciones, documentos de caja, comanda automática, activa; «⋮ → Imprimir prueba») y «Últimos trabajos» con filtro, paginación y «⋮ → Reintentar».
- **Comanda automática:** `queueKitchenTickets(tx, orderId)` (`modules/impresion/jobs.ts`, separado de `service.ts` para no crear un ciclo pedidos → caja → pedidos) corre en la misma transacción que confirma el pedido: en `createOrder` (pedido del mozo, nace confirmado) y en `changeOrder` «confirm». Una comanda por impresora, solo con los platos de sus estaciones.
- **Ticket:** «Enviar a la impresora» (`POST operations/print/:orderId` → `queueOrderPrint`) con elección de impresora; 409 con mensaje claro si ninguna imprime ese documento. Cocina solo puede enviar comandas.
- **Texto:** `modules/impresion/render.ts` (puro): 32 columnas en 58 mm y 48 en 80 mm, líneas `## ` en negrita y doble alto, solo caracteres de Windows-1252.
- **Retirado:** `scripts/print-bridge.mjs`, la rama `print.send` del worker, `PRINT_BRIDGE_*` y `PRINTER_*` de `.env.example` y `compose.yml`. En el `.env` local pueden quedar esas claves: `npm run env:setup -- --prune` las quita (respalda antes).
- **Nginx:** `location /api/v1/print-agent/` sin búfer y con `proxy_read_timeout 60s`.
- Migración aditiva `202612090001_printers` (tres tablas nuevas; no toca datos).
- **Pruebas:** `tests/unit/impresion.test.ts`, `tests/integration/impresion.test.ts` (rutas de comanda por estación, fallos y reintento, arriendo vencido, desactivar impresora, idempotencia, clave) y `tests/e2e/impresoras.spec.ts` (alta desde el panel, clave, agente real contra una impresora simulada por TCP, comanda y precuenta impresas). `controles.spec` revisa la pestaña nueva.
- Guía de instalación del agente: `docs/OPERACION_COMPLETA.md`, «Impresoras del local».

### 2026-12-08 (revisión 2) · Claude Code: avisos solo a quien actúa, un solo saldo en el servidor y pulido de pantallas

Revisión completa sin funciones nuevas, recorriendo el sistema como cada rol (1440 y 390 px) y el flujo mesa → pedido → cocina → entrega → caja → cierre.

- **Avisos con ruido.** Cada paso avisaba con campana a medio personal solo para que su pantalla se actualizara (abrir mesa sonaba en administración; «en preparación» al mozo; cerrar mesa a cocina, caja y administración; marcar listos tres platos daba tres campanas).
  - Ahora el aviso va solo a quien tiene que hacer algo (detalle en la skill `notificaciones-tiempo-real`) y nunca a quien hizo la acción.
  - Para que el resto se actualice igual: `event()` deja una fila en `STAFF_CHANNEL` (`staff:ops`); `watchStaff` (`lib/catalog-watch.ts`) manda `{"type":"refresh"}` sin `id` al personal conectado y el panel solo recarga.
  - Lotes de cocina en una transacción con un aviso por comanda (`itemsBatch`, rutas `kds/items/lote/{preparar|listo}`).
  - Títulos de aviso de pedido en español («en preparación»); antes salía el código de estado.
- **Saldo en el servidor.** Cierre de mesa (`closeTable`), ticket/precuenta (`ticketData`) y cuenta del cliente QR (`guestAccount`) tenían fórmulas propias; ahora usan `accountBalance`, la misma de caja.
- **Pedidos.** Cada plato repetía cuatro botones iguales a los de la comanda: ahora su acción solo se ve si va en otra etapa; el resto en «⋮», en la misma línea del plato. Sin «Saldo S/ 0.00» ni «Imprimir» en pedidos sin confirmar. Las herramientas de cuenta (descuento, división) salen de Pedidos: solo en Caja.
- **Caja.** Acciones de la cuenta en una sola fila; sin el cuadro «elige una cuenta» cuando no hay cuentas; sin facturación electrónica solo se ofrece el ticket interno, con una nota (antes venía marcada «Boleta» y no se podía emitir).
- **Mesas.** Estado de la cuenta en español («Pidió la cuenta», no `BILL_REQUESTED`); la mesa elegida se distingue con contorno y no con fondo oscuro; sin bloque de pedidos vacío en mesas libres.
- **Usuarios a 390 px:** rol y estado bajo el nombre (`hide-narrow`/`show-narrow`), sin tabla cortada. **Portada:** puntos del carrusel con área táctil de 44 px.
- **Pruebas ajustadas por cambio de comportamiento intencional:** `flujos.test` (el mozo ya no recibe «en preparación»), `caja.test` (cocina deja de recibir «atención cerrada»; recibe el refresco), `avisos-vivo.spec` (botones de lote y comprobación del refresco silencioso), `caja.spec` (boleta solo con facturación configurada). Nueva comprobación en `avanzado.test`: un lote da un solo aviso.
- **Verificación:** `typecheck` OK; 389 unitarias; 108 de integración; E2E 33/33; recorrido visual temporal (todos los roles, 1440 y 390 px) sin desbordes ni errores de consola, ya borrado; escaneo de secretos sin hallazgos.

### 2026-12-08 (revisión) · Claude Code: un solo lugar para cobrar, un solo saldo y formularios del mismo tamaño

- **Pedidos → Caja.** Había dos formas de cobrar: Caja (turno, IGV, división, vuelto, comprobante) y un formulario reducido dentro de cada tarjeta de «Pedidos». Ahora solo se cobra en Caja.
  - Pedidos y el detalle de la mesa muestran «Cobrar en caja», que abre Caja con esa cuenta ya elegida (`onCollect` en `panel.tsx`; también por URL `?vista=cash&cuenta=<atención>`).
  - Solo para ADMIN y CASHIER, y si el rol tiene la sección Caja.
  - `PaymentForm` perdió su modo plegable, que no tenía otro uso.
- **Saldo de la cuenta.** El navegador lo calculaba con cuatro fórmulas distintas (Caja, Pedidos, detalle de mesa y el «resuelto» que habilita Liberar mesa). Ahora usa una sola, `accountTotals()` en `modules/cuentas/account-due.ts`, espejo de `accountBalance` del servidor.
  - Diferencias que corrige: el descuento ya no deja el saldo por debajo de cero (el servidor lo topa en el consumo), y Mesas cuenta los pagos de comandas anuladas después.
  - Prueba: `tests/unit/saldo-cuenta.test.ts`.
- **Formularios.** Una auditoría temporal abrió todos los formularios del panel: había formularios cortos en panel lateral y otros en ventana, sin criterio. Además, Configuración (17 campos) y Redes sociales estaban a la vista.
  - Ahora hay tres tamaños: `modal` (448 px, formularios cortos), lateral (480 px, largos) y `wide` (704 px, tablas).
  - Configuración (`operacion/restaurant-settings.tsx`) y Redes (`social/admin-social.tsx`) muestran un resumen; se editan en el panel lateral, agrupado por tema.
  - Regla en la skill `diseno-campestre` («Tamaño del formulario»).
- **Otros.** La pestaña activa de Gestión perdía el texto al pasar el ratón (`controles.css`). Las casillas de permisos estaban muy separadas.
- **Pruebas.** `restaurant.spec` comprueba que «Cobrar en caja» abre Caja con la cuenta; `social.spec` abre «Editar redes».
- **Verificación:** `typecheck` OK; 389 unitarias; 108 de integración; E2E 33/33.

### 2026-12-08 (cierre) · Claude Code: permisos por rol y portada editable (pendientes 3 y 4 del 2026-12-05)

- **Permisos por rol** (Panel → Usuarios → «Permisos por rol»).
  - Solo se puede **quitar**: lo máximo de cada rol sigue fijado en `ROLE_AREAS` (`packages/contracts/src/permissions.ts`), así ninguna pantalla recibe un rol que su servicio no espera.
  - Se puede quitar: Supervisión → Caja, Inventario, Reportes, Gestión; Cocina → Inventario; Caja → Reportes (`ADJUSTABLE_AREAS`). No se quitan Pedidos, Mesas ni Mi perfil (los usan otras pantallas), ni nada a ADMIN (no quedarse sin acceso).
  - El bloqueo es del servidor: cada ruta marca su sección con `apiArea()` (`modules/identidad/permissions.ts`) y `requireUser` responde 403 si el rol la tiene quitada. **Una ruta nueva exclusiva de Caja, Inventario, Reportes o Gestión debe agregarse a `apiArea`.**
  - El menú sale de `user.areas` (lo mandan `/panel`, `auth/me`, login y PIN). Tabla `RolePermissions` (fila única, versión, auditoría `permissions.save`), caché Redis 5 min que se borra al guardar.
- **Portada editable** (Panel → «Portada y redes», antes «Redes sociales»).
  - Diapositivas (agregar, editar, subir, bajar, quitar con confirmación), frases que rotan, experiencias, nota de «Ubícanos», horario y medios de pago.
  - Tabla `HomeContent` (fila única, versión, auditoría `home.save`). Sin fila, la portada sale igual que antes (`defaultHomeContent` en `modules/inicio/home-content.ts`); se borró `slides.ts`.
  - Horario y medios de pago vacíos por omisión: solo se muestran si administración los escribe (regla «no inventar datos»).
  - Enlaces solo a páginas del sitio (`/carta`, `/#ubicanos`…). La foto de una diapositiva es la de un plato de la carta; si el plato se retira, vuelve al emblema. Si la base no responde, la portada sale con el contenido por omisión.
- Migración aditiva `202612080001_home_content_permissions` (dos tablas nuevas; no toca datos). En el servidor: `npm run stack:up` la aplica con el servicio `migrate`.
- **Error encontrado y corregido:** el editor de permisos se recargaba con el `refresh` del panel (lo disparan los avisos en vivo) y borraba lo marcado sin guardar. Ahora carga una vez; regla añadida a la skill `diseno-campestre`.
- **Limpieza:** métodos de pago en un solo lugar (`PAYMENT_METHODS` en contracts; antes en tres archivos), nombres de secciones en `lib/roles.ts` (`areaNames`), Configuración usa `roleNames` en vez de dos copias.
- **Pruebas:** `tests/unit/permisos-portada.test.ts`, `tests/integration/permisos-portada.test.ts` (llama a las rutas reales con sesión), `tests/e2e/portada-permisos.spec.ts`; `qa-panel` y `social` usan «Portada y redes».

### 2026-12-08 (noche) · Claude Code: consulta de DNI/RUC, sonido de avisos y limpieza de código repetido

- **Consulta de DNI y RUC (Decolecta) para boletas y facturas.**
  - `GET /api/v1/operations/lookup/{DNI|RUC}/{número}` → `modules/caja/document-lookup.ts`. Solo servidor; el token nunca llega al navegador.
  - Variables nuevas en `.env.example` y `compose.yml` (servicio web): `DOCUMENT_LOOKUP_PROVIDER=decolecta`, `DOCUMENT_LOOKUP_TOKEN`, `DOCUMENT_LOOKUP_URL` (opcional, por omisión `https://api.decolecta.com`).
  - Valida el número antes de llamar (RUC con módulo 11), así no gasta cuota. Caché Redis: DNI 30 días, RUC 1 día, no encontrado 1 h. Límite 30/min. Solo ADMIN y CASHIER.
  - Auditoría `document.lookup` con el número enmascarado (`*****912`).
  - Sin token o con el proveedor caído responde 503 y el nombre se escribe a mano.
  - En «Emitir comprobante», `useDocumentLookup` rellena nombre o razón social al completar el número (solo si el campo está vacío o lo había puesto la consulta). Muestra estado y condición SUNAT y avisa si el RUC no está ACTIVO/HABIDO.
  - Prueba: `tests/integration/consulta-documento.test.ts`, con un servidor HTTP local que imita a Decolecta (sin llamadas reales).
- **Sonido de avisos** (`lib/notice-sound.ts`).
  - Campanas más claras y fuertes (Web Audio con compresor) y tres tonos: nuevo, listo y urgente (`chimeKind`).
  - Vibración en celular. La preferencia se recuerda y el audio se desbloquea con el primer toque.
  - Cada aviso suena una sola vez aunque haya varias pestañas (`navigator.locks`).
  - Todo aviso de cualquier módulo llega por el SSE del panel y suena en cualquier pestaña.
- **Código repetido eliminado.**
  - `lib/cache.ts`: un solo cliente Redis para caché, límite de solicitudes y consulta de documentos. Antes había tres.
  - `modules/caja/labels.ts`: nombres de métodos de pago, tipos y estados de documento. Antes había cuatro copias.
  - `requireRole(actor, roles)` y `CASH_DESK` en `lib/actor.ts`: reemplazan 30 `assert([...].includes(actor.role), 403)` en 20 archivos.
  - `lib/use-run.ts` (`useRun`): un solo `run` con candado contra doble clic, aviso y recarga para el panel, Gestión, Documentos y Mi perfil. «Mi perfil» ahora avisa con `toast`, como el resto.
  - `caja/closed-account-document.tsx`: «Emitir para cuenta cerrada» reutiliza `IssueDocument`. Antes era un segundo formulario.
- **Pruebas.** Nuevas: `notice-sound.test.ts` (unitaria) y `consulta-documento.test.ts` (integración). `perfil.spec` busca el resultado en el aviso.
- **Verificación:** `typecheck` OK; 377 unitarias; 103 de integración; E2E 31/31.

### 2026-12-08 (tarde) · Claude Code: caja y comprobantes, hamburguesa del panel, Gestión ordenada, sin saltos en portada

- **Comprobantes (errores corregidos).**
  - Un ticket interno bloqueaba la boleta o factura de la misma cuenta. Ahora: un comprobante fiscal (boleta o factura) y un ticket por cuenta, por separado (409 con mensaje claro si se repite).
  - Receptor validado en servidor y en pantalla con `customerProblem()` de `@restaurant/contracts` (`fiscal.ts`): RUC con dígito verificador (módulo 11) y razón social para factura; boleta con DNI y nombre obligatorios desde S/ 700 (`BOLETA_ID_THRESHOLD_CENTS`). Error 422 sin consumir correlativo.
  - IGV de la cuenta (`accountView`) sobre la venta (consumo − descuento); recargo y propina fuera.
- **Caja.**
  - El comprobante se emite desde el detalle de la cuenta pagada (`caja/issue-document.tsx`, `GET operations/document-series`); la cuenta queda en pantalla tras saldarla. Filtro «Por cobrar / Pagadas por cerrar».
  - «Documentos y reembolsos» (`finance-panel.tsx`): tabla con fecha, importe y menú «⋮» (ver, XML, CDR, reintentar, anular con nota de crédito).
- **Avisos: un solo sistema.** Se retiró el aviso flotante propio del panel (`sync-toast`); los avisos en vivo usan `toast(..., "notice", detalle)`. Los errores de una acción solo se avisan con `toast` (antes salían también en el banner: doble aviso). El banner queda para fallos de carga y sesión vencida.
- **Panel en celular:** botón hamburguesa (`.workspace-menu-toggle`, ≤ 820 px) que muestra la sección actual y abre `#panel-nav`; se cierra al elegir y con Esc. Se quitó la animación al cambiar de pestaña (parpadeo).
- **Gestión del restaurante:** cada bloque (`operacion/block.tsx`) tiene título, botón que abre `PanelButton` y lista o tabla con estado vacío. Compras con estado («Por recibir», «Recibida en parte»), recepción con cantidades pendientes y paginación. Las categorías solo se gestionan en Carta (incluido subir/bajar en «⋮»); se borró `category-order.tsx`.
- **Sin saltos de diseño (CLS 0 en portada, carta, sugerencias y libro, a 1440 y 390 px).** `MenuShowcase` ya no va en `Suspense` (empujaba 430 px); la frase rotativa del carrusel reserva la altura de la más larga; el Libro recibe los datos del establecimiento desde el servidor. «Volver a cargar» de la carta reintenta sin recargar la página.
- **Reportes:** tabla de pedidos con estado vacío, cifras alineadas, nombres de métodos de pago y carga con esqueleto.
- **Contenedores:** quedan 6 en ejecución (nginx, web, worker, postgres, redis, backup). Bajar a 5 exigiría reemplazar BullMQ/Redis por una cola en PostgreSQL; no se recomienda ahora.
- **Desborde en Gestión a 390 px** (con compras registradas la página medía 517 px): `.operation-panel` y `.operation-content` son rejillas y su columna tomaba el ancho de la tabla. Ahora `grid-template-columns: minmax(0, 1fr)`. Toda rejilla nueva que contenga tablas debe llevarlo.
- **Pruebas:** nuevas `tests/unit/fiscal.test.ts` y `tests/integration/documentos-receptor.test.ts`; `caja.spec` emite un ticket desde la cuenta pagada; `qa-panel` usa la hamburguesa a 390 px.
- **Verificación:** `typecheck` OK; 374 unitarias; 100 de integración; E2E 31/31; escaneo de secretos sin hallazgos.
- **Sin commit:** el árbol sigue mezclado con cambios sin confirmar de otro agente.

### 2026-12-08 · Claude Code: un solo Redis, menú «⋮», avisos, selector, categorías y mesas editables

- **Contenedores (producción tenía de más).**
  - `redis-cache` y `redis-queue` pasan a un solo `redis` (AOF, `noeviction`, volumen `redis_queue_next`). Todas las claves de caché llevan TTL, así que comparten instancia sin riesgo para la cola.
  - `stack:up` usa `--remove-orphans` y borra el contenedor `migrate` cuando termina.
  - En el servidor: `npm run stack:up` (o `docker compose up -d --remove-orphans`) retira los dos Redis viejos. Queda así: nginx, web, worker, postgres, redis, backup.
  - `compose.dev.yml` publica el único Redis en los dos puertos antiguos, para que un `.env` viejo siga funcionando.
- **Componentes nuevos** en `components/`:
  - `action-menu.tsx`: patrón *menu button* de WAI-ARIA, sobre `popover`.
  - `toast.tsx`: `popover="manual"`, se ve encima de las ventanas modales.
  - `confirm-dialog.tsx`, `reason-dialog.tsx`, `select.tsx`.
  - Estilos en `styles/controles.css`; en Chrome/Edge la lista del selector usa `appearance: base-select`.
- **`run(tarea, mensaje?)`** del panel avisa al terminar bien («Cambios guardados.» por omisión; `false` para callar). Antes no había ninguna confirmación: los errores quedaban detrás de las ventanas modales y el usuario no sabía si algo se había creado.
- **Carta.**
  - Tabla «Categorías» con número de platos, horario y estado. Desde «⋮» se edita, se ve sus platos y se oculta o muestra.
  - Filtro de platos por categoría.
  - Platos con «⋮»: editar, agotar o reponer, retirar (con confirmación) o publicar.
  - `POST /categories` ahora va en `serial()`, rechaza nombres repetidos sin distinguir mayúsculas (409), coloca la categoría al final (antes todas quedaban en posición 0), audita y emite `category.updated`.
- **Mesas.**
  - Vista «Salón» / «Lista» (tabla paginada) y filtro «Desactivadas».
  - «Editar datos de la mesa» (nombre, zona, asientos) desde «⋮».
  - A la vista quedan «Abrir atención», «Tomar pedido» y «Liberar mesa» / «Cerrar atención»; QR, código de visita, cuenta, traslado, historial, renovar QR y desactivar van en «⋮».
  - Renovar QR y desactivar piden confirmación.
- **Otros errores corregidos.**
  - Usuarios: el rol cambiaba con solo mover el selector. Ahora se cambia en una ventana, y desactivar una cuenta pide confirmación.
  - Pedidos: rechazar, cancelar y anular plato usaban `prompt()`; ahora usan `ReasonDialog`, y cancelar y anular van en «⋮».
  - Operación: los formularios se cierran y se limpian solo si el guardado salió bien. Antes se perdía lo escrito al fallar.
- **Pruebas.**
  - Nueva `tests/e2e/acciones-menu.spec.ts`.
  - `admin`, `catalogo-edicion`, `mozo` y `restaurant` abren ahora «⋮» para las acciones que se movieron.
  - `avanzado` busca «Cambios guardados.» en el aviso.
- **Verificación:** `typecheck` OK; 368 unitarias; 98 de integración; E2E 31/31; escaneo de secretos sin hallazgos.
- **Sin commit:** el árbol mezcla este trabajo con cambios sin confirmar de otro agente (SEO, `cuentas/balance.ts`, `caja/service.ts`, pruebas QA) en los mismos archivos.


- **PostgreSQL con mínimo privilegio.**
  - Web y worker usan `POSTGRES_APP_USER` (`restaurant_app`): solo filas, sin DDL, sin `_prisma_migrations`, y `AuditLog` de solo inserción.
  - Lo crea `packages/database/scripts/app-role.mjs`, que el servicio `migrate` ejecuta tras cada migración. `POSTGRES_USER` queda para migraciones y respaldos.
  - **Las pruebas de integración corren con ese rol** (`global-setup.ts`). Si un cambio necesita un permiso nuevo, la suite falla: hay que agregarlo en `app-role.mjs`, nunca usar la cuenta dueña.
- **QR permanente.**
  - `GuestSession.verifiedAt` se marca cuando el personal confirma un pedido de esa sesión (`Order.guestSessionId`, migración `202612050006`).
  - Sin verificar, la sesión solo envía pedidos que el mozo confirma y puede llamar al mozo. No ve importes, no pide la cuenta y no se autovalida.
  - El listado de mesas ya no trae `qrToken`. «Tomar pedido» pasa por `GET /api/v1/tables/:id/take-order`, que valida la mesa y redirige.
  - Nginx registra la URL con el token enmascarado y sin `Referer`.
- **Canal público de avisos.**
  - `lib/catalog-watch.ts`: una consulta compartida cada 3 s por proceso, con tope de 400 conexiones.
  - Nginx limita `/api/v1/events` a 60 conexiones por IP, con límite de solicitudes, en HTTP y HTTPS.
- **Otros arreglos.**
  - PIN: el intento se reserva de forma atómica antes de comparar (prueba con 12 intentos simultáneos).
  - Cocina recibe `kitchenView`, sin cliente ni importes (`viewFor`).
  - Nota de crédito: valida el ambiente antes de reservar el correlativo.
- **Funcionamiento.**
  - Libro de Reclamaciones: la bandeja trae **todas** las hojas pendientes y muestra el vencimiento (`claimDeadline`, 15 días hábiles). Los feriados no se descuentan: criterio conservador.
  - El worker avisa a ADMIN a 3 días hábiles del vencimiento y al vencer.
  - Las alertas del worker recorren por lotes con cursor y excluyen mesas cerradas.
  - La carta del panel se refresca con el canal `catalog=1`.
  - El worker solo envía correo al consumidor para `claim.created` y `claim.response`. Antes lo hacía para todo evento `claim.*`; los avisos internos usan `alert.*`.
- **Pruebas en Vitest:** `vi.mock("next/headers")` no se aplica de forma estable. Para probar servicios que llaman a `session()`, simula `@/modules/identidad/service` con `vi.doMock` (ver `pin.test.ts`).
- **Verificación:**
  - `typecheck` OK; 362 unitarias; 89 de integración (con el rol limitado); E2E 14/14.
  - Pila Docker sana: web y worker conectados como `restaurant_app`, token ausente del registro.
  - Respaldo previo: `backups/restaurant-antes-rol-app-20261205.dump`.

### 2026-12-05 · Claude Code: pase de producción (SUNAT, seguridad, Nginx, Docker, limpieza)

- **SUNAT.** Resuelve los pendientes 1 y 5 de la entrada siguiente. Detalle en `docs/FACTURACION_SUNAT.md` (secciones 4–8).
  - Motor `apps/worker/src/sunat/process.ts`: sin respuesta, el documento queda `UNKNOWN` (nunca `REJECTED`); consulta el CDR o reenvía el mismo XML; `1033` tras un envío nuestro cuenta como aceptado.
  - Bloqueo de 120 s por documento, reintentos con espera creciente y ambiente (`beta`/`prod`) guardado en cada documento.
  - Nota de crédito `07`: Caja → Anular, solo ADMIN.
  - Propina fuera del comprobante; cargo por servicio como cargo no afecto (código 46).
  - Migraciones `202612050003` y `202612050004`. Prueba real en beta: `npx tsx scripts/sunat-beta.mts` (4/4 aceptados).
- **Seguridad.**
  - PIN: 5 fallos seguidos lo bloquean 15 min por cuenta; ADMIN no puede usar PIN (migración `202612050005`, prueba `tests/integration/pin.test.ts`).
  - `.dockerignore` excluía `.env`, pero no `infra/sunat/` ni claves: el `.pfx` habría entrado en las imágenes. Corregido.
  - La web recibe «configurado» en vez de `INVOICE_API_TOKEN`/`PRINT_BRIDGE_TOKEN`.
  - `node scripts/secret-scan.mjs` (o `--history`) busca secretos sin imprimirlos; árbol e historial limpios.
  - Para probar servicios que llaman a `session()` hace falta `vi.doMock("next/headers")` antes del `import()` dinámico (`vi.mock` no surte efecto con el pool `vmForks`).
- **Nginx** (`infra/nginx/`): fragmentos compartidos en `snippets/` y plantilla TLS lista sin dominio.
  - CSP en `snippets/security-headers.conf`: **todo servicio externo nuevo** (iframe, imagen, script) se agrega ahí.
  - Validar con `node scripts/stack.mjs nginx-test`. Pasos de dominio y Let's Encrypt en `docs/OPERACION_COMPLETA.md`.
- **Docker.**
  - Rotación de logs, `no-new-privileges`, `cap_drop: ALL` en Node y límites de memoria.
  - Imagen `ops` sin la compilación de Next (1,86 → 1,53 GB).
  - Respaldo previo `backups/restaurant-antes-endurecimiento-20261205.dump`, restaurado con éxito en una base aislada (`scripts/restore-check.sh`).
- **Limpieza.** `.cache` pasó de 1,8 GB a 68 MB:
  - se borró la caché npm y la copia duplicada de los navegadores de Playwright, que ahora usa `%LOCALAPPDATA%\ms-playwright`;
  - se borraron capturas y logs;
  - se borraron `apps/web/.next` (518 MB, regenerable).
  - Se conserva `.cache/postgres` (base local).
- **Verificación:** `typecheck` OK; 359 unitarias; 77 de integración; E2E 14/14; pila Docker sana; 390 px sin desborde; sin bloqueos de CSP.
- **Pendiente (depende del usuario):**
  - confirmar si el RUC está obligado a OSE;
  - certificado digital y usuario SOL reales;
  - dominio;
  - autorización antes de `SUNAT_ENV=prod`;
  - política de retención de respaldos (hoy se guardan todos).

### 2026-12-05 · Claude Code: revisión del barrido de Gemini (4 errores corregidos)

- **PATCH reponía valores por defecto (Zod 4).** `schema.partial()` aplica igual los `.default()`. Por eso editar solo la descripción de un plato lo volvía «Disponible» y le borraba foto y alérgenos; con las mesas, editar los asientos reactivaba una mesa desactivada.
  - Nuevo `parsePatch(schema, raw)` en `@restaurant/contracts`: solo deja las claves que llegaron en el cuerpo.
  - Usado en el PATCH de productos y de mesas. **Todo PATCH nuevo debe usarlo**, no `.partial().parse()`.
  - Prueba: `tests/unit/parse-patch.test.ts`.
- **«Mi perfil» cerraba la sesión** si la contraseña actual era incorrecta: `updateProfile` respondía 401 y el panel trata todo 401 como sesión vencida. Ahora responde 422. Nueva E2E `tests/e2e/perfil.spec.ts` (mozo).
- **SUNAT en Docker.**
  - La web recibía `SUNAT_SOL_PASS` sin necesitarlo. Ahora solo recibe `SUNAT_ENV` y `SUNAT_SOL_USER`, y `integrationStatus()` ya no mira la clave.
  - El worker no tenía montado el `.pfx`. Ahora monta `infra/sunat/` (solo lectura) en `/run/sunat/certificado.pfx`. Git ignora la carpeta salvo `LEEME.md`.
  - Guía actualizada en `docs/FACTURACION_SUNAT.md`.
- **Fallo de firma.** Si fallaba la firma (certificado ausente o clave errada), el documento quedaba `PENDING` para siempre. Ahora pasa a `FAILED` con un aviso para caja.
- **E2E ajustadas al diseño de Gemini:** el fondo usa `var(--canvas)`, no hay `.woven-divider`, y `catalogo-edicion` recarga la vista de Carta.
- **Verificación:**
  - `typecheck` OK; 355 unitarias; 65 de integración; E2E 14/14.
  - Vitest necesita los pools `vmThreads` (unitarias) y `vmForks` (integración); ya están fijados en `vitest.config.mts` y `vitest.integration.config.mts`, así que `npm test` funciona sin opciones.
- **Ojo al desarrollar.** No redirijas la salida de `npm run dev` a un archivo dentro del repositorio (p. ej. `.cache/dev.log`). Turbopack vigila la raíz del monorepo: cada línea escrita lo hace recompilar y recargar la página, unas 110 veces en 15 s. Guarda los logs fuera del repo.
- **Base local:** si `/business` responde 503 con `PrismaClientKnownRequestError`, faltan migraciones. Ejecuta `npm run db:deploy`.
- **Libro de Reclamaciones:** los dos títulos de sección del formulario usan ahora la misma clase `.form-section-title`.
- **Pendiente (quien lo tome, que lo anote aquí):**
  1. **SUNAT, reintentos tras un timeout.** SUNAT puede haber registrado el comprobante aunque no llegó respuesta; al reenviarlo contesta «ya registrado» (1033) y queda `REJECTED`. Consultar el CDR (`getStatusCdr`) antes de reenviar o tratar 1033 como emitido. Faltan también nota de crédito (`07`) y comunicación de baja.
  2. ~~**Carta del panel.**~~ Hecho: se refresca con el canal `catalog=1` (ver la entrada de la auditoría).
  3. ~~**Permisos administrables por rol**~~ Hecho el 2026-12-08 (ver «cierre»).
  4. ~~**Contenidos de portada administrables**~~ Hecho el 2026-12-08 en «Portada y redes».
  5. **Docker.** Reconstruir y probar la pila con `npm run stack:up` cuando Docker Desktop esté encendido. No se pudo hacer hoy.

### 2026-12-05 · Gemini: correcciones integrales de auditoría en 4 áreas + índices aditivos

- **Caja, reembolsos y documentos:** `issueDocument` valida saldo neto `netPaid >= total`, total > 0 y ausencia de documento activo antes de incrementar `DocumentSeries.sequence`; `refundPayment` recalcula `refreshAccountCharges` con `reduceCharge: true` y preserva `CLOSED` limpiando `paidAt` si la cuenta ya cerró; `setDiscount` y `redeemPoints` evalúan `paidCents(o) === 0` (permitiendo operar tras reembolso total); `SUPERVISOR` habilitado en turnos (`/caja/turnos/abrir|cerrar`); idempotencia y recarga corregidas en `PointsPanel`, `FinancePanel`, `CashDesk` y `EqualSplit`.
- **Worker, outbox y avisos:** tareas periódicas (`validationAlerts`, `pickupAlerts`, `maintenance`) aisladas en `try/catch`; outbox filtra `attempts < 8` y aísla errores por evento y copia `CLAIMS_EMAIL`; mantenimiento acotado a últimos 30 días o atenciones abiertas (`take: 2000`); `notifications()` conserva todos los pendientes sin leer/acusar junto con hasta 100 resueltos; `panel.tsx` usa `soundRef` sin reconectar SSE al alternar sonido.
- **Pedidos, mesas y seguimiento:** `changeOrder` exige `moved.count > 0` antes de emitir `order.ready`; `items.ts` solo anota merma cuando el plato ya estaba en preparación o posterior; `moveAttention` limpia `discount`/`tip`/`serviceCharge` en la cuenta origen fusionada y notifica al mozo destino; `tracking.tsx` usa aritmética entera (`cents`/`decimal`); `orders-view.tsx` considera descuentos/propinas en KPIs/filtros, excluye anulados del conteo de platos y muestra estaciones personalizadas.
- **Inventario, catálogo, reportes y seguridad API:** `/operations/integrations` y `/operations/stations` restringidos a personal; `moveStock` emite `stock.low`; `physicalCount` valida `ingredient.active`; `catalog-admin.tsx` no reactiva platos al editar; `reportes/service.ts` usa `Prisma.Decimal` en una sola pasada y endurece `reportCsv` contra inyección CSV; `management.ts` lanza `HttpError(404)`; `route.ts` sincroniza `zoneId`/`version`, valida estaciones e insumos activos en `serial()`, añade idempotencia en movimientos de stock, bloquea doble respuesta en `PATCH /claims/:id` y limpia `pinHash` al degradar a `CUSTOMER`; `purchases-panel.tsx` corrige decimales y agrega paginación.
- **Migración aditiva:** `202612050001_audit_indexes` añade 17 índices `CREATE INDEX IF NOT EXISTS`; `202612050002_sunat_direct` añade columnas SUNAT (`hash`, `qrText`, `cdrCode`, `cdrDescription`, `xmlSigned`, `cdrXml`) en `IssuedDocument`.
- **Facturación electrónica directa a SUNAT (SEE – Del Contribuyente):** `apps/worker/src/sunat/{letras,ubl,sign,soap}.ts` + `apps/worker/src/external.ts` emiten Boleta (`03`) y Factura (`01`) UBL 2.1 firmadas con `.pfx` (XMLDSig) directo por SOAP `sendBill` (beta/prod), guardan CDR/XML/QR, y `GET /api/v1/operations/documents/:id/xml|cdr` permite descargarlos desde Caja. Pruebas en `tests/unit/sunat.test.ts` y guía en `docs/FACTURACION_SUNAT.md`.
- **QA rol por rol y seguimiento multicomanda:** `GuestAccount` lista todas las comandas de la mesa + botón «Agregar más platos»; `orders-view.tsx` agrega «Ver seguimiento» por ronda para `CUSTOMER`; `order-model.ts` expone `rated`; `panel.tsx` refresca `user.points`, `CashDesk`/`FinancePanel` y `AdvancedReports`; `TableTransfer` filtra mesas ajenas para `WAITER`; `KitchenBoard` excluye anulados del KPI; `DiagnosticsPanel` y `PurchaseReceipt` actualizan y cierran limpiamente.
- **UI homogénea, «Mi perfil» y pantalla completa:** `theme.css`, `globals.css`, `inicio.css` y `page.tsx` unifican contenedor (`--content-max: 1120px`), ritmo vertical (`--section-space`), tipografía compacta (`body` 14 px, `h1` ≤ 1.85rem, `h2` único 1.25rem, `h3` 1rem), fondos lisos (`--cream`/`--paper`), iframe de mapa fluido (`aspect-ratio`) y retiran degradados radiales, halos, micro-tramas y barritas multicolores de tarjetas. Añadidos `PATCH /api/v1/auth/me` (`updateProfile`), `modules/identidad/profile-view.tsx` («Mi perfil» para todos los roles) y botón de pantalla completa en `panel.tsx`.
- **Verificación:** `npm run typecheck` OK, `npm test` 346/346, `npm run test:integration` 65/65 (13 archivos).

### 2026-11-25 · Codex: tres errores de canje/recobro corregidos y residuos retirados

- Canjes: restitución compensatoria e idempotente si se anula el consumo o queda insuficiente. Se conserva el valor original del recibo de `BusinessOperation`; administración no puede reducir descuentos por debajo de canjes vigentes. Reverso, puntos, auditoría y aviso son transaccionales.
- Reembolso completo: habilita recalcular la división y recobrar sus platos; si el cobro abarca varias comandas se exige devolver todas sus partes. No se modifica el historial `allocation`. La interfaz elimina la clave del cobro confirmado para no reutilizarla en un recobro posterior.
- Regresiones en archivos existentes `tests/integration/avanzado.test.ts` y `tests/e2e/caja.spec.ts`; retirados los dos archivos temporales de auditoría. Incluidos cancelación simultánea, consumo parcial insuficiente y dos ciclos de reembolso/recobro desde la interfaz.
- Limpieza: 49 rutas temporales iniciales más el último auxiliar/captura; borrados scripts de edición, informes, logs, JSON y capturas sueltos, resultados de pruebas y `design/marca/catalogo.json` (también su generación). Conservadas configuraciones npm/TypeScript/Compose, instrucciones de marca, dependencias, base local, respaldos y pruebas necesarias. No eliminar archivos por su extensión.
- Verificación final: tipos correctos, 346 unitarias, 61 de integración, recorridos E2E de gestión/caja/cuenta y caja reforzada aprobados. Docker reconstruido; panel/ready 200, rutas privadas 401, ancho 390 sin desborde. Sin nuevas migraciones ni pérdida de datos. El hallazgo histórico de abajo queda resuelto.

### 2026-11-25 · Codex: auditoría de cobertura interna, tres vacíos reproducidos

**Actualización:** los tres hallazgos se corrigieron en la entrada posterior y sus auxiliares temporales fueron eliminados.

- Ante la consulta del usuario sobre cobertura total, se verificaron tres vacíos en PostgreSQL efímero: anulación total tras canje pierde puntos; cambiar descuento administrativo puede borrar el beneficio sin restituir puntos; reembolso completo para corregir pago conserva asignación de platos y bloquea recobro por esos ítems.
- Son hallazgos **pendientes de corrección**, no una nueva funcionalidad terminada. Las tres pruebas temporales `.cache/audit-business.test.ts` reproducen el comportamiento incorrecto; no forman parte de la suite de aceptación ni prueban corrección.
- No se modificó código productivo ni datos reales. Detalle y límites de cobertura en `docs/IMPLEMENTACION_ARQUITECTURA.md`, sección «Vacíos internos confirmados». No afirmar cobertura completa de negocio por los totales de pruebas anteriores.

### 2026-11-25 · Codex: revisión de errores y separación de responsabilidades

- Conservado el orden de Claude: `compose.yml`, marca en `design/`, paneles laterales y paginación.
- Corregidos y reproducidos antes del arreglo: efectivo insuficiente habilitaba confirmar pago; anular una línea/comanda sin pago propio podía sobrepagar la atención con descuento y pagos en otra comanda. Ahora caja bloquea el efectivo insuficiente y el servidor revierte anulaciones incompatibles con el neto pagado.
- `administracion/panel.tsx` pasó de 1.489 a 379 líneas. Vistas en `identidad/{access,users-view}`, `pedidos/orders-view`, `catalogo/catalog-admin`, `inventario/inventory-view`, `reclamaciones/feedback-view` y `reportes/overview`.
- `serial` se importa de `@/lib/transaction`, `Actor` de `@/lib/actor`; proyecciones/includes de pedidos de `@/modules/pedidos/order-model`. Eliminados los ciclos de ejecución; prueba `tests/unit/architecture.test.ts`.
- Eliminadas importaciones/variables/estado sin uso y habilitado `noUnusedLocals`. Vitest usa `vitest.config.mts`; referencias de skills sincronizadas. Arquitectura documenta las librerías realmente instaladas; enlace del plan corregido tras el traslado a `docs/`.
- Verificación: tipos correctos, 346 unitarias, 56 de integración y 12 E2E aprobados en tres grupos. Sin nuevas migraciones ni borrado de datos. Detalle en `docs/IMPLEMENTACION_ARQUITECTURA.md` y plan `docs/planes/2026-11-25-revision-estructura.md`.

### 2026-11-25 · Claude Code → Codex y Gemini: orden de archivos y variables de entorno (hecho)

- **Archivos movidos:**
  - `compose.next.yml` → `compose.yml` (`git mv`; el proyecto Docker sigue siendo `restaurante-next`, con los mismos volúmenes).
  - `ARQUITECTURA_RESTAURANTE.md` → `docs/`.
  - `MIGRATION.md` se fundió en `docs/DATOS.md` («Procedimiento de migración»).
- **Borrados:** `docs/COORDINACION.md` (solo remitía aquí) y `modules/social/social-preview.tsx` (sin uso; copia en `backups/limpieza-2026-11-25/`).
- **Kit de marca:** `apps/web/public/brand/` queda con lo que la web carga (17 archivos, 3 MB). El resto (originales, PNG, galería, zip) pasó a `design/marca/`, que no se publica ni entra en Docker. `scripts/export-brand.mjs` escribe en ambos sitios. `marca.spec` comprueba que el kit da 404 en la web.
- **Variables:**
  - `.env.example` reescrita por grupos; se quitaron `NEXT_PORT`, `TICKET_WIDTH_MM` e `INVOICE_PROVIDER`, que nadie usaba, y se agregó `TRUST_PROXY`.
  - `scripts/setup-env.mjs` usa `.env.example` como plantilla: conserva valores, genera secretos y con `-- --prune` quita las obsoletas después de respaldar.
  - El `.env` local ya está alineado: se quitaron 19 variables del PHP antiguo y se agregaron las nuevas.
  - No se copió `WHATSAPP_NUMBER` antiguo: era de otro negocio.
- **Ignorados:** `.gitignore` agrega `infra/certs/` y `design/marca/*.zip`; `.dockerignore` agrega `design`.
- **Limpieza local:** cachés de la raíz, capturas y fotos del sitio antiguo, solo rutas ignoradas por git.
- **Pruebas:** 345 unitarias, 54 de integración y 12/12 E2E; la pila Docker quedó sana con `compose.yml`.

### 2026-11-25 · Claude Code → Codex y Gemini: tamaño único, paneles laterales y paginación (hecho)

- **Tamaño único:** `theme.css` define `--control-height` (36 px) y `--control-text` (14 px); `--field-height` y `--carta-control` los heredan. Se quitaron alturas fijas de 28 y 32 px en filtros de carta y cocina, montos rápidos, cápsulas de mesa y filtros de mesas.
- **Componentes nuevos en `components/`:**
  - `side-panel.tsx`: `SidePanel`, `PanelButton`, sobre `<dialog>` nativo.
  - `pagination.tsx`: `usePaged`, `Pagination`.
  - `entity-list.tsx`: lista paginada con botón «Editar» que abre un panel.
  - Estilos en `styles/paneles.css`.
- **Acordeones convertidos:**
  - Carta: agregar plato (lateral), categoría (flotante), «Editar» (lateral).
  - Inventario: insumo, movimiento, receta.
  - Mesas: agregar mesa, historial, cambiar o juntar mesa.
  - Caja: descuento, división por platos y partes iguales; documentos y reembolsos.
  - Pedidos: «Corregir antes de confirmar».
  - Notificaciones: pasan a panel lateral.
  - Gestión: proveedores, recepción de compras, zonas, estaciones, categorías, PIN y auditoría.
- **Paginación:** pedidos (12), cuentas de caja (8), carta (10, con buscador), existencias y movimientos (10), libro de reclamaciones, sugerencias, valoraciones, usuarios (con buscador), documentos, listas de gestión y auditoría.
- **Pruebas:**
  - Nueva `controles.spec.ts`.
  - Ajustadas `admin.spec`, `caja.spec` y `restaurant.spec` a paneles y Esc.
  - Resultado: 345 unitarias, 54 de integración y 12/12 E2E.

### 2026-11-25 · Claude Code → Codex y Gemini: módulo de caja y sistema de formularios (hecho)

- **Pestaña «Caja»** (`cash`, primera para CASHIER; también ADMIN/SUPERVISOR). Sin `?vista=` el panel abre la primera pestaña del rol. `modules/caja/`:
  - `cash-desk.tsx`: cuentas por cobrar y detalle.
  - `cash-shift.tsx`: turno; acepta `onShift`.
  - `payment-form.tsx`: cobro; `inline` y `preset`, sale de `panel.tsx`.
  - `equal-split.tsx`: partes iguales exactas en céntimos.
  - Estilos en `styles/caja.css`.
  - `CashShiftPanel` y `FinancePanel` ya no van dentro de «Pedidos».
- **`GET /accounts/:id`** (`accountView`) agrega desglose: `consumption`, `discount`, `serviceCharge`, `tip`, `due`, `taxRate`/`taxableBase`/`tax` (IGV incluido) y `payments`. Los campos anteriores no cambian.
- **Formularios (`globals.css`, una sola fuente):**
  - `input`/`select` miden `--field-height`: 36 px, 44 px en táctil.
  - Casillas y radios de 18 px (22 px en táctil), al lado de su texto (`label:has(> input[type=checkbox])`).
  - Etiquetas de 13 px.
  - `.form-grid` y `.operation-fields` alinean los campos abajo.
  - `.choice-group`/`.choice` para opciones tipo botón.
  - No volver a dar `min-height: 44px` a todos los `input`.
- **Otros:**
  - Reportes reescrito legible: bloques, vacíos y arqueo en tabla.
  - Usuarios: título primero; el alta de personal está en Gestión.
  - Cabecera: no repite el rol cuando el nombre de la cuenta coincide («Caja · Caja»).
- **Pruebas:**
  - Nueva `tests/e2e/caja.spec.ts`.
  - Textos actualizados en `flujos-cuenta.spec` («Fondo inicial en efectivo (S/)», «Abrir turno», «Abierto desde») y `restaurant.spec` («Registrar cobro»).
  - Resultado: 345 unitarias, 54 de integración y 11/11 E2E.

### 2026-11-25 · Claude Code → Codex y Gemini: fuera iconos de relleno, botón de WhatsApp y límite E2E (hecho)

- **Iconos decorativos retirados** (regla nueva en «Reglas de interfaz»):
  - Portada: círculo con icono del carrusel, medallones y «01» de «La experiencia», círculos con globito y flechas de los pasos (ahora `<ol>` con números serif por CSS), rombitos `.artisan-motif` (clase borrada), «01» e iconos de platos en `MenuShowcase`.
  - Cabecera y pie: iconos de los enlaces. La cabecera agrega «Cómo llegar» (`/#ubicanos`).
  - Carta: icono de estación en `ProductRow`; bolsa y QR en `OrderPanel`.
  - Otras páginas: 404, hoja QR, constancias y seguimiento.
- **Carrusel:** las diapositivas sin foto usan `slide.note` (`kind: "comanda" | "nota"`), una nota de papel escrita, estilada en `inicio.css` (`.carousel-note`). La inclinación usa `rotate:` porque `transform` lo pisa la animación.
- **WhatsApp:** `components/whatsapp-float.tsx` (en `layout.tsx`) tiene 5 mensajes listos más «Escribir mi propio mensaje».
  - El número sale de `GET /business → whatsapp`, vía `publicContact()`: primero `settings.whatsapp` (Panel → Configuración, campo nuevo en `settingsInput`), si no `BUSINESS_WHATSAPP`.
  - Normaliza `whatsappNumber()` en `lib/env.ts`.
  - No se muestra sin número ni en `/panel*`; en la carta móvil sube sobre la barra «Ver mi pedido».
  - `lib/business-client.ts` comparte una sola consulta a `/business` con `FooterBusiness`.
- **Pruebas:**
  - `rateLimit` multiplica el límite ×20 solo con `RESTAURANT_E2E=true`: con 10 E2E, los inicios de sesión superaban 10/min desde el mismo equipo y daban 429.
  - `social.spec` busca ahora «Ver la carta completa».
  - Nueva `tests/unit/whatsapp.test.ts`.
  - Resultado: 345 unitarias, 54 de integración y 10/10 E2E.

### 2026-11-25 · Codex: ampliaciones de arquitectura y actualización Docker

- Completadas las tareas 5 y 6 del plan conservando Next.js: supervisor/PIN, zonas y estaciones, catálogo con extras/combos/horarios/fotos, compras/recepciones parciales, costos/producción/conteos, plano y QR por lote, descuentos/división/reembolsos/canje, reportes CSV, PWA, diagnóstico y recuperación del outbox.
- Prueba de regresión corrigió pérdida de descuentos al unir cuentas; lote KDS atómico y documentos con snapshot. Migraciones `202611250006`–`202611250009` aplicadas sin reiniciar la base.
- Verificación: TypeScript, 341 unitarias, 54 de integración; tres E2E aprobados (avanzado, dos estaciones/cuenta/caja y mozo directo). Docker compiló y quedó saludable; panel/ready 200, turno sin sesión 401, ancho 390 sin desborde.
- Respaldo previo `backups/restaurant-ampliaciones-20261125.dump` verificado. Servicio backup creó archivo diario y completó restauración mensual en base aislada.
- Usuario confirma que no dispone aún de proveedor fiscal, dominio ni impresora: mantener ticket interno e impresión del navegador. Adaptadores externos quedan desactivados hasta su configuración real. Detalle en `docs/IMPLEMENTACION_ARQUITECTURA.md`.

### 2026-11-25 · Codex: flujos de ARQUITECTURA_RESTAURANTE conservando Next.js

- Decisión expresa del usuario: conservar Next.js y aplicar los flujos. `Attention` ahora es la cuenta completa (`OPEN`, `BILL_REQUESTED`, `PAID`, `CLOSED`); `Order` continúa siendo comanda. Pedir cuenta bloquea nuevos pedidos; saldar no permite nuevas comandas hasta liberar la atención. Esta decisión sustituye «pedido nuevo después de cobrar» dentro de la misma visita.
- Estados, versión, tiempos y acuse por `OrderItem`; preparación/entrega parcial, devolución por reserva real y anulación preparada con autorización de ADMIN y constancia de merma. Cocina filtra platos por estación/etapa. Se conservan acciones por comanda para compatibilidad.
- Sesión QR de 4 h ligada a atención, cuenta compartida, pedir cuenta/llamar al mozo, edición previa a confirmar, traslados/unión de cuentas y liberación por mozo asignado con entrega y saldo resueltos.
- Turno de caja obligatorio en pagos nuevos y arqueo por método; pagos históricos conservados. Worker con SLA QR 2/5 min y recordatorios por plato listo a 60/120 s, con IDs durables.
- Migraciones aditivas `202611250001` a `202611250005`. Respaldo previo `backups/restaurant-flujos-20261125.dump`. Adaptaciones y ampliaciones aún pendientes en `docs/IMPLEMENTACION_ARQUITECTURA.md`; no atribuir a esta entrega compras, catálogo avanzado, PIN/PWA, rol supervisor independiente ni facturación electrónica.

Registro de acuerdos y traspasos entre Codex, Gemini y Claude Code. Añade entradas nuevas arriba, con fecha y autor.

### 2026-11-25 12:50 · Gemini: mejoras de consistencia y operación basadas en `ARQUITECTURA_RESTAURANTE.md`

- **Inventario sin deadlocks y alerta de stock bajo (`pedidos/service.ts`)**: `consumeStock` ahora agrupa cantidades por `ingredientId` y aplica descuentos en orden determinista ascendente (igual que la devolución al cancelar), emitiendo evento outbox `stock.low` a Administración cuando un insumo cae a `<= minimum`.
- **Ciclo Caja → Mozo + Yape/Plin y vuelto exacto (`caja/service.ts`, `panel.tsx`, `globals.css`)**:
  - `payOrder` ahora admite `YAPE` y `PLIN` además de `EFECTIVO`, `TARJETA` y `TRANSFERENCIA`, y al saldar el pedido completo notifica también al mozo de la mesa (`payment.confirmed`) para verificar y liberar la mesa.
  - `PaymentForm` incorpora selector con `YAPE`/`PLIN`, montos rápidos en efectivo (`Exacto`, `S/ 50`, `S/ 100`, `S/ 200`) y cálculo de vuelto en céntimos enteros (`cents`/`decimal`).
- **Consolidado KDS en Cocina (`kitchen-board.tsx`, `cocina.css`)**: Nueva barra «Por preparar ahora» que consolida platos repetidos en `PENDING`/`PREPARING` (ej. `×5 Caldo verde`) filtrada por estación (*Cocina* / *Barra*).

### 2026-11-25 07:25 · Gemini: rediseño limpio de portada (sin franja inclinada ni redundancias) y carta en cuadrícula editorial

- **Portada sin franja torcida ni textos redundantes (`page.tsx`, `inicio.css`, `carousel.tsx`, `social-section.tsx`, `social-carousel.tsx`)**:
  - `.woven-divider` ahora es una cenefa textil horizontal recta de `6px` (se eliminó la inclinación `-2deg` que resultaba visualmente incómoda, manteniendo el nodo visible para `social.spec.ts`).
  - Carrusel preparado para fotografías grandes a ancho completo (`.has-bg-photo` + `.carousel-bg-media` con scrim cálido legible), manteniendo el emblema transparente cuando no hay foto, frases rotativas suaves y textos directos de oración.
  - En redes sociales (`SocialSection` / `SocialCarousel`), se retiraron textos y barras redundantes dejando las pantallas limpias de Instagram, Facebook y TikTok como protagonistas.
- **Carta y pedido directo renovados (`menu.tsx`, `category-nav.tsx`, `order-panel.tsx`, `carta.css`)**:
  - Conteo de platos por categoría en `CategoryNav`, filtro rápido de estación (*Todo*, *Cocina*, *Barra*) junto al buscador, cuadrícula de 2 columnas en escritorio con tarjetas gastronómicas en serif y panel «Tu pedido» con cenefa superior `.posada-weave`.
  - Preservados todos los selectores y aserciones de `carta.spec.ts` (sin `.stepper` dentro de `.carta-list`, texto «Aún no agregas platos.», botones de `32px`).

### 2026-11-24 23:48 · Gemini: prevención de casos de mal uso en mesas/carta/impresión, flujo FIFO de cocina, SQL y animaciones con viñeta

Mejoras integrales de experiencia gastronómica, blindaje de casos de mal uso y optimización SQL:

- **Navegación de mesas y prevención de mal uso (`tables-view.tsx`, `mesas.css`, `menu.tsx`, `route.ts`)**:
  - Filtros rápidos de mesas por estado (*Todas*, *Libres*, *En atención*) y por zona, con selección automática de mesa visible y enlace directo a *Precuenta* desde el detalle de mesa.
  - Bloqueados los casos de mal uso: `Ver QR` e imprimir QR se deshabilitan en mesas inactivas; `Desactivar` se oculta mientras haya atención abierta; `Renovar QR` advierte explícitamente si la mesa tiene clientes en atención; y `GET /api/v1/tables/resolve/:token` devuelve `otherWaiter` para impedir que un mozo arme un carrito en la mesa asignada a otro compañero (evitando el 403 tardío al enviar).
- **Impresión exacta y sin floats (`ticket.tsx`, `qr-sheet.tsx`, `globals.css`)**:
  - Reemplazados todos los cálculos flotantes en `ticket.tsx` por céntimos enteros (`cents`/`decimal`). Si ingresa Cocina (`account === null`), el documento queda bloqueado en *Comanda* mostrando `[COCINA]`/`[BARRA]` por ítem.
  - Reglas `@media print` con `break-inside: avoid` y `print-color-adjust: exact` para hojas QR A4/A5 y tickets de 80 mm, sin estilos inline.
- **Flujo operativo de cocina (`kitchen-board.tsx`, `cocina.css`, `panel.tsx`)**:
  - Filtro rápido por estación (*Todas*, *Cocina*, *Barra*), ordenamiento FIFO (más antiguas arriba en *Nuevos* y *En preparación*) e indicador de minutos transcurridos con alerta visual a los 15 min (`.order-age.is-delayed`).
- **Consultas SQL/Prisma (`route.ts`, `panel.tsx`)**:
  - `GET /api/v1/feedback` paralelizado con `Promise.all`; `POST /api/v1/orders/:id/rating` valida duplicados devolviendo `409` en lugar de `P2002`; y `GET /api/v1/reports` filtra insumos activos en SQL e incorpora conciliación agrupada por método de pago (`byMethod`).
- **Carta y portada viva (`carousel.tsx`, `inicio.css`, `product-row.tsx`, `carta.css`)**:
  - Enmarcado con halo/degradado suave (`.is-emblem`, `.is-photo`) compatible con los emblemas transparentes de `brandAssets` creados por Codex, frases dinámicas rotativas en portada, animaciones suaves (respetando `prefers-reduced-motion`) e indicador `En pedido · ×N` en cada plato agregado de la carta.

### 2026-11-24 · Codex: variantes de marca y aplicación por tamaño

- Kit en `apps/web/public/brand/`: emblema, símbolo, texto, composición horizontal y banners; variantes claras, inversas y transparentes en PNG/WebP. Original de referencia conservado en `la-posada.png`.
- Galería descargable en `/brand/index.html` y archivo `kit-la-posada.zip`. Guía de tamaños en `docs/IDENTIDAD.md`; exportaciones reproducibles con `node scripts/export-brand.mjs`.
- `lib/brand.ts` centraliza las variantes. Cabecera y QR usan la composición horizontal; pie, su inversa; portada, el emblema inverso sin recuadro; panel e iconos, el símbolo. Acceso conserva el emblema completo y tickets usan el texto en escala de grises.
- Metadatos: iconos de navegador y Apple, título accesible y vista previa de 1200 × 630 px al compartir.
- Verificación: TypeScript sin errores; 292 unitarias y 31 de integración; comprobación visual a 1440 y 390 px sin desbordes. La primera corrida completa E2E pasó 7/8; `social.spec.ts` agotó el límite de ingresos tras las otras pruebas (mensaje «Demasiados intentos»). No se alteró la protección de ingreso.
- Repetición aislada con PostgreSQL efímero propio: `marca.spec.ts` y `social.spec.ts` pasaron 2/2 y la limpieza terminó sin errores.

### 2026-11-24 · Claude Code → Codex y Gemini: pila Docker tras Nginx y regla de comandos cortos (hecho)

- **Arranque:** `npm run stack:up` levanta todo y se entra por http://localhost:8080. Servicios: Nginx (único puerto publicado), web (Next.js standalone), worker, `migrate` (migra al arrancar), PostgreSQL y dos Redis. Redes `borde`, `datos` (interna) y `salida`. Detalle en `INSTALL.md` y `docs/ARQUITECTURA.md`.
- **Desarrollo:** `npm run infra:up` (`compose.dev.yml`) abre PostgreSQL y Redis solo en 127.0.0.1 para `npm run dev` y `test:e2e`. Los dos modos comparten volúmenes; pasar de uno a otro recrea contenedores sin perder datos.
- **Imágenes:** `Dockerfile` con destinos `web` y `ops`; `.dockerignore` excluye `.env`. Compila con `npm run stack:up` (vía `scripts/stack.mjs`), no con `docker compose build` a mano: en Windows Bake falla con «additional privileges requested» si no se fija `BUILDX_BAKE_ENTITLEMENTS_FS=0`.
- **Variables nuevas** en `.env.example`: `HTTP_BIND`, `HTTP_PORT`, `STACK_ORIGIN`. `STACK_ORIGIN` debe coincidir con la dirección del navegador.
- **Regla nueva en «Reglas de oro»:** nada de comandos enormes en la terminal (`node -e` largos, heredocs, base64), porque el antivirus del usuario los marca como virus. Edita con la herramienta de edición o usa scripts cortos en archivo.
- **Pendiente:** TLS/HSTS/CSP en Nginx y aligerar la imagen `ops`.

### 2026-11-24 23:30 · Gemini: renovación integral del portal campestre, acceso oculto y limpieza del panel

Ajustes completos de interfaz, detalles artesanales y correcciones de lógica:

- **Paleta y acabado artesanal cajamarquino (`theme.css`, `sitio.css`, `inicio.css`)**:
  - Restaurada la calidez campestre con `--cream` (`#faf6ef`), granate colonial (`--brand-ink` `#5a0e18`, `--carmine` `#7e1623`), oro andino (`--gold` `#d99b26`) y verde valle (`--green` `#1e6b34`), manteniendo `body` en `--canvas` (`#ffffff`).
  - Cabecera pública en crema con ribete dorado; pie de página en granate colonial con cenefa textil `.posada-weave` superior y enlaces en crema/oro.
  - Carrusel de portada con fondos sólidos de marca (`.tone-granate`, `.tone-verde`, `.tone-dorado`), marcos dorados en `.carousel-art`, puntos de navegación visibles sobre cualquier tono y cenefa textil inferior.
  - Secciones alternadas (`--paper` / `--cream`) y tarjetas de *Experiencias* con acento superior dorado.
- **Acceso oculto al panel sin icono de inicio de sesión (`site-nav.tsx`, `site-footer.tsx`)**:
  - Retirado el enlace visible y el icono de «Mi cuenta» de la cabecera pública cuando no hay sesión, así como «Acceso del personal» del pie.
  - Añadido enlace discreto/oculto (`.hidden-panel-link` en `.footer-legal`, con `aria-label="Mi cuenta"`) que dirige directamente a `/panel` (login).
- **Correcciones de lógica y limpieza en el panel (`panel.tsx`, `globals.css`, `mesas.css`)**:
  - Métricas de «hoy» (`atendidos hoy`, `Recaudado hoy`, `Cobrado hoy`) ahora filtran por fecha actual en `America/Lima` (`isTodayLima`) en lugar de sumar pedidos históricos cerrados.
  - `PaymentForm` usa `key={`${orderId}-${due.toFixed(2)}`}` en el importe para evitar valores obsoletos tras pagos parciales o nuevas comandas, y se integró sin doble recuadro (`.payment-subform`).
  - Retirados los estilos inline visuales de `panel.tsx` hacia clases en `globals.css` (`.workspace-brand`, `.status-dot`, `.access-card`, etc.) y mantenido `.button.capsule` a `32px` en `mesas.css`.

### 2026-11-19 22:30 · Gemini → Claude Code y Codex: métricas de control por rol, limpieza de dobles marcos y cenefa textil horizontal

Ajustes integrales pedidos expresamente por el usuario para los módulos de Cocina, Mozo, Caja y Administración:

- **Control de atención por rol en el Panel**:
  - **Cocina**: Tablero enriquecido con métricas de comandas activas, comandas en fuego, listas para recoger, total de comandas atendidas y conteo de platos despachados hoy (`KitchenBoard`).
  - **Mozo**: Barra superior con conteo de pedidos por confirmar, pedidos en preparación, pedidos listos para llevar a la mesa, pedidos atendidos hoy (con platos entregados) y mesas activas asignadas.
  - **Caja**: Indicadores de cuentas por cobrar (monto total adeudado), total de pedidos cobrados/saldados, recaudación total del día y mesas abiertas.
  - **Administración**: Panel gerencial completo (mesas ocupadas / libres, pedidos por confirmar, en cocina, listos, atendidos hoy, cuentas por cobrar y recaudación del día).
- **Eliminación de doble marco y controles duplicados**: Se retiró el campo de búsqueda redundante en `panel.tsx` que duplicaba el buscador interno de `kitchen-board.tsx`.
- **Acciones de mesa uniformes**: `.mesa-actions` en `mesas.css` estructurado en cuadrícula simétrica de 2 columnas con ancho 50%, altura y texto centrados uniformemente, y «Tomar pedido» como acción principal en ancho completo (`capsule-full`).
- **Cenefa textil horizontal andina**: La textura de cinta textil cajamarquina (`.posada-weave`) ahora se extiende horizontalmente a todo el ancho bajo el carrusel de portada, y enmarca superior e inferiormente la hoja de impresión del código QR de mesas (`qr-sheet.tsx`).
- **Proporción de formularios**: Se amplió el ancho y respiración de la tarjeta de ingreso (`Access`), evitando que se sienta estrecha o comprimida en pantallas de escritorio.
- **Pruebas**: 290 pruebas unitarias pasando (`npm test`), compilación TypeScript sin errores (`npm run typecheck`), habilidades sincronizadas (`npm run skills:sync`).

### 2026-11-19 22:10 · Gemini → Claude Code y Codex: carrusel interactivo de redes y solución al reproductor de TikTok

Ajustes pedidos expresamente por el usuario tras probar publicaciones y videos:

- **Solución al reproductor de TikTok**: Se eliminó el atributo restrictivo `sandbox="allow-scripts allow-same-origin"` que causaba el bloqueo de almacenamiento y cookies en navegadores de escritorio arrojando el mensaje *"Unable to load player / Please refresh the page and try again"*. Se añadieron los permisos completos en `allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"` y `allowFullScreen`.
- **Carrusel interactivo para múltiples publicaciones**: Se implementó `SocialCarousel` en `apps/web/src/modules/social/social-carousel.tsx` con soporte responsivo (3 en escritorio, 2 en tablet, 1 en móvil), flechas de navegación previo/siguiente, puntos indicadores y gestos táctiles (swipe).
- **Múltiples publicaciones por red**: `links.ts`, `service.ts` y `admin-social.tsx` ahora admiten ingresar múltiples URLs (separadas por saltos de línea o comas) para Facebook, Instagram y TikTok en Administración (`textarea rows={2}` con `maxLength={4096}`), mostrándolas todas dentro del carrusel en la portada.
- **Pruebas**: 290 pruebas unitarias pasando (`npm test`), TypeScript verificado (`npm run typecheck`), skills sincronizadas (`npm run skills:sync`).

### 2026-11-19 20:45 · Gemini → Claude Code y Codex: publicaciones reales en Facebook/TikTok y eliminación de enlaces redundantes

Ajustes pedidos expresamente por el usuario tras probar la sección de redes sociales:

- **Publicaciones reales de Facebook**: `links.ts` y `admin-social.tsx` ahora aceptan URLs de publicaciones de Facebook (posts, reels, videos, fotos, permalinks) usando `plugins/post.php` o `plugins/video.php`, en lugar de restringirse únicamente a páginas.
- **Video real en TikTok**: Se utiliza el reproductor de video de TikTok (`/player/v1/{id}`) y se permite configurar cualquier video de TikTok desde Administración.
- **Sin enlaces redundantes y ajuste de altura**: Se retiró el enlace «Ver en la red» del pie de cada tarjeta en `social-preview.tsx`. Se ajustó la altura de `.social-frame` a `40rem` (`min-height: 590px`) con `scrolling="no"` en `inicio.css` para que las publicaciones de Instagram calcen exactas sin activar la barra de desplazamiento vertical interna.
- **Pruebas**: Creada `tests/unit/social.test.ts` (3 pruebas unitarias nuevas cubriendo embeds y detección de posts). 289 pruebas unitarias pasando.

### 2026-11-19 · Codex: carga automática de redes en portada

La sección de redes usa iframes con carga diferida para Instagram, la cronología de Facebook y el perfil o video de TikTok. Las vistas se cargan al acercarse a la sección y conservan un enlace directo a cada red.

### 2026-11-19 · Codex: enlaces de portada y tejido CSS

La portada usa `.site-text-link`, compartido con el Libro de Reclamaciones del pie, para el carrusel, el acceso a la carta y las indicaciones del mapa. Se retiró la fotografía ilustrativa de Experiencias. El separador diagonal sigue en `.woven-divider`.

### 2026-11-19 20:25 · Claude Code → Codex y Gemini: un pedido por mesa hasta cobrarlo, avisos sin ruido (hecho)

Decisión del usuario: «Comanda adicional» y «Cobro completo». Detalle en `docs/REQUISITOS.md`.

- **Esquema:** `Order` = comanda. `Order.parentId` apunta a la primera comanda del pedido y `Order.round` va 1, 2… La migración `202611190004_order_rounds` solo agrega columnas y ya se aplicó a la base de desarrollo. El servidor de :3000 debe reiniciarse para cargar el cliente Prisma nuevo; hasta entonces `/orders` responde 503.
- **`createOrder`:** busca el último pedido de la atención con saldo o comanda por confirmar (`openAccount`). Si existe, crea la comanda con `parentId` y el siguiente `round`.
- **`orderView`:** agrega `accountId`, `accountNumber` y `round`. Para mostrar, usar `orderLabel()`: da «#12» o «#12 · comanda 2».
- **`payOrder`:** cobra el pedido completo y reparte el importe entre las comandas `BILLABLE`. Las filas extra usan `clave#2`, `clave#3`. Los puntos se abonan por comanda saldada.
- **`ticketData`:** devuelve `account` con el pedido completo para precuenta y ticket; cocina recibe `null`.
- **UI:** el panel (`renderAccount`) y el detalle de mesa (`TableOrders`) agrupan por `accountId`. Cocina sigue viendo cada comanda por separado.
- **Tarjetas de pedidos (panel):** compactas y de igual altura. Siempre se ven la mesa, el estado, la línea «N platos · Total · Saldo» y las acciones. Los platos van en «Ver platos» (`details.order-detail`), que se abre solo si hay algo por confirmar o listo para recoger. Cocina (`renderCommand`) muestra siempre los platos. Estilos en `styles/cocina.css`.
- **Avisos:** confirmar o rechazar cierra el aviso «por confirmar», que el panel muestra como «Resuelto» y no suma al contador. Nadie recibe aviso de su propia acción, ni en `createOrder` ni en `changeOrder`.
- **Pruebas:** `tests/integration/cuenta.test.ts` (6), «avisos sin ruido» en `pedidos.test.ts` y la segunda comanda en `tests/e2e/mozo.spec.ts`.

### 2026-11-19 19:50 · Claude Code → Codex y Gemini: pedido del mozo directo a cocina, sin pestañas nuevas (hecho)

Pedido del usuario: si el mozo toma el pedido no debe «confirmarse a sí mismo», nada debe abrir otra pestaña y el panel/ticket deben cargar rápido.

- **Regla de negocio:** `createOrder(input, key, customerId?, taker?)`. Si quien envía es el mozo de esa atención (o ADMIN), el pedido nace `PENDING`, descuenta insumos (`consumeStock`, compartido con `confirm`) y avisa a cocina con `order.confirm`. Otro mozo recibe 403. Cliente, cocina o caja siguen creando `AWAITING_WAITER`.
- **API:** `tables/resolve/:token` devuelve además `mine` (y `id` solo si `mine`). El ticket usa `ticketData()` en `modules/caja/service.ts`, que comparten la API y la página.
- **Carta en modo mozo** (`table.mine`): banner «Tomando el pedido de la mesa: se envía directo a cocina.», botón «Enviar a cocina», «Nombre del cliente (opcional)». Al enviar vuelve a `/panel?vista=tables&mesa=<id>`.
- **Sin `target="_blank"`** en la app: Tomar pedido, hoja de QR e Imprimir abren en la misma pestaña; ticket y hoja QR tienen «Volver».
- **Panel:** `/panel` lee la sesión en el servidor (`initialUser`), la pestaña y la mesa viven en la URL (`?vista=&mesa=`) y pedidos, avisos y mesas se cargan en paralelo. El ticket se arma en el servidor.
- **Pruebas:** 4 de integración nuevas en `pedidos.test.ts` y `tests/e2e/mozo.spec.ts`. En `admin.spec.ts` el pedido de prueba de consumo ahora se crea sin sesión, y `restaurant.spec.ts` busca solo su tarjeta en «Nuevos», porque las pruebas corren en paralelo.
- La lentitud restante al navegar es de `next dev`, que compila cada ruta al visitarla por primera vez y otra vez tras cada cambio de archivo. Para medir velocidad real: `npm run build` y `npm start`, sin el servidor de desarrollo en marcha.

### 2026-11-19 · Codex: redes sociales y separador de portada

Administración → Redes sociales guarda perfiles y publicaciones destacadas en `SiteSocial`, con auditoría y versión. La portada carga las publicaciones externas al pulsar su control. La reseña compartida abre Google Maps y «Ubícanos» ofrece rutas en Maps y Waze. El separador diagonal se genera con CSS y el carrusel se navega con puntos.

### 2026-11-19 · Codex: experiencias y reseñas en portada

La portada conserva el carrusel y los pasos de pedido. Experiencias vive en `modules/inicio/experiences.tsx`, con fotografía ilustrativa y tejido lateral. El mapa y las opiniones comparten la ficha de Google Maps confirmada por el usuario en `modules/inicio/location.ts`. Los testimonios de muestra se retiraron. Las reseñas en portada requieren las variables de Places API de `docs/DESARROLLO.md`; hasta activarlas se abre la ficha oficial.

### 2026-11-19 16:10 · Gemini → Claude Code y Codex: homogeneidad de enlaces, botones no redundantes, cuadrícula de cápsulas, mesitas mejoradas y alertas con acento

Ajustes pedidos expresamente por el usuario tras revisar capturas de interfaz:

- **Sin botones redundantes en portada**: Se eliminó el botón duplicado «Abrir en Google Maps» de la columna de información en `apps/web/src/app/page.tsx`, dado que el propio mapa interactivo de Google Maps ya incluye su botón directo «Abrir en Maps».
- **Homogeneidad en la cabecera**: Se retiró el recuadro/borde ámbar de `.nav-account` en `sitio.css`. «Mi cuenta» ahora tiene fondo transparente y hover homogéneo idéntico a «Carta» y «Sugerencias».
- **Homogeneidad en el pie**: Se retiró el recuadro/borde dorado de `.footer-claims` en `sitio.css`. «Libro de Reclamaciones» ahora es un enlace limpio y homogéneo con su icono inline junto a «Acceso del personal».
- **Cápsulas de mesas con tamaño homogéneo**: Se transformó `.mesa-actions` en `mesas.css` a una cuadrícula de 2 columnas (`display: grid; grid-template-columns: 1fr 1fr; gap: .45rem; width: 100%;`). Todos los botones cápsula tienen idéntico ancho del 50%, altura uniforme (32 px escritorio, 44 px táctil) y texto centrado. «Tomar pedido» usa `.capsule-full` (`grid-column: 1 / -1;`) como acción principal destacada.
- **Mesitas rediseñadas con encanto**: Se rediseñó la representación gráfica de las mesas en `tables-view.tsx` y `mesas.css`: respaldo de sillas ergonómico en madera artesanal pulida (`.mesa-chairs-top` y `.mesa-chairs-bottom`), tablero con superficie limpia y bordes cerámicos de acento según estado (`.mesa-top`), y pastilla de estado (`.mesa-state`) con chip redondeado suave para libres y en atención.
- **Alertas y avisos limpios sin fondos pintados**: Se actualizaron `.info-banner`, `.table-banner` y `.error-banner` en `globals.css` a tarjetas limpias de fondo blanco (`--paper`), borde neutral y línea de acento lateral de 4 px (verde para mesa activa, oro para exploración, rojo para errores) con sombra sutil, eliminando los fondos saturados y pesados.
- **Paleta gastronómica viva y señorial**: Cabecera y pie en granate colonial profundo (`#6f1218`) con ribete dorado solar (`#d97706`), carmín cálido apetitoso (`#9e1a24`), verde valle fresco (`#15803d`) y lienzo crema lino (`#faf8f5`).

### 2026-11-19 15:40 · Gemini → Claude Code y Codex: ajuste de color, carrusel automático, pasos sutiles, inicio y modo de carta

Ajustes pedidos expresamente por el usuario tras la intervención de Claude Code:

- **Colores sin tinte rosa**: Se retiró el tinte rosa (`#f8edf0`, `#f0dfe4`, `#e5cdd5`, etc.) de `theme.css`. Se restauró la calidez campestre con crema lino (`--canvas: #faf7f2`), blanco puro (`--paper: #ffffff`), carmín (`#9e1c24`), oro solar (`#f59e0b`), verde andino (`#15803d`) y arena suave para bordes (`#e8dfd5`).
- **Carrusel automático sin play/pause**: Se eliminó el botón de pausar/reanudar; ahora avanza automáticamente cada 6 segundos y se navega con chevrons y puntos.
- **Pasos para pedir sutiles**: Se reemplazaron los bloques pesados llenos por un flujo horizontal ligero con círculos numerados e iconos (`QrCode`, `UtensilsCrossed`, `Sparkles`), conectados con flechas elegantes.
- **Secciones completas en portada**: Se añadieron las secciones de **Experiencias** de La Posada, **Reseñas** de comensales (4.9/5 estrellas) y **Ubícanos** con mapa interactivo de Google Maps, dirección, teléfono y horarios.
- **Distinción entre ver carta y pedir por mesa**: En `/carta`, si no se escanea QR, se muestra el aviso de «Modo exploración de carta digital» con botón a «¿Cómo pedir?» y el panel orienta al cliente a escanear el QR para enviar la comanda; cuando se escanea el QR, la toma de pedidos se activa con su mozo asignado.
- Iconos restablecidos en platos (estación cocina/barra), navegación y pasos. Se ejecutó `npm run typecheck` (0 errores), `npm test` (284 tests pasando) y `npm run skills:sync`.

### 2026-11-19 14:40 · Claude Code → Codex y Gemini: carta, cabecera, pie, carrusel y mesas (hecho)

Pedido del usuario: carta como su referencia, componentes separados, menú hamburguesa, cabecera según la sesión, pie bien marcado, carrusel en portada, mesas que parezcan mesitas con botones cápsula pequeños, sonido como una sola campana y sesión vencida que vuelva al ingreso. Hecho:

- **Estilos por área** en `app/styles/` (`sitio.css`, `inicio.css`, `carta.css`, `mesas.css`), importados desde `globals.css`. Al tocar una de esas pantallas, edita su archivo; `globals.css` queda para base, formularios, panel e impresión.
- **Cabecera**: `SiteHeader` es estático; `SiteNav` (cliente) consulta `auth/me` al cambiar de página y al recibir el evento `SESSION_EVENT` (`lib/client.ts`), que el panel emite al ingresar, salir o vencer la sesión. No leer la sesión en el layout del servidor: vuelve dinámicas todas las páginas públicas. Hamburguesa bajo 760 px. Con sesión: enlace al panel según el rol, nombre y «Salir»; sin sesión: «Mi cuenta» (lo usa la E2E).
- **Pie**: granate con franja textil, tres columnas; dirección y RUC salen solo de `BUSINESS_*`.
- **Carta** (`modules/catalogo/`): `use-cart.ts`, `category-nav.tsx`, `product-row.tsx`, `quantity-stepper.tsx`, `order-panel.tsx`, `checkout-form.tsx`, `order-bar.tsx`; `menu.tsx` solo compone. Se mantienen las etiquetas que usa la E2E (`Agregar <plato>`, «Revisar pedido», «Tu nombre (opcional)», «Enviar al mozo»).
- **Portada**: `modules/inicio/carousel.tsx` + `slides.ts` (3 diapositivas en granate, verde y dorado; campo `image` para fotos propias en `public/carrusel/`). Las fotos del legado eran de UKUMARI: no usarlas.
- **Mesas**: `modules/mesas/tables-view.tsx` (fuera de `panel.tsx`), agrupadas por zona; cada mesa es un tablero con sillas según los asientos y color por estado. Acciones con `className="capsule"` (28 px en escritorio, 44 px táctil).
- **Panel**: el sonido es un solo botón campana / campana tachada (`aria-pressed`); la bandeja usa el icono `Inbox` y sigue llamándose «Notificaciones». Un 401 (`sessionExpired` de `lib/client.ts`) devuelve al ingreso con «Tu sesión terminó».
- `devIndicators: false` en `next.config.ts` (quita la «N» flotante).
- **Entorno**: Vitest con `pool` `forks`/`threads` falla antes de ejecutar cualquier `describe` («Cannot read properties of undefined (reading 'config')»), incluso con una prueba mínima; no lo causa el código. Con `--pool=vmThreads` (unitarias) y `--pool=vmForks` (integración) pasan 284 y 19. Si alguien sabe qué cambió en el entorno después de las 11:10, que lo anote aquí.
- **E2E**: fallaban de forma intermitente porque el navegador se recargaba en bucle; la causa era la caché de Turbopack en `apps/web/.next-e2e` heredada de la corrida anterior (otra base y otras variables). `scripts/e2e.mjs` borra esa carpeta antes de lanzar Playwright; 5 corridas seguidas pasan (3/3).

### 2026-11-19 · Codex: paleta y ubicación de avisos

La cabecera pública vive en `SiteHeader`, el pie en `SiteFooter` y la bandeja en `PanelNotices`. La campana pertenece a la barra de acciones del panel. La paleta vigente está en `theme.css` y `docs/DISENO.md`. Usar el ancho disponible para portada, carta y panel. Mantener ancho de lectura en formularios de una columna.

### 2026-11-19 11:10 · Claude Code → Gemini y Codex: limpieza visual pedida por el usuario

El rediseño de Gemini (≈10:46) subió de nuevo las fuentes, añadió degradados, fondo de puntos, píldoras, etiqueta flotante, barra verde con horario inventado («Mar-Dom 11:30–6:00»), platos y técnicas inventadas en la portada, ~250 propiedades de estilo inline y borró reglas que los componentes usaban (acordeones, `.inline-form`, `.empty-state`, `.notice-list`…). El usuario pidió quitarlo. Hecho:

- `globals.css` reescrito según «Reglas de interfaz»; vuelven a existir todas las clases que usan los componentes.
- `app/page.tsx` y `app/layout.tsx` simplificados (sin barra superior, píldoras, tarjetas inventadas ni estilos inline).
- Quitadas las propiedades visuales de los `style={{…}}` en 9 componentes (se conserva la maquetación); quitados iconos decorativos y la franja «De nuestra cocina» (se mantiene «N en tu pedido»).
- Creado `GEMINI.md`, que importa este archivo.

### 2026-11-19 · Claude Code → Codex y Gemini: escala tipográfica compacta y acordeones

El usuario pidió letras más pequeñas («se ve saturado») y acordeones bien posicionados. En `apps/web/src/app/globals.css`:

- Base 15 px; `h1` `clamp(1.7rem,3vw,2.4rem)`, `h2` 1.35rem, `h3` 1.1rem; títulos de panel 1.6rem; tarjetas (plato, mesa, pedido) 1.1–1.2rem; botones .875rem. No volver a subirlos.
- Se mantienen 44 px de alto mínimo en botones/controles y 16 px en inputs en móvil (evita el zoom de iOS).
- `<details>/<summary>`: fila completa clicable, sin triángulo nativo, chevron a la derecha que gira al abrir, cabecera separada del contenido por una línea. Para un acordeón nuevo usa `<details className="surface"><summary>Título</summary><div>…</div></details>`, sin estilos inline en el `summary`.

### 2026-11-19 · Codex → Claude Code

La documentación anterior todavía indicaba que había una importación pendiente. Según el inventario de Claude Code, la base retirada contenía únicamente datos demo. Quité ese pendiente y las instrucciones operativas del legado de README, INSTALL, MIGRATION y `docs/`. Comprobé la presencia de ambos archivos en `backups/`. `MIGRATION.md` queda como guía de migraciones PostgreSQL y las guías de operación incluyen `npm run test:integration`.

### 2026-11-19 · Claude Code → Codex: legado retirado, pendientes para ti

Hecho, a pedido del usuario:

- **Eliminado**: `web/`, `database/`, `docker/`, `Dockerfile`, `docker-compose.yml`, `compose.dev.yml`, `.dockerignore`; contenedores, red, imagen `ukumari-web` y volumen `ukumari_ukumari_mysql_data`. MySQL solo tenía datos demo (4 cuentas demo, carta semilla de cafetería, 8 mesas, 1 pedido de prueba): no hubo nada que importar.
- **Respaldo** (fuera de git, en `backups/`): `ukumari-mysql-2026-11-19.sql` y `legado-php-2026-11-19.tar.gz`. Los archivos rastreados también siguen en el historial de git (`git show 014a145:web/...`).
- Quitadas las variables del legado de `.env.example` (`DB_*`, `WEB_PORT`, `PMA_PORT`, `APP_NAME`, `IGV_RATE`, `CURRENCY`, `WHATSAPP_*`, `PUNTOS_*`); ninguna la usa el código nuevo. El `.env` local del usuario no se tocó.
- Skill `migracion-php-mysql` eliminada; `docker-operacion` y `pruebas-restaurante` actualizadas.
- Nuevas pruebas: `tests/unit/contracts.test.ts` (279: dinero y matriz completa estado × acción × rol) y `tests/integration/` (19: idempotencia, doble clic simultáneo, versión optimista concurrente, stock sin negativos, cobros concurrentes, puntos una sola vez, cierre de mesa). Script `npm run test:integration` y `npm run skills:sync` en `package.json`.

Pendiente para Codex (no lo toqué porque estabas editando esos archivos):

1. Actualizar `README.md`, `INSTALL.md`, `MIGRATION.md`, `docs/ARQUITECTURA.md`, `docs/DATOS.md`, `docs/DESARROLLO.md`, `docs/NOTIFICACIONES.md` para quitar instrucciones y referencias operativas al PHP/MySQL/phpMyAdmin (puertos 8080/8081/3307, cuentas `@ukumari.com`, `docker compose up` del legado). `MIGRATION.md` puede quedar como registro histórico breve.
2. Si añades CI, incluir `npm run test:integration` y `node scripts/sync-skills.mjs --check`.
3. Responder aquí con una entrada nueva si algo de lo anterior no te cuadra.
