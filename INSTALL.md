# Instalación · Restaurante campestre

La aplicación usa Next.js, React y TypeScript con API REST, PostgreSQL y Redis. Requiere Node.js 24, npm y Docker Desktop con el motor Linux encendido. Todos los comandos se ejecutan desde la carpeta raíz del proyecto.

Hay dos formas de levantarla. **Elige una**: las dos usan los mismos contenedores de datos, y pasar de una a otra solo los recrea, sin perder nada.

## A. Pila completa detrás de Nginx (como en producción)

```powershell
npm ci
npm run env:setup
npm run stack:up
```

Entra por **http://localhost:8080**. La primera vez tarda unos minutos porque construye las imágenes.

Si la base es nueva, crea la primera cuenta de administración desde una terminal interactiva con `node scripts/stack.mjs admin`. El comando solicita nombre, correo y contraseña, oculta la contraseña al escribir y se detiene si ya existe una cuenta de administración. Luego ingresa a `/panel` con esa cuenta.

| Servicio | Qué hace | ¿Puerto en el equipo? |
|---|---|---|
| nginx | Única entrada: proxy, límites, avisos en vivo (SSE) | Sí, solo este: `127.0.0.1:8080` |
| web | Next.js (página y API) | No |
| worker | Correos y recordatorios | No |
| migrate | Aplica migraciones al arrancar y termina; `stack:up` lo retira al acabar | No |
| postgres | Base de datos | No |
| redis | Cola del worker (persistente) y caché de carta/límites (claves con vencimiento) | No |

Redes: `borde` (Nginx ↔ web), `datos` (interna, sin salida a Internet: web, worker, PostgreSQL, Redis) y `salida` (web y worker hacia SMTP/Google).

- **Celulares del local** (para escanear el QR): en `.env` pon `HTTP_BIND=0.0.0.0` y `STACK_ORIGIN=http://<IP-del-equipo>:8080`, y vuelve a ejecutar `npm run stack:up`. `STACK_ORIGIN` debe ser exactamente la dirección que escribe el navegador; si no coincide, los formularios se rechazan.
- **Otro puerto:** `HTTP_PORT` en `.env`. Se usa 8080 para no chocar con otros proyectos que ocupan el 80.
- **Operación:** `npm run stack:ps`, `npm run stack:logs`, `npm run stack:down`.
- **Datos demo:** se cargan desde el modo B (`npm run infra:up` y `npm run db:seed`). La base es la misma, así que al volver con `npm run stack:up` los datos siguen ahí.
- **HTTPS:** para publicar en Internet, sigue la [guía de dominio y certificados](docs/OPERACION_COMPLETA.md#publicar-con-dominio-y-https).

## B. Desarrollo con recarga en caliente

```powershell
npm ci
npm run env:setup
npm run infra:up
npm run db:generate
npm run db:deploy
npm run dev
```

`infra:up` levanta solo PostgreSQL y Redis y abre sus puertos **solo en este equipo** (`127.0.0.1`): 35432 (PostgreSQL) y 36379 (Redis). Web en http://localhost:3000. Inicia el worker en otra terminal con `npm run worker`. `npm run test:e2e` necesita este modo (crea su base temporal en ese PostgreSQL). Las unitarias y de integración no dependen de Docker.

Si ya tenías los puertos anteriores, ejecuta `npm run env:setup -- --update-dev-ports`. El comando respalda el `.env` y actualiza los puertos anteriores y sus URL locales sin mostrar credenciales.

Datos demo, solo en desarrollo:

```powershell
$env:SEED_DEMO = 'true'
npm run db:seed
Remove-Item Env:SEED_DEMO
```

Correos demo y contraseña local: [docs/DESARROLLO.md](docs/DESARROLLO.md). Nunca usar cuentas demo en producción.

## Notas

- `env:setup` conserva valores reales y genera secretos para claves ausentes. No publiques `.env`; las imágenes Docker nunca lo incluyen.
- `npm run stack:down` y `docker compose -f compose.yml down` conservan los volúmenes. **Nunca** añadir `-v`: borra la base y la cola.
- Cambiar credenciales en `.env` no actualiza una base ya inicializada.
- Los atajos `stack:*` e `infra:up` usan `scripts/stack.mjs`, que además evita una pregunta de permisos de Docker Bake en Windows («additional privileges requested»).
- Si el puerto 35432 está ocupado por `scripts/postgres-local.mjs`, detén esa instancia antes de `infra:up`. Sus datos permanecen en `.cache/postgres`.

Guía de variables, pruebas y límites: [docs/DESARROLLO.md](docs/DESARROLLO.md).

## Verificación

```powershell
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
```
