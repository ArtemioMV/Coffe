# Flujos de arquitectura del restaurante · plan de implementación

> **Para agentes:** ejecutar tarea por tarea con `test-driven-development` y comprobar cada entrega con `verification-before-completion`.

**Objetivo:** aplicar `ARQUITECTURA_RESTAURANTE.md` conservando Next.js, decisión expresa del usuario del 25 de noviembre de 2026.

**Arquitectura:** ampliar el dominio y las migraciones existentes, conservar los identificadores y snapshots históricos. `Attention` representa la cuenta de mesa; `Order` sigue siendo la comanda; los estados operativos pasan a `OrderItem`. SSE conserva el transporte de avisos y PostgreSQL conserva la autoridad.

**Tecnología:** Next.js 16, React 19, Prisma 6.19.3, PostgreSQL 17, BullMQ, Redis y npm workspaces.

**Especificación:** [ARQUITECTURA_RESTAURANTE.md](../ARQUITECTURA_RESTAURANTE.md).

## Restricciones

- PEN en céntimos enteros; cantidades de inventario con Decimal; fechas UTC y presentación America/Lima.
- No sustituir PostgreSQL 17 por 16 ni combinar Redis de caché y colas.
- No borrar datos ni reescribir migraciones anteriores. Respaldar antes de desplegar las nuevas.
- Mantener la identidad visual y el Libro de Reclamaciones existentes.
- Emisión fiscal, pasarelas, impresoras y TLS requieren proveedores/dominio/certificados reales; no simular confirmaciones.
- Sin commits de cambios ajenos ni lectura de `.env`.

## Revisión de riesgos

1. Reintento de pago después de cerrar turno: devolver la operación original sin un nuevo cobro.
2. Pedido simultáneo con precuenta: serialización impide agregarlo a una cuenta bloqueada.
3. Un plato listo con otros en preparación: aviso inmediato al mozo, sin marcar toda la comanda lista.
4. Cambio de receta posterior al consumo: devolver lo realmente reservado, nunca la receta vigente.
5. Atención histórica con varios pedidos saldados: conservar pagos, puntos y asociación al historial.

## Diferencias verificadas

Ya existen QR revocable, pedidos idempotentes, precios en servidor, validación de mozo, envío directo por mozo, outbox, SSE con cursor, recetas, movimientos, pagos parciales, puntos y ticket interno. Faltan cuenta con estado explícito, ciclo por ítem, sesión QR de cuenta, turnos, SLA de validación, modificadores, compras, producción, configuración y los reportes ampliados.

## Tarea 1: cuenta de atención

Archivos: `packages/database/prisma/schema.prisma`, nueva migración, `modules/mesas/service.ts`, `modules/pedidos/service.ts`, `modules/caja/service.ts`, `modules/cuentas/service.ts`, contratos y pruebas `tests/integration/flujos.test.ts`.

Interfaces: `requestBill(attentionId, version, actor)`, `reopenAccount(attentionId, version, actor)`, `accountView(attentionId, actor)`; estado `OPEN | BILL_REQUESTED | PAID | CLOSED`.

- [x] Escribir pruebas: precuenta bloquea nuevas comandas; reapertura permite ampliar; mozo ajeno recibe 404; cobro de todos los pedidos salda la cuenta; mozo libera solo entregado y pagado.
- [x] Ejecutarlas y comprobar el fallo previo.
- [x] Migrar `Attention` sin perder historia y adaptar agrupación, pagos y panel.
- [x] Comprobar simultaneidad de precuenta/pedido y condiciones de cierre/pago.

## Tarea 2: ciclo por plato

Archivos: esquema, nueva migración, contratos, `modules/pedidos/items.ts`, `service.ts`, `kitchen-board.tsx`, panel, cliente y seguimiento.

Interfaces: `changeItem(itemId, action, version, reason, actor)`; `deriveOrderStatus(items)`.

