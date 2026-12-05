# Aplicación de la arquitectura · 25 de noviembre de 2026

Fuente: `ARQUITECTURA_RESTAURANTE.md`. Se conserva Next.js por decisión del usuario, junto con PostgreSQL 17, Prisma, SSE, BullMQ y los dos Redis. Se conservan el Libro de Reclamaciones y los datos existentes.

## Operación y cuenta

- Una atención representa la cuenta compartida por comandas y celulares: abierta, por pagar, pagada y cerrada. Precuenta bloquea nuevas comandas; reapertura autorizada permite ampliar.
- Edición de pedidos QR pendientes y estados de preparación, listo, recogida y entrega por plato. Acciones por comanda y lote atómico de cocina. Corrección inmediata durante diez segundos y antes del acuse.
- Receta, modificadores, precio y costo guardados por plato. Anular antes de preparar devuelve lo reservado; después deja merma registrada sin devolución ni doble consumo.
- Sesión QR opaca de cuatro horas. Abre atención si hay un mozo activo asignado a la zona; de otro modo solicita al personal. Cuenta compartida, llamar al mozo y pedir cuenta con límites e idempotencia.
- SLA configurables, avisos persistentes y escalamiento. Outbox con arrendamiento temporal, reintentos y recuperación; SSE con cursor y reconsulta.
- Traslado y unión de mesas con motivo, permisos e historial, conservando descuentos y pagos. Liberación tras entrega y saldo cero; automatización configurable.

## Administración, carta e inventario

- SUPERVISOR independiente de ADMIN: atención, descuentos, devoluciones, compras y conteos sin permisos de configuración global. Contraseña y PIN individual revocable.
- Zonas, asignaciones, estaciones y mesas de salón, para llevar y delivery. Plano con arrastre, teclado y coordenadas; QR por lote imprimibles y guardables en PDF mediante el navegador.
- Categorías con horarios y orden por arrastre o flechas. Productos con fotos, alérgenos declarados, características, tiempos estimados y visibilidad QR. Extras obligatorios/opcionales y componentes de combo con cálculo en servidor.
- Disponibilidad según receta, stock actual, horarios de Lima y estación activa. Avisos públicos sin revelar inventario y agotado manual de cocina.
- Proveedores, compras, recepciones parciales idempotentes, costo promedio ponderado, subrecetas y producción por lotes. Conteos físicos con versión y motivo; kardex protegido contra actualización/borrado.
- Conciliación nocturna de movimientos/saldos y totales, alertas, mantenimiento de outbox y propuesta de reposición.

## Caja, fidelización y reportes

- **Pantalla de caja propia (§13.5, 2026-11-25):** pestaña «Caja» (primera para el cajero; también ADMIN y SUPERVISOR) en `modules/caja/cash-desk.tsx`.
  - Turno obligatorio con arqueo a ciegas.
  - Cuentas por cobrar ordenadas (primero las que pidieron la cuenta), con buscador por mesa.
  - Detalle con consumo, descuento, recargo, total, IGV incluido, pagos y saldo.
  - Cobro mixto con vuelto y montos rápidos; división por platos o en partes iguales.
  - Precuenta, ticket de pago, documentos y reembolsos.
- Turnos y arqueos por medio de pago; pagos parciales/mixtos sobre toda la atención. División por líneas de plato/personas con reparto exacto de céntimos; descuentos autorizados y recargo de servicio configurable.
- Reembolsos con autorización, turno, idempotencia y reverso de puntos. Canje por el propio cliente antes de solicitar cuenta o pagar; reglas configurables de acumulación/canje.
- Ticket interno, series y numeración transaccional, snapshots de líneas y totales. Impresión por navegador disponible.
- Ventas por día, hora, producto, categoría, estación, mozo y medio de pago; cancelaciones, reembolsos, costos/márgenes antes de descuentos. Tiempos de atención, mermas, diferencias de conteo, reposición, arqueos y CSV para Excel.

## Infraestructura y acceso

Panel: `http://localhost:8080/panel`. Administración → **Gestión del restaurante** reúne compras, catálogo, plano, configuración y personal. Caja incluye turnos, documentos y reembolsos; Reportes incorpora costos y tiempos.

