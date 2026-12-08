# API REST v1

## Ampliaciones de arquitectura

Se conservan autenticación, control de origen y permisos del dominio. Creaciones económicas requieren `Idempotency-Key`; versiones obsoletas responden 409.

| Ruta | Uso |
|---|---|
| `POST /auth/pin` | Correo y PIN individual del personal |
| `POST /public/table-session/:qr`, `GET /public/mesa/:qr` | Sesión QR de cuenta; apertura solo con responsable asignado |
| `GET /public/account`, `POST /public/account/request`, `/public/call-waiter` | Cuenta compartida y avisos con Bearer de visita |
| `GET /accounts/:id`, `POST /accounts/:id/{request-bill,reopen,move}` | Precuenta, reapertura, traslado/unión |
| `POST /items/:id/transition` | Acción y versión por plato |
| `GET/POST /cash/shifts`, `POST /cash/shifts/:id/close` | Turno y arqueo |
| `GET /operations/metadata`, `POST /operations/master/:kind` | Maestros; zona, estación, asignación, proveedor, categoría, subreceta y serie |
| `PUT /operations/categories/order` | Orden completo de categorías con versiones |
| `PUT /operations/products/:id`, `/operations/products/:id/modifiers` | Ficha avanzada y opciones/combos |
| `POST /operations/products/:id/availability` | Agotado manual |
| `POST /operations/purchases`, `/operations/purchases/:id/receive` | Compra y recepción parcial idempotentes |
| `POST /operations/production`, `/operations/count` | Producción y conteo físico |
| `PUT /operations/layout` | Plano, zona y tipo de mesas |
| `GET/PUT /operations/settings` | Configuración versionada, solo admin |
| `POST /operations/staff`, `/operations/staff/:id/pin` | Alta y PIN, solo admin |
| `POST /operations/accounts/:id/{discount,split,redeem}` | Descuento, división o canje por cliente dueño |
| `GET /operations/loyalty` | Saldo y reglas de canje del cliente autenticado |
| `POST /operations/payments/:id/refund` | Reembolso autorizado con turno e idempotencia |
| `POST /operations/items/:id/undo` | Corrección de cocina durante diez segundos, antes del acuse |
| `GET /operations/reports`, `/operations/reports.csv` | Fechas `from`, `to` YYYY-MM-DD; máximo 93 días, Lima |
| `GET /operations/finance`, `/operations/documents` | Pagos, devoluciones y documentos |
| `POST /operations/accounts/:id/document`, `/operations/documents/:id/retry` | Serie, snapshot y estado; fiscal 503 sin proveedor real |
| `POST /operations/print/:orderId` | `{type: comanda\|precuenta\|ticket, printerId?}`; encola en las impresoras asignadas (409 si ninguna), idempotente |
| `GET/POST /operations/printers`, `GET /operations/printers/available` | Impresoras (solo admin) y lista para elegir desde el ticket (personal) |
| `POST /operations/printers/agent-token`, `/operations/printers/:id/test`, `/operations/print-jobs/:id/retry` | Clave del agente (se muestra una vez), prueba y reintento; solo admin |
| `POST /print-agent/jobs/claim`, `/print-agent/jobs/:id/result` | Solo el agente del local, con `Authorization: Bearer`; espera hasta 20 s por trabajos |
| `GET /operations/diagnostics`, `/operations/audit`, `POST /operations/outbox/:id/retry` | Salud, auditoría y recuperación administrativa |

Adaptadores del documento fuente: `/public/{carta,pedidos,cuenta,cuenta/solicitar,llamar-mozo}`; `/mozo/mesas`, `/mozo/pedidos`, `/mozo/pedidos/pendientes`; acciones `/mozo/mesas/:id/{abrir,liberar,mover}`, `/mozo/pedidos/:id/{validar,rechazar}`, `/mozo/items/:id/{entregar,anular}`, `/mozo/cuentas/:id/{precuenta,reabrir}`; `/kds/estaciones/:id/items`, `/kds/items/:id/{preparar,listo}`, `/kds/items/lote/listo`, `/kds/productos/:id/agotar`; `/caja/turnos/{abrir,cerrar}`, `/caja/cuentas`, `/caja/cuentas/:id` y acciones `{pagos,dividir,descuento,comprobante}`.

El lote KDS recibe `{items:[{id,version}]}` y es atómico. La validación conserva edición previa mediante la ruta existente de edición de pedidos. `GET /events?catalog=1` entrega solo avisos genéricos de disponibilidad sin recetas ni saldos; la bandeja del personal requiere sesión.

