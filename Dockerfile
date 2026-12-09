# syntax=docker/dockerfile:1.7
# Imágenes del restaurante. Una sola receta, varios destinos (--target):
#   web  → Next.js standalone, solo lo necesario para servir (sin código fuente ni dependencias de desarrollo).
#   ops  → worker (correo/recordatorios) y migraciones de Prisma; usa tsx y la CLI de Prisma.
# Ninguna imagen lleva .env: las variables llegan desde Compose al ejecutar.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS base
# Prisma necesita OpenSSL; ca-certificates para SMTP/HTTPS salientes.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# --- Dependencias (capa cacheada mientras no cambien los package.json/lockfile) ---
FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# --- Compilación ---
FROM deps AS build
COPY . .
# Valores públicos que Next.js incrusta al compilar (no secretos).
ARG NEXT_PUBLIC_APP_NAME="La Posada Cajamarquina"
ARG BUSINESS_NAME=""
ARG BUSINESS_RUC=""
ARG BUSINESS_ADDRESS=""
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME BUSINESS_NAME=$BUSINESS_NAME BUSINESS_RUC=$BUSINESS_RUC BUSINESS_ADDRESS=$BUSINESS_ADDRESS
RUN npx prisma generate --schema packages/database/prisma/schema.prisma \
 && npm run build --workspace @restaurant/web

# --- Web: servidor standalone ---
FROM base AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
# Motor de Prisma para Linux (el trazado de Next no siempre lo incluye).
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

# --- Operación: worker y migraciones ---
# Parte de las dependencias, no de la compilación: no lleva Next.js compilado ni el código de la web.
FROM deps AS ops
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/worker apps/worker
RUN npx prisma generate --schema packages/database/prisma/schema.prisma
ENV NODE_ENV=production
USER node
CMD ["npx", "tsx", "apps/worker/src/index.ts"]