PWA instalable con pantalla sin conexión. No se confirman pedidos/cobros sin servidor ni se cachean respuestas privadas. Logs con requestId, salud PostgreSQL/Redis, diagnóstico y reintento administrativo del outbox, consulta de auditoría.

Docker incorpora respaldo diario y restauración mensual en base aislada, con archivos en `backups/docker`. Se incluyen adaptador fiscal HTTP idempotente, agente local ESC/POS TCP autenticado y plantilla HTTPS con HSTS/CSP, deshabilitados sin configuración real.

**Decisión del usuario:** conservar por ahora ticket interno e impresión desde navegador. No hay aún proveedor fiscal, dominio ni impresora definidos; su activación se pospone expresamente. No se presenta el ticket como boleta/factura ni el registro de tarjeta/Yape/Plin como ejecución de una pasarela bancaria.

Reservas y múltiples locales son extras futuros de la sección 18 del documento fuente. Las mesas virtuales permiten registrar delivery/para llevar; no incorporan transportistas ni seguimiento de reparto.

## Verificación y datos

### Corrección de los tres vacíos internos auditados

Los tres errores reproducidos en la auditoría adicional quedaron corregidos, conservando los movimientos originales:

1. **Canje y anulación:** se restituyen los puntos una sola vez si se cancela su consumo o una anulación parcial deja un importe insuficiente. Se usa el valor original del recibo idempotente, sin recalcular con tarifas posteriores, y se guardan reverso, auditoría y aviso en la misma transacción.
2. **Canje y descuento administrativo:** se rechaza reducir el descuento total por debajo de los canjes vigentes. Las cortesías adicionales siguen permitidas.
3. **Reembolso y división por platos:** los platos quedan habilitados para recobro solo cuando todas las partes del cobro original están totalmente reembolsadas. Se conserva `allocation` como historial. La interfaz genera una nueva clave para el nuevo cobro y conserva la anterior solo durante sus reintentos.

Las reproducciones temporales se eliminaron. La regresión está integrada en `tests/integration/avanzado.test.ts` y `tests/e2e/caja.spec.ts`, incluida devolución concurrente y dos ciclos de reembolso/recobro desde la interfaz. No se agregaron migraciones ni se borraron datos.

Limpieza: retirados ensayos sueltos, scripts de edición ya ejecutados, informes, capturas y JSON temporales. Eliminado `design/marca/catalogo.json` y su generación porque ningún consumidor lo usaba. Se conservan los archivos JSON de npm/TypeScript, las configuraciones Compose de ejecución/desarrollo/HTTPS y las pruebas que verifican el negocio.

Además, faltan ensayos completos de caída/reinicio de Redis y worker, recuperación SSE y concurrencia entre canjes, reembolsos y cambios de cuenta. No declarar la lógica interna cubierta al 100 %.

Revisión posterior al trabajo de Claude: TypeScript sin errores y con detección de referencias locales sin uso, 346 unitarias, 56 de integración y 12 E2E aprobados en tres grupos. Incluye caja, administración, reclamos, catálogo, marca, redes, QR, mozo, cocina, gestión y controles.

Se corrigieron dos fallos reproducidos con pruebas: confirmar efectivo insuficiente y anular una línea/comanda que dejaba sobrepagada una cuenta compartida con descuento y pagos en otra comanda. La segunda corrección revierte toda la transacción, incluidos stock e historial.

El panel pasó de 1.489 a 379 líneas, con siete vistas en sus dominios. `lib/transaction.ts`, `lib/actor.ts` y `pedidos/order-model.ts` sustituyen dependencias circulares entre pedidos, cuentas y configuración; una prueba evita reintroducirlas. Se retiraron importaciones, variables y estado sin uso, se cambió Vitest a configuración ESM y se corrigieron enlaces/documentación desactualizados. No se detectaron archivos de la aplicación sin referencias que justificasen borrado adicional.

Docker reconstruido tras la revisión: panel y preparación responden 200; rutas de turnos y gestión devuelven 401 sin sesión. Móvil a 390 px sin desbordamiento, pie visible, puerto 3000 libre y ninguna migración pendiente.

Migraciones aditivas `202611250001` a `202611250009`, sin reiniciar la base. Respaldos previos: `backups/restaurant-flujos-20261125.dump` y `backups/restaurant-ampliaciones-20261125.dump`, excluidos de Git. Los registros de despliegue y pruebas se consignan en `AGENTS.md`.
