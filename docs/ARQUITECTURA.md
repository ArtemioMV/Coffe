# Arquitectura del proyecto

Estado: arquitectura implementada y ampliada el 25 de noviembre de 2026 conservando Next.js. El alcance, las adaptaciones y la verificación se registran en [IMPLEMENTACION_ARQUITECTURA.md](IMPLEMENTACION_ARQUITECTURA.md). Por decisión del usuario se opera con ticket interno; las conexiones fiscales y el dominio se activarán cuando se definan. Las impresoras térmicas de red se registran en el panel y las atiende un agente en el local (ver OPERACION_COMPLETA.md).

## Stack y responsabilidades

Monolito modular en TypeScript, con proceso web y worker independiente compartiendo módulos de negocio. Una base de reglas y tareas lentas separadas de la atención de pedidos.

| Capa | Selección | Motivo y límite |
|---|---|---|
| Web y servidor | React + Next.js App Router + TypeScript | Páginas públicas renderizadas y paneles interactivos; dominio fuera de componentes |
| Runtime/paquetes | Node.js 24 + npm workspaces | Lockfile compartido y versiones verificadas al construir |
| UI | Tailwind CSS, Button compartido y componentes propios | Patrones de composición con Slot/CVA; panel lateral mediante dialog nativo |
| Iconos y avisos | Lucide React, bandeja persistente y mensajes de estado | Iconos funcionales y avisos accesibles con SSE |
| Formularios | Formularios React/HTML + Zod | Validación de contratos en servidor; sin React Hook Form instalado |
| Datos en cliente | fetch mediante lib/client.ts + hooks React | Reconsulta tras mutaciones y eventos; sin TanStack Query instalado |
| Estado local | Hooks React y carrito persistido por mesa | Estado limitado a cada componente; sin Zustand |
| Tablas/reportes | HTML semántico, usePaged/Pagination y CSV | Paginación local sobre consultas acotadas; sin TanStack Table ni Recharts |
| Identidad | Sesiones opacas de servidor y bcrypt | Tokens hasheados, cookie HttpOnly, revocación y recuperación por correo |
| Persistencia | PostgreSQL + Prisma ORM | Integridad, transacciones y esquema versionado |
| Caché | Redis | Catálogo/configuración pública con TTL; sin autoridad sobre precios/pagos |
| Tareas | BullMQ + worker Node.js | Reintentos de correo, notificaciones y escalamiento; eventos durables en PostgreSQL |
| Tiempo real | SSE + comandos HTTP | Servidor → navegador, con reconexión y recuperación |
| Entrada pública | Nginx + TLS | Proxy inverso, límites y acceso único |
| Entornos | Docker Compose y CI/CD | Desarrollo, staging y producción aislados |
| Calidad | TypeScript, Vitest y Playwright | Tipos y código sin referencias locales sobrantes; dominio, integración y navegador |

Selección orientada al restaurante, evitando librerías duplicadas. Fijar versiones estables y compatibles en lockfile al implementar; este documento no ordena instalar automáticamente la última versión.

