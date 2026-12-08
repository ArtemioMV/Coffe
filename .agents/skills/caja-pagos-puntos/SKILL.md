---
name: caja-pagos-puntos
description: Reglas de dinero, caja, pagos, conciliación, reembolsos y puntos de fidelización del restaurante (soles PEN, céntimos enteros, IGV, idempotencia de cobros, abono y reverso de puntos). Úsala al tocar apps/web/src/modules/caja, cálculos de totales, cents/decimal/money, Payment, PointEntry, reportes de ventas o tickets.
---

# Caja, pagos y puntos

Fuentes: `docs/REQUISITOS.md` (Estados y reglas), `docs/DATOS.md` (Integridad). Código: `apps/web/src/modules/caja/service.ts`, helpers en `packages/contracts/src/index.ts`.

## Dinero: reglas duras

- Moneda **PEN**, mostrada como `S/` con `money()` (`Intl.NumberFormat("es-PE", { currency: "PEN" })`).
- En BD: `Decimal @db.Decimal(12, 2)`. En código: **céntimos enteros** con `cents("12.50") → 1250` y `decimal(1250) → "12.50"`. Prohibido sumar `number` decimales o usar `parseFloat` para importes.
- Entradas de importe como string validado `^\d{1,6}(\.\d{1,2})?$`; nunca `z.number()` para dinero.
- Desde Prisma: `price.toFixed(2)` antes de `cents()`; para cantidades de insumo usar métodos de `Prisma.Decimal` (`mul`, `negated`, `gte`).
- Los precios de la carta **incluyen IGV** (referencia `IGV_RATE=0.18`). No fijar tasas productivas ni desglosar impuestos sin confirmar la política fiscal.
- El ticket interno **no es comprobante electrónico** (`fiscal.enabled: false`; sin `INVOICE_ENDPOINT` la facturación está desactivada). Nunca rotular un ticket como boleta/factura.

## Pagos

- Solo `ADMIN` y `CASHIER` registran cobros. Métodos: `EFECTIVO`, `TARJETA`, `YAPE`, `PLIN`, `TRANSFERENCIA`; los no efectivo exigen `reference` (≥ 3) porque elegir método no demuestra cobro.
- `Idempotency-Key` obligatorio; repetir con los mismos datos devuelve el pago previo, con otros datos → 409.
- Pedido cobrable en `PENDING/PREPARING/READY/DELIVERED`. **Nunca** permitir exceso de cobro: `pagado + importe <= total`.
- Saldo = cargos válidos − pagos netos confirmados. Pagos parciales permitidos.
- Pagos no se borran ni editan: correcciones mediante `Refund` autorizado y turno `CashShift`. Cada pago → auditoría `payment.create` y evento `payment.confirmed`. Para recobrar platos, todas las partes del cobro original deben estar totalmente reembolsadas; conservar las asignaciones históricas.
- Webhooks de pasarela (futuro): firma verificada, importe validado y referencia única.
- **Se cobra en un solo lugar: Caja** (`caja/cash-desk.tsx` + `PaymentForm`). Pedidos y Mesas muestran el saldo y el botón «Cobrar en caja», que abre Caja con esa cuenta elegida (`onCollect` del panel, `?vista=cash&cuenta=<atención>`). No volver a poner formularios de cobro en otras pantallas.
- **Saldo en pantalla: solo `accountTotals()`** (`modules/cuentas/account-due.ts`), espejo de `accountBalance` del servidor (`cuentas/balance.ts`): descuento con tope en el consumo, propina y recargo solo con consumo confirmado, pagos netos de todas las comandas. Si cambia una, cambia la otra (prueba `tests/unit/saldo-cuenta.test.ts`). Antes había cuatro fórmulas distintas en Caja, Pedidos y Mesas. En el servidor, todo saldo (cierre de mesa, ticket, cuenta del cliente QR, caja) sale de `accountBalance`; ninguna suma de pagos a mano.
- Comprobante: sin facturación electrónica configurada (`integrations.fiscal`) solo se ofrece el ticket interno, con una nota que lo explica; boleta y factura aparecen al configurarla. Las herramientas de la cuenta (descuento, división, canje) viven solo en Caja.

## Comprobantes y consulta de DNI/RUC

- Un comprobante fiscal (boleta o factura) y un ticket por cuenta. Receptor validado con `customerProblem()` de `@restaurant/contracts` (`fiscal.ts`) en servidor y en pantalla.
- Consulta del receptor: `GET /api/v1/operations/lookup/{DNI|RUC}/{número}` → `modules/caja/document-lookup.ts` (proveedor Decolecta, solo servidor, token en `DOCUMENT_LOOKUP_TOKEN`). Valida el número antes de llamar (no gasta cuota), caché Redis (DNI 30 días, RUC 1 día, no encontrado 1 h), auditoría con el número enmascarado (`*****912`), límite 30/min, roles `CASH_DESK`. Sin token → 503 y la pantalla deja escribir el nombre a mano.
- En pantalla: `useDocumentLookup` rellena el nombre solo si está vacío o lo había puesto la consulta; RUC no ACTIVO/HABIDO se avisa, no se bloquea.
- Nombres de métodos, tipos y estados de documento: solo desde `modules/caja/labels.ts`.
- Permisos de caja: `requireRole(actor, CASH_DESK)` de `@/lib/actor`; no repetir `assert([...].includes(actor.role))`.

## Puntos

- Valores iniciales configurables en `RestaurantSettings`: **1 punto por S/ 1 pagado**; canje **100 puntos = S/ 5** (`pointsPerSol`, `redemptionPoints`, `redemptionCents`).
- Se abonan **una sola vez** cuando el pedido queda saldado, dentro de la misma transacción del pago. Unicidad garantizada por `@@unique([orderId, kind])` en `PointEntry` (`kind: "EARNED"`).
- `User.points` es un saldo desnormalizado: todo cambio de saldo va acompañado de su `PointEntry` (libro de movimientos). Nunca actualizar `points` sin movimiento.
- Reembolso → registrar reverso proporcional. Canje ligado a una compra confirmada con control de saldo en transacción. Anular el consumo restituye puntos una sola vez con movimiento compensatorio. No reducir descuentos por debajo del valor de canjes vigentes; no usar tarifas actuales para revertir un canje histórico.
- Nunca abonar puntos al crear el pedido: solo al confirmar el cobro que lo salda.

## Reportes

Separar siempre: pedidos creados, ventas **cobradas**, cancelaciones/reembolsos, tiempos y puntos. No mezclar «total de pedidos» con «dinero cobrado».

## Pruebas obligatorias al cambiar algo aquí

Redondeo (0.1 + 0.2), pagos parciales que suman exactamente el total, exceso de cobro → 409, reintento idempotente, dos cajeros cobrando a la vez (serializable), puntos abonados una sola vez y nunca a pedidos sin cliente.
