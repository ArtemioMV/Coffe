# Operación y conexiones opcionales

Por decisión del usuario, el entorno actual utiliza **ticket interno** e impresión desde el navegador. Acceso: `http://localhost:8080/panel`. La facturación electrónica, el dominio público y la impresora física se activarán cuando se definan.

## Entorno local

`npm run stack:up` reconstruye y actualiza la web y el worker, aplica las migraciones y conserva los volúmenes. `npm run stack:down` detiene la pila conservando los datos. No usar `down -v` ni reiniciar el esquema.

Administración → Gestión del restaurante permite configurar zonas, responsables, estaciones, catálogo, compras, plano, reglas y personal. Caja exige turno abierto para pagos y devoluciones. La impresión actual se hace desde el ticket con el diálogo del navegador.

## Respaldos y diagnóstico

El servicio Docker `backup` guarda un dump diario en `backups/docker`, comprueba el archivo y cada mes lo restaura en una base aislada que elimina tras la prueba. `last-success` y `last-restore-month` son los marcadores de comprobación. Conservar una copia externa según la política del restaurante; un dump diario no ofrece recuperación de quince minutos.

Configuración y personal → Diagnóstico muestra salud y eventos pendientes sin contenido privado. El reintento administrativo conserva el evento; debe esperarse a que termine su arrendamiento para evitar envíos simultáneos. La auditoría conserva el actor de cada operación.

## Conexiones pospuestas

- **Proveedor fiscal:** `INVOICE_ENDPOINT` HTTPS y `INVOICE_API_TOKEN`, datos reales del emisor y series. El worker envía un snapshot de documento y una clave idempotente estable; exige `ISSUED` con `providerReference` o `REJECTED`. El proveedor debe implementar ese contrato y validarse antes de emitir en producción. El ticket interno no es boleta ni factura.
- **Impresora TCP ESC/POS:** `node scripts/print-bridge.mjs` en el equipo conectado a la impresora, con `PRINT_BRIDGE_TOKEN`, `PRINTER_HOST` y `PRINTER_PORT` (9100 por defecto). Web/worker usan `PRINT_BRIDGE_URL` y el mismo token. La URL debe ser alcanzable desde sus contenedores; el agente se liga a 127.0.0.1 por defecto. Su aceptación no prueba que haya papel o salida física.
- **HTTPS:** definir `RESTAURANT_DOMAIN`, certificado en `infra/certs/fullchain.pem`, clave en `infra/certs/privkey.pem` y `STACK_ORIGIN` HTTPS. Ejecutar Compose con `compose.yml` y `compose.tls.yml`; comprobar certificado, origen, redirección, SSE y CSP. No publicar con certificados de prueba.

Estas variables se documentan en `.env.example`; no se muestran credenciales en logs ni se agregan secretos al repositorio.