Base: `/api/v1`, JSON UTF-8. Errores `{ "error": "mensaje" }` con 400/401/403/404/409/413/422/429/503. Respuestas privadas sin caché HTTP. Mutaciones de navegador requieren `Origin` igual a `APP_ORIGIN`; no se habilita CORS abierto.

Sesión en cookie HttpOnly `restaurant_session`, token aleatorio hasheado en base, SameSite estricto, expiración y revocación. Seguimiento de invitado/hoja mediante `Authorization: Bearer <clave>`. Claves privadas van en fragmento del enlace inicial, no en consulta enviada al servidor.

## Rutas implementadas

Actualización de flujos (25/11/2026):

| Método/ruta | Acceso y propósito |
|---|---|
| `POST /public/table-session/:qrToken` | Sesión QR de 4 h sobre atención abierta. Requiere `Idempotency-Key`; devuelve token opaco y vencimiento. Enviar `accountSession` al crear pedidos liga el envío a esa visita |
| `GET /public/account` | Cuenta compartida con Bearer de sesión QR; deja de autorizar al cerrar la atención |
| `POST /public/account/request`, `/public/call-waiter` | Pedir cuenta o llamar al mozo; Bearer, límite de solicitudes e idempotencia |
| `GET /accounts/:id` | Resumen de cuenta para mozo asignado, administración y caja |
| `POST /accounts/:id/request-bill`, `/reopen` | Mozo asignado/admin, cuerpo `{ version }`; bloquea o reabre pedidos |
| `POST /accounts/:id/move` | Mozo asignado/admin: `{ version, targetTableId, merge, reason }`; traslado a mesa libre o unión de cuentas abiertas |
| `POST /orders/:id/edit` | Mozo asignado/admin: `{ version, items, notes }`, solo solicitudes sin confirmar; recalcula precios y guarda historial |
| `POST /items/:id/transition` | `{ action, version, reason }`: `prepare`, `ready`, `acknowledge`, `deliver`, `cancel`. Mozo anula reservas sin preparar; administración autoriza merma posterior |
| `GET /cash/shifts`, `POST /cash/shifts` | Caja/admin: turno propio actual y apertura `{ opening }` con idempotencia |
| `POST /cash/shifts/:id/close` | Arqueo propio `{ version, counted: { EFECTIVO, TARJETA, YAPE, PLIN, TRANSFERENCIA } }`; devuelve esperado y diferencia |

Los pagos nuevos requieren turno abierto. Se cobran todas las comandas confirmadas de la atención; los reintentos originales siguen devolviendo el pago después de cerrar turno. Las acciones por comanda se conservan como lotes sobre los platos elegibles. `POST /tables/:id/close` también admite al mozo asignado y conserva la comprobación de entrega y saldo cero.

