# La Posada Cajamarquina

Sistema del restaurante campestre: web pública con carta y pedido por QR, atención de mesas, cocina y barra, caja, inventario, fidelización y atención al consumidor (Libro de Reclamaciones).

Next.js + React + TypeScript (web y API REST `/api/v1`), PostgreSQL con Prisma, un Redis (caché y cola) y un worker BullMQ, todo detrás de Nginx con Docker Compose.

## Arrancar

Usa Node.js 24, npm y Docker Desktop con el motor Linux. El mínimo de Node.js que admite el proyecto es 22.12. Desde esta carpeta:

```powershell
npm ci
npm run env:setup      # crea o completa .env a partir de .env.example
npm run stack:up       # todo tras Nginx → http://localhost:8080
```

En una instalación nueva con Docker, crea la primera cuenta con `node scripts/stack.mjs admin` y entra a `/panel`. Para publicar en Internet, usa la [guía de despliegue con dominio y HTTPS](docs/OPERACION_COMPLETA.md#publicar-con-dominio-y-https).

Para desarrollar con recarga en caliente, ejecuta `npm run infra:up`, `npm run db:deploy` y `npm run dev` para abrir [localhost:3000](http://localhost:3000). Si vas a probar correo o recordatorios, inicia `npm run worker` en otra terminal. Ambos modos comparten los volúmenes del equipo. [Instalación y datos de demostración](INSTALL.md)

## Configuración

| Entorno | Variables principales |
|---|---|
| Pila Docker | `STACK_ORIGIN` con el origen exacto del navegador. Nginx publica `127.0.0.1:8080` por defecto. |
| Desarrollo local | `APP_ORIGIN` para la web, `DATABASE_URL` y `POSTGRES_PORT` para PostgreSQL en `35432`, y `REDIS_URL` y `REDIS_PORT` para Redis en `36379`. |
| Integraciones | Correo, SUNAT, consulta de documentos, Google y HTTPS se configuran según la instalación. |

`.env.example` es la plantilla pública. `npm run env:setup` completa el `.env` local, conserva valores existentes y genera credenciales para las claves ausentes. En instalaciones con los puertos de desarrollo anteriores, `npm run env:setup -- --update-dev-ports` los migra y guarda un respaldo. `npm run env:setup -- --prune` retira variables obsoletas con respaldo previo. Guarda las credenciales reales solo en `.env`. [Variables por servicio](docs/DESARROLLO.md#variables)

## Usar el sistema

| Flujo | Dónde y cómo se usa |
|---|---|
| Carta y fotos | **Panel → Carta** muestra primero **Categorías** y luego **Platos y bebidas**, con buscador, filtro y paginación. **Agregar categoría** abre una ventana y **Agregar plato** abre un panel lateral con el editor de foto. La carta pública está en `/carta`. |
| Pedido, cocina y entrega | Abre una atención en **Mesas y QR**. El mozo toma el pedido desde el panel o confirma el que llega por QR. Cocina marca el plato en preparación y listo, y el mozo registra la recogida y la entrega. Los paneles se actualizan automáticamente, incluido el cierre de la atención. [Flujo de prueba](docs/DESARROLLO.md#probar-el-flujo-del-local) · [Notificaciones](docs/NOTIFICACIONES.md) |
| Cobro y arqueo | En **Caja**, abre el turno con el fondo inicial. **Exacto** consulta el saldo vigente. **Cerrar turno y arquear** abre una ventana para comparar lo contado con lo esperado. **Mis arqueos** abre un historial paginado con el detalle de cada cierre en un acordeón. [Pasos de caja](docs/DESARROLLO.md#cobrar-y-arquear) |
| Impresoras | En **Gestión del restaurante → Impresoras**, administración registra cada impresora térmica de red. Para cada una indica su IP del local, el papel (58 u 80 mm), qué estaciones imprime y si saca la precuenta o el ticket. La comanda se imprime sola al confirmarse el pedido; desde el ticket, **Enviar a la impresora**. Un agente en una PC del local (`scripts/print-agent.mjs`) recoge los trabajos. Si una impresora falla, se reintenta y se avisa a administración. [Instalar el agente](docs/OPERACION_COMPLETA.md#impresoras-del-local) |
| Pantalla completa y gestión | **Pantalla completa** amplía el panel operativo. Si falla la carga de **Gestión del restaurante**, el botón **Actualizar** vuelve a solicitar los datos. |
| Reclamos y sugerencias | El cliente puede enviar una hoja en `/libro-de-reclamaciones` y consultar su respuesta en el enlace privado con **Actualizar estado**. Administración la atiende en **Te escuchamos**, donde también ve las sugerencias y valoraciones. |

Los acordeones del panel dejan a mano los detalles de consulta, como platos, pagos registrados y arqueos anteriores. Los formularios cortos y las confirmaciones se abren en ventanas flotantes. Los formularios largos y las vistas amplias se abren en paneles laterales. Las listas que pueden crecer muestran el paginador cuando hay más de una página. El aviso de resultado aparece tras la respuesta del servidor.

## Pruebas

```powershell
npm run typecheck
npm test
npm run test:integration
npm run env:check
npm run secrets:scan
```

Para probar en navegador, instala Chromium con `npx playwright install chromium` y ejecuta `npm run test:e2e` con PostgreSQL local disponible. Playwright usa una base de demostración y una caché de compilación temporales, escucha en `127.0.0.1:3100` y deshabilita Redis. Si el puerto está ocupado, usa `npm run test:e2e -- --port=3126 --output=.cache/e2e-3126`. [Preparación y pruebas por módulo](docs/DESARROLLO.md#comandos)

## Dónde está cada cosa

```text
apps/
  web/                 Next.js: páginas, panel del personal y API REST
    src/app/           rutas (páginas y /api/v1) y estilos por área en app/styles/
    src/modules/       un módulo por dominio: catalogo, pedidos, mesas, caja, cuentas,
                       inventario, reportes, identidad, notificaciones, social, inicio…
                       (service.ts = reglas de negocio; *.tsx = pantallas)
    src/components/    piezas compartidas: cabecera, pie, panel lateral, paginación, WhatsApp
    src/lib/           cliente HTTP, transacciones, actor, entorno, límites de intentos, marca
    public/brand/      solo los logos e iconos que la web carga
  worker/              correos, avisos y recordatorios (BullMQ + outbox)
packages/
  contracts/           validaciones Zod y estados compartidos
  database/            esquema Prisma, migraciones y semilla
  ui/                  botón base
design/marca/          kit de marca (originales, PNG, galería index.html); no se publica
infra/nginx/           configuración de Nginx (HTTP y plantilla HTTPS)
scripts/               entorno, Docker, pruebas E2E, respaldos, marca, impresora
tests/                 unit/ · integration/ · e2e/
docs/                  requisitos, arquitectura, datos, API, diseño, operación
compose.yml            pila completa (solo Nginx publica puerto)
compose.dev.yml        abre PostgreSQL y Redis en 127.0.0.1 para npm run dev
compose.tls.yml        HTTPS con dominio y certificados reales
Dockerfile             imágenes web y ops (worker y migraciones)
```

## Documentación

| Documento | Contenido |
|---|---|
| [INSTALL.md](INSTALL.md) | Arranque en Docker o en modo desarrollo, verificación |
| [docs/ARQUITECTURA_RESTAURANTE.md](docs/ARQUITECTURA_RESTAURANTE.md) | Documento fuente: flujos de QR, mozo, cocina, caja, estados y módulos |
| [docs/IMPLEMENTACION_ARQUITECTURA.md](docs/IMPLEMENTACION_ARQUITECTURA.md) | Qué de ese documento está implementado y cómo |
| [docs/REQUISITOS.md](docs/REQUISITOS.md) | Alcance, roles, reglas de pedidos, pagos y reclamos |
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Stack, redes privadas, Nginx, Redis y operación |
| [docs/DATOS.md](docs/DATOS.md) | Modelo de datos, integridad y procedimiento de migraciones |
| [docs/API.md](docs/API.md) | Endpoints, autenticación, estados e idempotencia |
| [docs/SEO.md](docs/SEO.md) | Indexación, mapa del sitio, Search Console y Google Maps |
| [docs/NOTIFICACIONES.md](docs/NOTIFICACIONES.md) | Eventos, destinatarios, reintentos y tiempo real |
| [docs/DISENO.md](docs/DISENO.md) · [docs/IDENTIDAD.md](docs/IDENTIDAD.md) | Diseño visual e identidad de marca |
| [docs/DESARROLLO.md](docs/DESARROLLO.md) | Variables, flujo del local, pruebas y pendientes |
| [docs/OPERACION_COMPLETA.md](docs/OPERACION_COMPLETA.md) | Respaldos, diagnóstico, impresoras y agente del local, factura y HTTPS |
| [docs/FACTURACION_SUNAT.md](docs/FACTURACION_SUNAT.md) | Configuración y verificación de la facturación electrónica |
| [AGENTS.md](AGENTS.md) | Reglas para los agentes de código y registro de cambios |

## Pendiente antes de publicar

Completar nombre, RUC, dirección y WhatsApp en **Panel → Gestión del restaurante → Configuración**. Revisar los horarios en **Portada y redes**, además de la carta, los precios, las mesas y las zonas.

Elegir alojamiento y dominio, habilitar HTTPS y verificar Search Console. El mapa del sitio y la etiqueta de verificación los sirve la aplicación. La etiqueta se configura con `GOOGLE_SITE_VERIFICATION` en el entorno del servidor. [Guía de SEO y Google](docs/SEO.md)

Validar el envío real de correo y, si se van a usar, SUNAT y las impresoras térmicas. Para las impresoras: registrarlas en el panel, instalar el agente en una PC del local y hacer **Imprimir prueba** en cada una. El sistema permite emitir e imprimir tickets internos con el navegador mientras se configuran esas conexiones.