Referencias: [Next.js](https://nextjs.org/docs/app/guides/self-hosting), [shadcn/ui](https://ui.shadcn.com/docs), [Tailwind](https://tailwindcss.com/), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview), [React Hook Form](https://react-hook-form.com/), [Zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Better Auth](https://better-auth.com/docs/introduction), [BullMQ](https://docs.bullmq.io/), [Vitest](https://vitest.dev/) y [Playwright](https://playwright.dev/).

## Next.js, API REST y PostgreSQL

**Decisión confirmada:** frontend React con Next.js App Router y backend TypeScript en Route Handlers REST bajo `/api/v1`. Módulos de dominio independientes de la interfaz, contratos Zod compartidos y Prisma como único propietario del esquema. Sesiones opacas en servidor; permisos y validación en cada operación. No se usará una conexión a base desde el navegador.

**PostgreSQL es la base; PostgREST queda fuera de la primera versión.** [PostgREST genera una API desde PostgreSQL](https://docs.postgrest.org/en/stable/). Añadirlo exigiría definir roles/políticas de base y su límite con las operaciones transaccionales; no sustituye por sí solo los servicios de negocio.

## Red prevista

```mermaid
flowchart LR
    U[Cliente y personal] -->|HTTPS 443| N[Nginx]
    N --> A[Next.js web y API]
    A --> P[(PostgreSQL)]
    A --> R[(Redis: caché y cola)]
    W[Worker] --> P
    W --> R
    W --> E[Correo y proveedores]
    W --> A
```

Nginx será el único servicio publicado en producción: 443 y, si corresponde, 80 para redirección/validación TLS. Next.js, PostgreSQL y Redis en red privada sin `ports` hacia Internet. Administración de base por túnel/VPN o acceso local restringido.

**Implementado (2026-11-24), por ahora solo HTTP:** `compose.yml` levanta Nginx (único puerto publicado, `127.0.0.1:8080` por defecto), web (Next.js standalone), worker, `migrate` (migraciones al arrancar; se retira al terminar), PostgreSQL y un Redis (cola persistente + caché con vencimiento; antes eran dos, unidos el 2026-12-08). Usa tres redes: `borde` (Nginx ↔ web), `datos` (interna, sin salida: web, worker, base y Redis) y `salida` (web y worker hacia SMTP/Google). `compose.dev.yml` solo abre PostgreSQL y Redis en `127.0.0.1` para desarrollar con `npm run dev`; nunca se usa en producción. Nginx resuelve `web` con el DNS interno de Docker (`resolver 127.0.0.11`), así que tolera que el contenedor se recree.

«Ocultar puertos» significa evitar su publicación y filtrar red, no solo quitar números de URLs. Complementar proxy con firewall, credenciales y mínimo privilegio. Next.js recomienda proxy inverso al autohospedar; para SSE deshabilitar buffering en ruta de eventos y ajustar timeouts/heartbeats. [Guía oficial](https://nextjs.org/docs/app/guides/self-hosting).

Worker → web representa señal interna autenticada o distribución mediante Redis; eventos reconstruibles desde PostgreSQL. Con varias instancias, distribuir señales sin depender de memoria local.

## Módulos

`modules/administracion/panel.tsx` coordina sesión, navegación y actualización. Las vistas se ubican en su dominio: `identidad/access.tsx`, `identidad/users-view.tsx`, `pedidos/orders-view.tsx`, `catalogo/catalog-admin.tsx`, `inventario/inventory-view.tsx`, `reclamaciones/feedback-view.tsx` y `reportes/overview.tsx`. Caja conserva sus componentes propios. No se concentra toda la interfaz en el coordinador.

Infraestructura compartida de servidor: `lib/transaction.ts` contiene `serial()` y sus reintentos; `lib/actor.ts` define el actor autorizado. `pedidos/order-model.ts` contiene la proyección segura, el include Prisma y los estados cobrables. Los servicios de cuentas, caja y configuración consumen esas piezas sin importar el servicio de creación de pedidos. Una prueba de arquitectura detecta dependencias circulares de ejecución.

Identidad/permisos; catálogo; salón; pedidos/comandas; caja; fidelización; atención al consumidor (libro, sugerencias y valoraciones separados); notificaciones; administración/reportes/auditoría.

Los handlers autentican, validan y llaman al dominio; los servicios controlan permisos por recurso y transacciones. Prisma solo en servidor; el navegador no accede a PostgreSQL/Redis.

## Carpetas

```text
apps/
  web/src/
    app/                  Páginas Next.js y API REST /api/v1
    lib/                  HTTP, entorno, cliente y controles compartidos
    modules/
      administracion/     Panel y gestión
      identidad/          Sesiones, registro y recuperación
      catalogo/           Carta, carrito y caché
      mesas/              Atención y QR
      pedidos/            Estados, autorización e idempotencia
      cocina/             Evolución de estaciones y comandas parciales
      caja/               Pagos y tickets
      inventario/         Evolución de recetas y movimientos
      notificaciones/     Bandeja y outbox
      reclamaciones/      Hojas, constancias y sugerencias
  worker/src/             BullMQ, correo y recordatorios
packages/
  database/               Cliente Prisma, esquema, SQL y semilla local
  contracts/              Contratos Zod, estados y utilidades monetarias
  ui/                     Componentes personalizables compartidos
infra/nginx/              Proxy inverso
scripts/                  Preparación del entorno local
tests/                    Reglas y pruebas de integración/navegador
docs/                     Arquitectura, API y operación
```

Las carpetas de evolución no suponen módulos terminados. En esta entrega el despacho REST central delega operaciones en servicios; al crecer cada área se separarán sus handlers manteniendo `/api/v1` estable.

## Redis y operación

Separar caché y colas en instancias Redis distintas en producción: caché con expulsión; colas con `noeviction`, persistencia y memoria monitorizada. Bases lógicas distintas no separan políticas de memoria. En desarrollo podrán compartir instancia con configuración compatible con colas.

TTL inicial propuesto: carta pública 60 segundos y configuración pública 300, invalidando tras cambios y con claves por local/versión. Checkout consulta precios/disponibilidad en PostgreSQL. No cachear respuestas personales públicamente ni usar caché para autorizar. Si falla Redis, carta consulta base con límites y eventos permanecen en outbox. Sin commit en PostgreSQL no hay confirmación de pedido.

Logs estructurados con ID de solicitud/pedido/evento, sin secretos o contenido personal de reclamos. Métricas: latencia, errores, conexiones, demora de outbox/colas, correo fallido y comandas sin atender. Endpoints separados de vida/preparación y estado degradado explícito.

Respaldos cifrados, copia externa y restauraciones verificadas. Objetivos propuestos: RPO 15 minutos y RTO 2 horas, condicionados a archivo WAL/recuperación puntual e infraestructura ensayada; un dump diario no cumple ese RPO. Definir retención y responsables antes de publicar.

## Seguridad y despliegue

Cookies de sesión `HttpOnly`, `Secure`, `SameSite`, expiración/revocación y protección CSRF/origen para mutaciones. Rol y propiedad en cada operación; límites de login/formularios, validación de cargas y escape de contenido. Secretos fuera de Git y variables públicas. Usuario de ejecución con menos permisos que migraciones. Auditar cambios de roles, precios, pagos, estados y respuestas al libro.

Pipeline: instalación desde lockfile → tipos/lint → pruebas → build → staging → respaldo/migración controlada → despliegue → salud y flujo principal. Migraciones una vez por release con credenciales propias; [sintaxis según versión de Prisma elegida](DATOS.md).