| Método/ruta | Acceso y propósito |
|---|---|
| `GET /health`, `GET /ready` | Vida y conexión PostgreSQL por separado |
| `GET /business`, `GET /menu` | Identidad pública y carta activa; caché opcional Redis |
| `GET /public/reviews` | Valoraciones y reseñas públicas de Google Maps cuando se configura Places API |
| `GET /admin/social`, `PUT /admin/social` | Solo administración. El guardado usa la versión devuelta por GET y responde 409 si otra sesión ya guardó cambios |
| `POST /auth/register`, `/auth/login`, `/auth/logout` | Registro de cliente, sesión y revocación |
| `GET /auth/me` | Usuario de sesión o null |
| `POST /auth/forgot`, `/auth/reset` | Recuperación por correo; respuesta genérica y token con vencimiento |
| `GET /tables/resolve/:token` | Datos mínimos de mesa activa y si tiene atención abierta |
| `GET /tables` | Admin/mozo/caja; estado de mesas y asignaciones |
| `GET /cash/shifts` | Caja, supervisión y administración consultan su turno activo y los importes esperados |
| `GET /cash/shifts/history?page=1` | Historial paginado de los propios cierres, con importe esperado, contado y diferencia por medio |
| `GET /orders/:id/payment-balance` | Caja y administración consultan el saldo actualizado antes de un cobro |
| `GET /accounts/:id/guest-code` | Administración, supervisión o el mozo asignado consultan el código de la visita abierta |
| `POST /public/account/verify` | Con la sesión QR y `{ "code": "…" }`, habilita la lectura y solicitud de la cuenta de esa visita |
| `POST /tables`, `PATCH /tables/:id` | Admin crea/edita/activa/desactiva; no desactivar con atención abierta |
| `POST /tables/:id/open`, `/tables/:id/close` | Apertura por mozo o administración. Cierre por caja o administración con pedidos resueltos y saldo cero; enviar `attentionId` para identificar la visita |
| `GET /tables/:id/qr`, `POST /tables/:id/rotate-qr` | SVG imprimible; renovación de código por admin |
| `GET /catalog` | Admin: carta completa y recetas |
| `POST /categories` | Admin agrega categoría |
| `POST /products`, `PATCH /products/:id` | Admin crea/edita/activa/agota platos |
| `GET /product-photos/:id` | Foto WebP de un plato publicado. Administración puede previsualizar fotos de platos ocultos. |
| `PUT /products/:id/recipe` | Admin reemplaza receta con cantidades por unidad base |
| `POST /orders` | QR activo y atención abierta. Cliente/invitado: comanda pendiente del mozo. Mozo de la mesa o admin: comanda confirmada directo a cocina. Si la mesa tiene un pedido sin cobrar por completo, la comanda se suma a ese pedido (`accountNumber`, `round`) |
| `GET /orders` | Datos por rol: cliente propios, mozo asignados, cocina solo confirmados |
| `GET /orders/:id` | Propietario, personal autorizado o clave privada de seguimiento |
| `POST /orders/:id/transition` | Confirmar/rechazar, preparar, listo, recoger, entregar y cancelar según rol/estado |
| `POST /orders/:id/payments` | Admin/caja registra cobro verificado sobre el pedido completo de la mesa (cualquier comanda sirve como id); se reparte entre comandas confirmadas, sin exceder el saldo |
| `GET /orders/:id/ticket` | Comanda (solo esa tanda) y `account` con el pedido completo para precuenta/ticket; cocina no recibe `account`. No emite boleta/factura electrónica |
| `POST /orders/:id/rating` | Consumo entregado y verificado, una valoración por pedido |
| `GET /notifications`, `PATCH /notifications/:id` | Bandeja propia y lectura |
| `GET /events` | SSE autenticado, cursor/heartbeat, conexión de 60 s renovable |
| `GET /inventory`, `POST /inventory` | Insumos/movimientos; creación solo admin |
| `POST /inventory/:id/movements` | Admin: entrada, merma o ajuste; sin saldo negativo |
| `POST /suggestions` | Público, mensaje y contacto opcional |
| `POST /claims`, `GET /claims/:id` | Registro con proveedor configurado; seguimiento privado por clave |
| `PATCH /claims/:id` | Admin registra respuesta y tarea de correo |
| `GET /feedback` | Admin consulta libro, sugerencias y valoraciones |
| `GET /users`, `PATCH /users/:id` | Admin: funciones/activación; revocar sesiones tras cambio |
| `GET /reports` | Admin/caja: cobrados, pedidos por estado y stock bajo |

Los endpoints de edición parcial validan solo campos permitidos. No existe borrado público de pedidos/pagos/hojas ni autoasignación de rol en registro.

Para adjuntar una foto en `POST /products` o `PATCH /products/:id`, envía `multipart/form-data` con el objeto del plato como JSON en `product` y un archivo JPG, PNG o WebP de hasta 5 MB en `photo`. El servidor guarda la versión WebP y devuelve su URL en `imageUrl`. Para quitarla, envía `{"imageUrl":""}` en el PATCH.

## Pedidos e idempotencia

`POST /orders` requiere `Idempotency-Key` aleatoria de 20–100 caracteres. Cuerpo:

```json
{
  "tableToken": "codigo-del-qr-de-la-mesa",
  "guestName": "Ana",
  "notes": "",
  "items": [{ "productId": "id-cuid-del-plato", "quantity": 2, "expectedPrice": "12.00", "notes": "Sin ají" }]
}
```

Servidor calcula con precio de base y rechaza cambios respecto al precio revisado. Misma clave/contenido devuelve el mismo pedido; contenido distinto devuelve conflicto. Respuesta contiene `order` y `token` de seguimiento; conservar token como secreto. QR identifica mesa, no autoriza ver pedidos de otros clientes.

Transición: `{ "action": "confirm", "version": 0, "reason": "" }`. Acciones: `confirm`, `reject`, `prepare`, `ready`, `acknowledge`, `deliver`, `cancel`. Estados internos: `AWAITING_WAITER → PENDING → PREPARING → READY → DELIVERED`. `reject` desde espera; cancelación administrativa con motivo y sin pagos registrados. Conflicto de versión requiere recargar.

Pago requiere su propia `Idempotency-Key` y `{ "amount": "24.00", "method": "EFECTIVO", "reference": "" }`. Tarjeta/transferencia exigen referencia. Registrar método no procesa una transacción bancaria.

SSE entrega datos solo del usuario autenticado. La bandeja durable se genera en la transacción; Redis no es requisito para guardar un aviso. El worker usa outbox para correo y escalamiento.
