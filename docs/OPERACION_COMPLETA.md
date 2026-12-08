# Operación y conexiones opcionales

Por decisión del usuario, el entorno actual utiliza **ticket interno**. Se imprime desde el navegador o en impresoras térmicas de red registradas en el panel (ver «Impresoras del local»). Acceso: `http://localhost:8080/panel`. La facturación electrónica y el dominio público se activarán cuando se definan.

## Entorno local

`npm run stack:up` reconstruye y actualiza la web y el worker, aplica las migraciones y conserva los volúmenes. `npm run stack:down` detiene la pila conservando los datos. No usar `down -v` ni reiniciar el esquema.

Administración → Gestión del restaurante permite configurar zonas, responsables, estaciones, catálogo, compras, plano, reglas y personal. Caja exige turno abierto para pagos y devoluciones. La impresión se hace desde el ticket con el diálogo del navegador o, si hay impresoras registradas, con «Enviar a la impresora».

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
- **Impresoras térmicas:** ver «Impresoras del local» abajo.
- **HTTPS:** ver «Publicar con dominio y HTTPS» abajo.

## Impresoras del local

Las impresoras están en la red del restaurante y el sistema puede estar en internet, así que el sistema no se conecta a ellas: un **agente** en una PC del local pide los trabajos por HTTPS saliente y los envía a cada impresora por TCP (ESC/POS, puerto 9100). No hace falta abrir puertos en el router.

1. **Impresora:** térmica de red (Ethernet o wifi) con IP fija; la IP sale en su hoja de autoprueba. Solo se aceptan IP privadas (`10.*`, `172.16–31.*`, `192.168.*`).
2. **Registrar:** Gestión del restaurante → Impresoras → «Agregar impresora». Por cada una: nombre, IP, puerto, papel (58 u 80 mm), estaciones cuyas comandas imprime, documentos de caja (precuenta, ticket interno) y si la comanda sale sola al confirmarse el pedido. «⋮ → Imprimir prueba» saca una regla de columnas.
3. **Clave del agente:** «Generar clave». Se muestra una sola vez; el servidor guarda solo su hash. Generar otra invalida la anterior.
4. **Agente:** en una PC del local siempre encendida (p. ej. la de caja), con Node 22, copiar `scripts/print-agent.mjs` y crear a su lado `.env.agente`:
   ```
   PRINT_AGENT_SERVER=https://tu-dominio
   PRINT_AGENT_TOKEN=<clave generada>
   ```
   Iniciar con `node --env-file=.env.agente print-agent.mjs` (para que arranque con Windows: Programador de tareas, «Al iniciar sesión»). Exige `https://` salvo `localhost`. El panel muestra «Conectado» mientras consulte en el último minuto.
5. **Funcionamiento:** al confirmarse un pedido se encola una comanda por impresora según la estación de sus platos (en la misma transacción). Desde el ticket, «Enviar a la impresora» manda comanda, precuenta o ticket a la impresora asignada o a la elegida. Si la impresora no responde, se reintenta tres veces; luego el trabajo queda «No se imprimió», se avisa a administración y se puede reintentar desde «Últimos trabajos». La comanda sigue visible en Cocina aunque falle el papel.

El agente confirma la entrega de bytes a la impresora, no que haya papel. «Imprimir documento» sigue disponible con el diálogo del navegador.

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
