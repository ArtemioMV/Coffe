# Operación y conexiones opcionales

Por decisión del usuario, el entorno actual utiliza **ticket interno** e impresión desde el navegador. Acceso: `http://localhost:8080/panel`. La facturación electrónica, el dominio público y la impresora física se activarán cuando se definan.

## Entorno local

`npm run stack:up` reconstruye y actualiza la web y el worker, aplica las migraciones y conserva los volúmenes. `npm run stack:down` detiene la pila conservando los datos. No usar `down -v` ni reiniciar el esquema.

Administración → Gestión del restaurante permite configurar zonas, responsables, estaciones, catálogo, compras, plano, reglas y personal. Caja exige turno abierto para pagos y devoluciones. La impresión actual se hace desde el ticket con el diálogo del navegador.

## Cuentas de PostgreSQL

| Cuenta | Variables | Quién la usa | Puede |
|---|---|---|---|
| Migraciones | `POSTGRES_USER` / `POSTGRES_PASSWORD` | servicios `migrate` y `backup` | todo (dueña del esquema) |
| Ejecución | `POSTGRES_APP_USER` / `POSTGRES_APP_PASSWORD` | `web` y `worker` | leer y escribir filas; sin cambios de esquema; la auditoría solo admite inserciones |

`npm run env:setup` genera la contraseña de ejecución. El servicio `migrate` crea o actualiza el rol en cada arranque (`packages/database/scripts/app-role.mjs`). Si se compromete la web o el worker, el atacante no puede borrar tablas, alterar el esquema ni borrar rastros de auditoría.

En una base nueva, tras el primer arranque ejecuta `node scripts/stack.mjs admin` en una terminal interactiva. Si la pila ya se ejecuta con TLS, usa `node scripts/stack.mjs admin --tls`. Entra a `/panel` y crea las cuentas del personal desde Gestión. La contraseña inicial se introduce de forma oculta y queda fuera de los argumentos y de `.env`.

## Respaldos y diagnóstico

El servicio Docker `backup` guarda un dump diario en `backups/docker`, comprueba el archivo y cada mes lo restaura en una base aislada que elimina tras la prueba. `last-success` y `last-restore-month` son los marcadores de comprobación. Conservar una copia externa según la política del restaurante; un dump diario no ofrece recuperación de quince minutos.

Configuración y personal → Diagnóstico muestra salud y eventos pendientes sin contenido privado. El reintento administrativo conserva el evento; debe esperarse a que termine su arrendamiento para evitar envíos simultáneos. La auditoría conserva el actor de cada operación.

## Conexiones pospuestas

- **Proveedor fiscal:** `INVOICE_ENDPOINT` HTTPS y `INVOICE_API_TOKEN`, datos reales del emisor y series. El worker envía un snapshot de documento y una clave idempotente estable; exige `ISSUED` con `providerReference` o `REJECTED`. El proveedor debe implementar ese contrato y validarse antes de emitir en producción. El ticket interno no es boleta ni factura.
- **Impresora TCP ESC/POS:** `node scripts/print-bridge.mjs` en el equipo conectado a la impresora, con `PRINT_BRIDGE_TOKEN`, `PRINTER_HOST` y `PRINTER_PORT` (9100 por defecto). Web/worker usan `PRINT_BRIDGE_URL` y el mismo token. La URL debe ser alcanzable desde sus contenedores; el agente se liga a 127.0.0.1 por defecto. Su aceptación no prueba que haya papel o salida física.
- **HTTPS:** ver «Publicar con dominio y HTTPS» abajo.

## Nginx

Configuración en `infra/nginx/`:

| Archivo | Uso |
|---|---|
| `default.conf` | Modo HTTP (local o red del restaurante). |
| `tls.conf.template` | Modo HTTPS; la imagen reemplaza `${RESTAURANT_DOMAIN}` al arrancar. |
| `snippets/http.conf` | Límites por IP (API 20/s, ingreso 10/min), cuerpo máximo 32 KB, tiempos de espera, gzip. |
| `snippets/routes.conf` | Rutas: SSE sin buffer, bloqueo de archivos ocultos y claves, caché de `/brand/`. |
| `snippets/security-headers.conf` | CSP. Si se agrega un servicio externo (otro mapa, otra red social), añadirlo aquí. |

Validar después de cualquier cambio: `node scripts/stack.mjs nginx-test` (o `nginx-test --tls`).

Registros: Docker rota los de cada contenedor (5 × 10 MB). Verlos con `npm run stack:logs` o `docker compose logs nginx`.

## Publicar con dominio y HTTPS

Requisitos: dominio propio con registro DNS `A` apuntando a la IP pública del servidor, y puertos 80 y 443 abiertos hacia él.

1. En `.env`:
   - `RESTAURANT_DOMAIN=<tu dominio>`;
   - `STACK_ORIGIN=https://<tu dominio>` (con `https`, la cookie de sesión pasa a ser `Secure`);
   - `HTTP_BIND=0.0.0.0` y `HTTP_PORT=80`.
2. Levantar en HTTP: `npm run stack:up`. Comprobar que `http://<tu dominio>/nginx-health` responde `ok` desde fuera.
3. Pedir el certificado (Let's Encrypt, método webroot), una sola vez, con tu correo para avisos de vencimiento:

   ```powershell
   docker run --rm -v ./infra/acme:/var/www/certbot -v ./infra/letsencrypt:/etc/letsencrypt certbot/certbot certonly --webroot -w /var/www/certbot -d <tu dominio> --email <tu correo> --agree-tos --no-eff-email
   ```

4. Pasar a HTTPS: `node scripts/stack.mjs nginx-test --tls` y luego `node scripts/stack.mjs up --tls`.
5. Comprobar:
   - `http://` redirige a `https://`;
   - el candado del navegador;
   - inicio de sesión;
   - avisos en vivo (SSE) en el panel;
   - la consola del navegador sin bloqueos de CSP.
6. Renovación: el certificado dura 90 días. Programar (Programador de tareas de Windows o cron) cada semana:
   - `docker run --rm -v ./infra/acme:/var/www/certbot -v ./infra/letsencrypt:/etc/letsencrypt certbot/certbot renew --webroot -w /var/www/certbot`;
   - después, `docker compose -f compose.yml -f compose.tls.yml exec nginx nginx -s reload`.

HSTS se envía sin `includeSubDomains` ni `preload`: activarlos solo cuando todos los subdominios tengan HTTPS. `infra/letsencrypt/` y `infra/acme/` están fuera de git y de las imágenes. No publicar con certificados autofirmados.

Estas variables se documentan en `.env.example`; no se muestran credenciales en logs ni se agregan secretos al repositorio.
