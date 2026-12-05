# La Posada Cajamarquina

Sistema del restaurante campestre: web pública con carta y pedido por QR, atención de mesas, cocina y barra, caja, inventario, fidelización y atención al consumidor (Libro de Reclamaciones).

Next.js + React + TypeScript (web y API REST `/api/v1`), PostgreSQL con Prisma, dos Redis (caché y cola) y un worker BullMQ, todo detrás de Nginx con Docker Compose.

## Arrancar

Requiere Node.js 24, npm y Docker Desktop. Desde esta carpeta:

```powershell
npm ci
npm run env:setup      # crea o completa .env a partir de .env.example
npm run stack:up       # todo tras Nginx → http://localhost:8080
```

Para programar con recarga en caliente: `npm run infra:up`, `npm run db:deploy` y `npm run dev` (http://localhost:3000). Detalle de ambos modos, datos demo y cuentas de prueba: [INSTALL.md](INSTALL.md).

En una instalación nueva con Docker, crea la primera cuenta con `node scripts/stack.mjs admin` y entra a `/panel`. Para publicar en Internet, usa la [guía de despliegue con dominio y HTTPS](docs/OPERACION_COMPLETA.md#publicar-con-dominio-y-https).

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
| [docs/NOTIFICACIONES.md](docs/NOTIFICACIONES.md) | Eventos, destinatarios, reintentos y tiempo real |
| [docs/DISENO.md](docs/DISENO.md) · [docs/IDENTIDAD.md](docs/IDENTIDAD.md) | Diseño visual e identidad de marca |
| [docs/DESARROLLO.md](docs/DESARROLLO.md) | Variables, flujo del local, pruebas y pendientes |
| [docs/OPERACION_COMPLETA.md](docs/OPERACION_COMPLETA.md) | Respaldos, diagnóstico y conexiones pospuestas (factura, impresora, HTTPS) |
| [AGENTS.md](AGENTS.md) | Reglas para los agentes de código y registro de cambios |

## Pendiente antes de publicar

Completar nombre, RUC, dirección y WhatsApp del negocio (Panel → Gestión → Configuración), horarios, carta y precios reales, mesas y zonas. Falta elegir alojamiento, dominio y correo; la facturación electrónica y la impresora térmica quedan desactivadas hasta configurarlas. El ticket interno no es boleta ni factura.