- [x] Probar preparación/listo/entrega parcial, versión obsoleta, permisos y cancelación con devolución o merma.
- [x] Migrar los ítems desde el estado de su comanda; conservar acciones por comanda como operaciones por lote.
- [x] Ofrecer acciones por plato en cocina y mozo; aviso de listo por ítem.
- [x] Probar dos estaciones sobre la misma comanda y totales tras cancelar un plato.

## Tarea 3: caja y arqueo

Archivos: esquema/migración, `modules/caja/shifts.ts`, `service.ts`, `cash-shift.tsx`, rutas y pruebas.

Interfaces: `openShift(input, key, actor)`, `closeShift(id, input, actor)`, `currentShift(actor)`.

- [x] Probar apertura, pago sin turno, cierre con esperado/contado por método, pagos parciales y reintentos.
- [x] Mantener los pagos históricos sin asignación ficticia; exigir turno a los nuevos.
- [x] Integrar apertura y cierre en caja, con vuelto calculado en céntimos.

## Tarea 4: QR, avisos y recuperación

Archivos: `modules/cuentas/guest.ts`, rutas públicas, seguimiento, `apps/worker/src`, pruebas.

- [x] Sesión de cuenta con token opaco hasheado y vencimiento de 4 h; invalidación al cerrar.
- [x] Solicitar cuenta y llamar al mozo sin exponer atenciones ajenas, con límites e idempotencia.
- [x] SLA: 2 minutos al mozo, 5 minutos a administración; un aviso durable por umbral, revalidado en transacción.
- [x] Conservar el indicador de conexión, SSE con cursor y reconsulta de respaldo existentes.

También incorporados: corrección de pedidos QR antes de confirmar, traslado/unión de cuentas y recordatorios de recogida por plato con acuse independiente de entrega. Véase `docs/IMPLEMENTACION_ARQUITECTURA.md` para las adaptaciones y ampliaciones implementadas.

## Tarea 5: administración e inventario ampliados

Archivos: módulos independientes `inventario`, `compras`, `configuracion`, `catalogo`, esquema/migraciones, contratos, paneles y pruebas de integración.

- [x] Estaciones y zonas persistentes, asignaciones, supervisor, mesas virtuales y traslado/unión auditados.
- [x] Categorías con horarios, fotos, alérgenos, modificadores y combos con snapshots.
- [x] Costos promedio, proveedores, compras con recepción parcial y producción de subrecetas; kardex inmutable e idempotente.
- [x] Disponibilidad por receta y alertas en vivo; conciliador nocturno de saldos y totales.
- [x] Descuentos autorizados y división por ítems; conservar abonos y reversos de puntos.
- [x] Configuración de SLA, impuestos, propina, stock y series sin datos inventados.

## Tarea 6: reportes, infraestructura y validación final

- [x] Métricas de validación/preparación/servicio/cobro, ventas por dimensiones, costo/margen, arqueos y exportación CSV.
- [x] Plano editable y QR por lote, PWA y operación con pérdida de conexión.
- [x] Observabilidad con requestId, salud/preparación y alertas de outbox; mantenimiento y respaldo restaurable.
- [x] Mantener la API existente y añadir las rutas de la especificación como adaptadores autorizados al dominio.
- [x] Ejecutar `npm run typecheck`, `npm test`, `npm run test:integration` y E2E de QR → mozo → dos estaciones → cuenta → pago → liberación.
- [x] Respaldar, reconstruir Docker, aplicar migraciones y verificar por HTTP y navegador a 390 px.

Las integraciones de SUNAT/OSE, impresión física y TLS están implementadas y deshabilitadas. El usuario decidió posponer su activación y conservar ticket interno e impresión del navegador. La tecnología Vite/NestJS/Socket.IO del documento no se migra por decisión expresa del usuario.

Verificación final: TypeScript correcto, 341 unitarias y 54 de integración; E2E avanzado 1/1 y circuitos de cuenta/mozo 2/2. Docker reconstruido, migraciones 006–009 aplicadas, salud 200 y ancho 390 sin desborde. Respaldo automático diario y restauración mensual comprobados.
