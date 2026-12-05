---
name: docker-operacion
description: Operar el entorno local del restaurante en Windows/PowerShell (PostgreSQL y Redis con Docker Compose o PostgreSQL embebido, Next.js, worker, .env, respaldos de PostgreSQL, Nginx). Úsala para arrancar, detener, ver logs, resolver puertos ocupados, configurar variables de entorno o respaldar/restaurar la base.
---

# Entorno local y operación

Fuentes: `compose.yml`, `scripts/setup-env.mjs`, `scripts/postgres-local.mjs`, `infra/nginx/default.conf`, `.env.example`, `docs/DESARROLLO.md`.
Shell principal: **PowerShell** en Windows. La aplicación PHP + MySQL fue retirada el 2026-11-19; su respaldo está en `backups/` (fuera de git).

## Arranque

Dos modos; usan los mismos volúmenes y pasar de uno a otro solo recrea contenedores.

**Pila completa tras Nginx** (como producción, solo Nginx publica puerto):

```powershell
npm run env:setup
npm run stack:up      # construye imágenes (Dockerfile: web y ops), migra y levanta → http://localhost:8080
npm run stack:ps; npm run stack:logs; npm run stack:down   # down conserva volúmenes
```

Redes: `borde` (nginx↔web), `datos` interna sin salida (web, worker, migrate, postgres, redis), `salida` (web y worker hacia SMTP/Google). Variables: `HTTP_BIND` (127.0.0.1; 0.0.0.0 para celulares del local), `HTTP_PORT` (8080), `STACK_ORIGIN` (exactamente la dirección del navegador, o se rechazan los formularios).

**Desarrollo con `npm run dev`:**

```powershell
npm run infra:up      # compose.yml + compose.dev.yml: PostgreSQL y Redis abiertos solo en 127.0.0.1
#   alternativa sin Docker: node scripts/postgres-local.mjs  (datos en .cache/postgres; sin Redis)
npm run db:deploy
npm run db:seed       # SEED_DEMO=true solo en local
npm run dev           # http://localhost:3000
npm run worker        # otra terminal
```

| Servicio | Modo dev (`infra:up`) | Variable |
|---|---|---|
| Web/API Next.js | http://localhost:3000 | `APP_ORIGIN` |
| PostgreSQL | `127.0.0.1:55432` | `DATABASE_URL`, `POSTGRES_*` |
| Redis caché (`allkeys-lru`, 128 MB) | `127.0.0.1:56379` | `REDIS_CACHE_URL` |
| Redis colas (`noeviction`, AOF) | `127.0.0.1:56380` | `REDIS_QUEUE_URL` |

Los atajos usan `scripts/stack.mjs`: en Windows, Compose 5 construye con Bake y falla con «additional privileges requested» (la ruta llega como `c:\`); el script fija `BUILDX_BAKE_ENTITLEMENTS_FS=0`. No ejecutar `docker compose build` a mano sin esa variable.

Sin Redis la app funciona: caché y rate limit degradan a memoria/base; el worker sí necesita Redis de colas.

## Operación diaria

```powershell
npm run stack:ps
docker compose -f compose.yml logs --tail 100 postgres
docker compose -f compose.yml stop        # conserva datos
npm run stack:up                               # o npm run infra:up en modo desarrollo
```

## Reglas peligrosas (confirmar siempre con el usuario antes)

- **Nunca** `docker compose -f compose.yml down -v` ni borrar los volúmenes `postgres_next`/`redis_queue_next` ni `.cache/postgres` si hay datos que conservar.
- Nunca `prisma migrate reset` ni `prisma db push` fuera de una base desechable.
- Nunca leer, imprimir ni copiar el contenido de `.env` en respuestas, commits o logs.
- Docker Desktop puede tener contenedores de **otros proyectos** del usuario: limitar cada comando a `-f compose.yml` o al proyecto `restaurante-next`.

## Respaldo y restauración de PostgreSQL

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker compose -f compose.yml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/restaurant.dump'
docker compose -f compose.yml cp postgres:/tmp/restaurant.dump ./backups/restaurant.dump
```

Restaurar siempre primero en una base aislada y verificar conteos y totales (`pg_restore --no-owner -d <base_nueva>`). `backups/` está en `.gitignore`. En producción: respaldos cifrados, copia externa, WAL para el RPO de 15 min (un dump diario no lo cumple).

## Producción

Solo Nginx publica puertos (443 y 80 para redirección); web, worker, PostgreSQL y Redis en red privada sin `ports`. Ya implementado por HTTP en `compose.yml`. `infra/nginx/default.conf` trae SSE sin buffering en `/api/v1/events`, `limit_req` en `/api/`, caché inmutable de `/_next/static/`, gzip, `/nginx-health` y `resolver 127.0.0.11`; falta TLS real, HSTS y CSP. `compose.dev.yml` nunca en producción. La imagen `ops` aún lleva dependencias de desarrollo (tsx, CLI de Prisma).

## Problemas frecuentes

Docker no responde → abrir Docker Desktop y esperar el motor Linux. Puerto ocupado → cambiar `POSTGRES_PORT`/`REDIS_*_PORT` en `.env` (y `DATABASE_URL`) y volver a levantar. `AUTH_SECRET` inválido → `npm run env:setup`. Cliente Prisma desactualizado → `npm run db:generate`.
