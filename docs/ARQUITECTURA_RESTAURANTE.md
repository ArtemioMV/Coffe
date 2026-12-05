# Sistema de Gestión de Restaurante — Arquitectura y Flujos

> **Stack:** React (Vite + TypeScript) · Node.js (NestJS) · Prisma ORM · PostgreSQL · Redis · Socket.IO · BullMQ · Nginx · Docker Compose
> **Objetivo:** que el flujo QR → Mozo → Cocina → Mozo → Caja funcione sin cuellos de botella y sin inconsistencias de datos (doble cobro, stock negativo, pedidos perdidos, estados que se pisan).

---

## Índice

1. [Aclaraciones clave del flujo](#1-aclaraciones-clave-del-flujo)
2. [Actores y aplicaciones](#2-actores-y-aplicaciones)
3. [Flujo A — Pedido por QR (cliente)](#3-flujo-a--pedido-por-qr-cliente)
4. [Flujo B — Pedido levantado por el mozo](#4-flujo-b--pedido-levantado-por-el-mozo)
5. [Máquinas de estado](#5-máquinas-de-estado)
6. [Inventario: insumos, recetas y kardex](#6-inventario-insumos-recetas-y-kardex)
7. [Administración: mesas, carta, categorías, usuarios](#7-administración-mesas-carta-categorías-usuarios)
8. [Modelo de datos (Prisma)](#8-modelo-de-datos-prisma)
9. [Tiempo real: eventos y salas](#9-tiempo-real-eventos-y-salas)
10. [API REST](#10-api-rest)
11. [Consistencia: reglas para que nada se rompa](#11-consistencia-reglas-para-que-nada-se-rompa)
12. [Rendimiento: cómo evitar cuellos de botella](#12-rendimiento-cómo-evitar-cuellos-de-botella)
13. [Parte web (frontends)](#13-parte-web-frontends)
14. [Infraestructura: Docker, Nginx, Redis, Postgres](#14-infraestructura-docker-nginx-redis-postgres)
15. [Seguridad](#15-seguridad)
16. [Estructura del monorepo](#16-estructura-del-monorepo)
17. [Observabilidad y operación](#17-observabilidad-y-operación)
18. [Roadmap por fases](#18-roadmap-por-fases)

---

## 1. Aclaraciones clave del flujo

Estas son las decisiones que resuelven las ambigüedades del flujo y evitan inconsistencias:

| # | Pregunta | Decisión |
|---|----------|----------|
| 1 | ¿El pago es por pedido o por mesa? | **Por cuenta de mesa (`CuentaMesa`)**. Una mesa puede tener varios pedidos (el cliente pide entrada, luego segundo, luego postre). Caja cobra la **cuenta**, no cada pedido. |
| 2 | ¿El estado vive en el pedido o en cada plato? | **En cada ítem (`PedidoItem`)**. Cocina prepara plato por plato y puede haber varias estaciones (cocina caliente, bar, postres). El estado del pedido se **deriva** de sus ítems. |
| 3 | ¿Qué valida el mozo en un pedido QR? | Que la mesa sea real, que el cliente esté sentado ahí y que el pedido tenga sentido (evita pedidos falsos o bromas). Puede editar cantidades/notas antes de enviar a cocina. |
| 4 | ¿Cuándo se descuenta el inventario? | Se **reserva/descuenta al enviar a cocina** (validado). Si se anula antes de prepararse, se genera un **movimiento compensatorio** (devolución). Nunca se edita un movimiento existente. |
| 5 | ¿Qué pasa si el cliente pide y nadie valida? | El pedido queda en `PENDIENTE_VALIDACION` con **SLA**: a los 2 min alerta al mozo de la zona, a los 5 min alerta al supervisor. |
| 6 | ¿Cómo sabe el mozo que caja ya cobró? | Caja cierra el pago → evento `cuenta.pagada` → notificación al mozo asignado para verificar y **liberar la mesa**. |
| 7 | ¿Quién libera la mesa? | El mozo marca **"mesa liberada"** tras verificar (o automáticamente a los X min de pagada). Así la mesa vuelve a `LIBRE` y el QR abre una cuenta nueva. |
| 8 | ¿Varios clientes en la misma mesa piden desde sus celulares? | Todos se unen a la **misma `CuentaMesa`** activa. Cada uno arma su carrito y envía pedidos independientes; el mozo los ve agrupados por mesa. |
| 9 | ¿Se puede anular un plato ya preparado? | Solo con **autorización** (rol supervisor/admin + motivo). Se registra como merma en inventario. |
| 10 | ¿División de cuenta? | Caja puede dividir por ítems o por montos (pagos parciales). La cuenta pasa a `PAGADA` cuando `sum(pagos) >= total`. |

---

## 2. Actores y aplicaciones

| Actor | App | Dispositivo típico | Acciones principales |
|-------|-----|--------------------|----------------------|
| **Cliente** | Carta Web (pública) | Celular propio vía QR | Ver carta, armar carrito, enviar pedido, ver estado, pedir cuenta, llamar al mozo |
| **Mozo** | App Mozo (PWA) | Celular/tablet | Validar pedidos QR, levantar pedidos, recoger platos, marcar atendido, pedir pre-cuenta, liberar mesa |
| **Cocina / Bar** | KDS (Kitchen Display) | Tablet/TV en cocina | Ver cola por estación, marcar en preparación / listo |
| **Caja** | App Caja | PC/tablet | Ver cuentas por pagar, cobrar (efectivo, tarjeta, Yape/Plin), dividir cuenta, emitir comprobante |
| **Administrador** | Panel Admin | PC | Carta, categorías, mesas, QR, insumos, recetas, compras, usuarios, reportes |
| **Supervisor** | App Mozo + permisos | Celular | Autorizar anulaciones, descuentos, reasignar mesas |

---

## 3. Flujo A — Pedido por QR (cliente)

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente (QR)
    participant API as API
    participant M as Mozo
    participant K as Cocina (KDS)
    participant CJ as Caja

    C->>API: Escanea QR (token firmado de mesa)
    API-->>C: Carta + CuentaMesa activa (o abre una nueva)
    C->>API: POST /pedidos (carrito + idempotencyKey)
    API-->>M: evento pedido.creado (PENDIENTE_VALIDACION)
    M->>API: Validar pedido (puede editar)
    API->>API: TX: estado ENVIADO_COCINA + descuento inventario
    API-->>K: evento item.enviado (por estación)
    API-->>C: estado "En cocina"
    K->>API: Item EN_PREPARACION
    K->>API: Item LISTO
    API-->>M: evento item.listo (recoger)
    M->>API: Item ENTREGADO
    API-->>C: estado "Servido"
    C->>API: Pedir cuenta
    API-->>M: evento cuenta.solicitada
    M->>API: Pre-cuenta → POR_PAGAR
    API-->>CJ: evento cuenta.por_pagar
    CJ->>API: Registrar pago(s)
    API->>API: TX: cuenta PAGADA + comprobante
    API-->>M: evento cuenta.pagada (verificar)
    M->>API: Liberar mesa → LIBRE
```

### Paso a paso

1. **Escaneo:** el QR contiene `https://carta.turestaurante.pe/m/{mesaToken}`. El token es firmado (HMAC) e identifica la mesa; no es el ID interno.
2. **Sesión de mesa:** si la mesa no tiene `CuentaMesa` abierta, se crea una (`ABIERTA`) y la mesa pasa a `OCUPADA`. Si ya existe, el cliente se une a ella. Se entrega un `sessionToken` corto (JWT de cliente, ~4 h) ligado a esa cuenta.
3. **Carrito:** vive en el navegador (localStorage) — no consume servidor hasta enviar. Se validan precios y disponibilidad **en el servidor al enviar**, nunca se confía en el precio del cliente.
4. **Envío:** `POST /pedidos` con `Idempotency-Key`. Si el cliente pulsa dos veces o se cae la red y reintenta, **no se duplica**.
5. **Validación del mozo:** ve el pedido resaltado en su app (sonido + vibración). Puede: aprobar, editar (cantidad, notas, quitar ítem) o rechazar con motivo (el cliente ve el motivo).
6. **Envío a cocina:** en **una sola transacción**: cambia estados de ítems a `ENVIADO`, descuenta insumos (kardex), escribe el evento en el **outbox**. Si no hay stock suficiente de algo, la transacción falla y el mozo ve qué ítem está agotado.
7. **Cocina:** cada estación ve solo sus ítems. Marca `EN_PREPARACION` → `LISTO`.
8. **Recojo:** el mozo recibe "Mesa 7: Lomo saltado listo". Lo lleva y marca `ENTREGADO` (atendido).
9. **Cuenta:** el cliente pulsa "Pedir la cuenta" o el mozo la solicita. La cuenta pasa a `POR_PAGAR` (se bloquea agregar pedidos nuevos salvo que el mozo la reabra).
10. **Caja:** cobra, emite boleta/factura. Cuenta → `PAGADA`. Llega alerta al mozo.
11. **Cierre:** el mozo verifica (cliente se retiró, todo OK) y libera la mesa → `CERRADA` / mesa `LIBRE`.

---

## 4. Flujo B — Pedido levantado por el mozo

Mismo flujo **sin la etapa de cliente ni validación**: el pedido que crea el mozo nace ya validado.

```mermaid
flowchart LR
    A[Mozo selecciona mesa] --> B{¿Cuenta abierta?}
    B -- No --> C[Abre CuentaMesa<br/>mesa OCUPADA]
    B -- Sí --> D[Usa cuenta existente]
    C --> E[Arma pedido]
    D --> E
    E --> F[Enviar a cocina<br/>TX: ENVIADO + kardex + outbox]
    F --> G[KDS por estación]
    G --> H[LISTO → mozo recoge]
    H --> I[ENTREGADO]
    I --> J[Pre-cuenta → POR_PAGAR]
    J --> K[Caja cobra → PAGADA]
    K --> L[Alerta mozo → libera mesa]
```

**Diferencias con el flujo QR:**

| Aspecto | QR (cliente) | Mozo |
|---------|-------------|------|
| `origen` | `QR` | `MOZO` |
| Estado inicial | `PENDIENTE_VALIDACION` | Directo a `ENVIADO` |
| Quién crea | `clienteSesionId` | `usuarioId` (mozo) |
| Validación | Requerida | No aplica |

Ambos flujos usan **el mismo servicio de dominio** (`PedidosService.enviarACocina`). Solo cambia el punto de entrada. Esto evita tener dos lógicas que se desincronizan.

**Casos adicionales de mozo:**
- **Para llevar / delivery:** mesa virtual (`tipo = PARA_LLEVAR`), mismo flujo.
- **Juntar mesas:** se mueven pedidos de una cuenta a otra (transacción) y se marca la mesa secundaria como `UNIDA`.
- **Cambio de mesa:** se reasigna la `CuentaMesa` a otra mesa libre (transacción con lock de ambas mesas).

---

## 5. Máquinas de estado

Las transiciones se validan en el backend con una tabla de transiciones permitidas. **Cualquier transición no listada se rechaza con 409.**

### 5.1 Mesa

```mermaid
stateDiagram-v2
    [*] --> LIBRE
    LIBRE --> OCUPADA: se abre cuenta (QR o mozo)
    LIBRE --> RESERVADA: reserva
    RESERVADA --> OCUPADA: llegan clientes
    RESERVADA --> LIBRE: no show / cancelada
    OCUPADA --> POR_PAGAR: cuenta solicitada
    POR_PAGAR --> OCUPADA: reabre (pide algo más)
    POR_PAGAR --> PAGADA: caja cobra
    PAGADA --> LIBRE: mozo libera
    LIBRE --> INACTIVA: admin
    INACTIVA --> LIBRE: admin
```

### 5.2 CuentaMesa

| Estado | Significado | Quién lo cambia |
|--------|-------------|-----------------|
| `ABIERTA` | Recibe pedidos | Sistema al abrir mesa |
| `POR_PAGAR` | Pre-cuenta emitida, bloqueada para nuevos pedidos | Mozo / cliente |
| `PAGADA` | `sum(pagos) >= total` | Caja |
| `CERRADA` | Mesa liberada | Mozo (o auto) |
| `ANULADA` | Abierta por error, sin consumo | Supervisor |

**Regla:** solo puede existir **una cuenta no cerrada por mesa** → índice único parcial en Postgres:

```sql
CREATE UNIQUE INDEX uq_cuenta_activa_por_mesa
  ON "CuentaMesa" ("mesaId")
  WHERE estado IN ('ABIERTA','POR_PAGAR','PAGADA');
```

Esto hace **imposible** que dos clientes escaneando a la vez creen dos cuentas para la misma mesa (el segundo INSERT falla y se reintenta uniéndose a la existente).

### 5.3 Pedido (cabecera)

| Estado | Se calcula como |
|--------|-----------------|
| `PENDIENTE_VALIDACION` | Pedido QR no validado |
| `RECHAZADO` | Mozo lo rechazó |
| `EN_COCINA` | Al menos un ítem en `ENVIADO` o `EN_PREPARACION` |
| `LISTO` | Todos los ítems activos en `LISTO` o `ENTREGADO`, al menos uno `LISTO` |
| `ENTREGADO` | Todos los ítems activos en `ENTREGADO` |
| `ANULADO` | Todos los ítems anulados |

El estado del pedido **se recalcula en la misma transacción** en que cambia un ítem.

### 5.4 PedidoItem (lo que maneja cocina)

```mermaid
stateDiagram-v2
    [*] --> PENDIENTE: pedido QR sin validar
    [*] --> ENVIADO: pedido de mozo
    PENDIENTE --> ENVIADO: mozo valida
    PENDIENTE --> ANULADO: mozo rechaza/quita
    ENVIADO --> EN_PREPARACION: cocina toma
    ENVIADO --> ANULADO: anulación (devuelve stock)
    EN_PREPARACION --> LISTO: cocina termina
    EN_PREPARACION --> ANULADO: requiere supervisor (merma)
    LISTO --> ENTREGADO: mozo sirve
    LISTO --> ANULADO: requiere supervisor (merma)
```

| Transición | Roles | Efecto en inventario |
|-----------|-------|---------------------|
| `PENDIENTE → ENVIADO` | MOZO | Salida por venta |
| `ENVIADO → ANULADO` | MOZO, SUPERVISOR | Entrada por devolución |
| `EN_PREPARACION/LISTO → ANULADO` | SUPERVISOR | Ninguno (queda como merma, se registra motivo) |
| `ENVIADO → EN_PREPARACION` | COCINA | — |
| `EN_PREPARACION → LISTO` | COCINA | — |
| `LISTO → ENTREGADO` | MOZO | — |

### 5.5 Pago

`PENDIENTE → CONFIRMADO` (o `RECHAZADO` / `ANULADO`). Los pagos con tarjeta/Yape que dependen de confirmación externa quedan en `PENDIENTE` hasta el callback o confirmación manual de caja.

---

## 6. Inventario: insumos, recetas y kardex

### 6.1 Conceptos

- **Insumo:** materia prima (arroz, lomo, cebolla, gaseosa). Tiene unidad base (g, ml, und), stock mínimo y costo promedio.
- **Receta (escandallo):** qué insumos y cuánto consume un producto. `Lomo saltado = 200 g lomo + 100 g papa + 50 g cebolla + 150 g arroz...`
- **Preparaciones intermedias (sub-recetas):** salsas, bases, fondos que se preparan por lote. Son insumos con su propia receta (`esPreparacion = true`). Producir un lote descuenta sus insumos y suma stock de la preparación.
- **Productos sin receta:** bebidas embotelladas → receta de 1 unidad del insumo.
- **Modificadores:** "sin cebolla", "extra queso" → pueden tener ajuste de receta (+/- insumo) y de precio.

### 6.2 Kardex (libro de movimientos)

**El stock nunca se edita directamente.** Todo cambio es un `MovimientoInventario` inmutable:

| Tipo | Signo | Origen |
|------|-------|--------|
| `COMPRA` | + | Ingreso de compra a proveedor |
| `VENTA` | − | Ítem enviado a cocina |
| `DEVOLUCION_VENTA` | + | Ítem anulado antes de preparar |
| `PRODUCCION_SALIDA` | − | Insumos usados en una preparación |
| `PRODUCCION_ENTRADA` | + | Lote de preparación terminado |
| `MERMA` | − | Pérdida, vencimiento, plato anulado preparado |
| `AJUSTE` | ± | Conteo físico (inventario cíclico) |

`Insumo.stockActual` es un **saldo cacheado** que se actualiza en la **misma transacción** que inserta el movimiento:

```sql
UPDATE "Insumo"
SET "stockActual" = "stockActual" - $cantidad, version = version + 1
WHERE id = $insumoId AND "stockActual" >= $cantidad   -- impide stock negativo
RETURNING "stockActual";
```

Si `RETURNING` no devuelve fila → no hay stock → la transacción completa hace rollback. Un job nocturno verifica `stockActual == SUM(movimientos)` y alerta si difiere.

> **Configurable:** algunos restaurantes prefieren permitir stock negativo (vender aunque el conteo esté desfasado) y alertar. Se controla con `Configuracion.permitirStockNegativo`.

### 6.3 Disponibilidad de la carta

- Cuando un insumo cae bajo el mínimo → alerta a admin/cocina.
- Cuando un insumo no alcanza para preparar un producto → el producto se marca **agotado automáticamente** y se emite `producto.disponibilidad` a todas las cartas abiertas (el cliente lo ve gris al instante).
- Cocina también puede marcar manualmente "86" (agotado) un plato desde el KDS.

### 6.4 Compras y proveedores

`Proveedor` → `OrdenCompra` (BORRADOR → ENVIADA → RECIBIDA parcial/total) → cada recepción genera movimientos `COMPRA` y recalcula **costo promedio ponderado**.

### 6.5 Reportes de inventario

- Kardex por insumo y rango de fechas.
- Consumo teórico (por recetas vendidas) vs consumo real (por conteo físico) → **% de merma no explicada**.
- Costo de plato y margen por producto (food cost %).
- Sugerido de compra según consumo promedio y stock mínimo.

---

## 7. Administración: mesas, carta, categorías, usuarios

### 7.1 Mesas y zonas
- **Zonas** (Salón, Terraza, Barra, Segundo piso) con mozos asignados por turno.
- **Mesas**: número, capacidad, zona, posición `x,y` para el **plano visual** (drag & drop en el admin).
- **QR por mesa**: generación e impresión en PDF (lote), con opción de **rotar token** si un QR se filtra (el QR viejo deja de funcionar).
- Estado en tiempo real en el plano: colores por estado + tiempo transcurrido.

### 7.2 Carta
- **Categorías** con orden, icono/imagen, horario de disponibilidad (desayuno 7–11, menú del día 12–16, carta noche).
- **Productos**: nombre, descripción, foto, precio, estación de cocina, tiempo estimado, alérgenos, etiquetas (picante, vegetariano), receta, visible en QR sí/no.
- **Grupos de modificadores**: "Término de la carne" (obligatorio, 1 opción), "Extras" (opcional, múltiples, con precio).
- **Combos / menú del día**: producto compuesto por opciones (entrada + fondo + refresco).
- **Precios por canal** (salón / para llevar) opcional.
- **Versionado de precio**: el `PedidoItem` guarda `precioUnitario` y `nombreSnapshot` al momento de pedir; cambiar la carta nunca altera pedidos pasados.

### 7.3 Estaciones de cocina
`Cocina caliente`, `Cocina fría`, `Parrilla`, `Bar`, `Postres`. Cada producto pertenece a una. Cada KDS se suscribe a una o varias estaciones.

### 7.4 Usuarios, roles y turnos
- Roles: `ADMIN`, `SUPERVISOR`, `MOZO`, `COCINA`, `CAJA`.
- Login con usuario + PIN rápido (4–6 dígitos) en dispositivos compartidos.
- **Turnos de caja**: apertura con monto inicial, cierre con arqueo (esperado vs contado por medio de pago). Ningún pago se registra sin turno de caja abierto.

### 7.5 Configuración
Datos del negocio (RUC, razón social), IGV, recargo por servicio opcional, series de comprobantes, SLA de validación, liberación automática de mesas, permitir stock negativo, propina.

---

## 8. Modelo de datos (Prisma)

> Esquema central. Los montos usan `Decimal(10,2)` — **nunca `Float`** para dinero.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ───────────── Usuarios ─────────────
enum Rol { ADMIN SUPERVISOR MOZO COCINA CAJA }

model Usuario {
  id           String   @id @default(uuid())
  nombre       String
  usuario      String   @unique
  passwordHash String
  pinHash      String?
  rol          Rol
  activo       Boolean  @default(true)
  zonas        ZonaMozo[]
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}

// ───────────── Mesas ─────────────
enum EstadoMesa { LIBRE OCUPADA POR_PAGAR PAGADA RESERVADA INACTIVA UNIDA }
enum TipoMesa   { SALON PARA_LLEVAR DELIVERY }

model Zona {
  id     String     @id @default(uuid())
  nombre String     @unique
  orden  Int        @default(0)
  mesas  Mesa[]
  mozos  ZonaMozo[]
}

model ZonaMozo {
  zonaId    String
  usuarioId String
  zona      Zona    @relation(fields: [zonaId], references: [id])
  usuario   Usuario @relation(fields: [usuarioId], references: [id])
  @@id([zonaId, usuarioId])
}

model Mesa {
  id        String     @id @default(uuid())
  numero    String     @unique
  capacidad Int
  tipo      TipoMesa   @default(SALON)
  estado    EstadoMesa @default(LIBRE)
  qrToken   String     @unique          // rotable
  posX      Int        @default(0)
  posY      Int        @default(0)
  zonaId    String
  zona      Zona       @relation(fields: [zonaId], references: [id])
  cuentas   CuentaMesa[]
  version   Int        @default(0)       // optimistic locking
  updatedAt DateTime   @updatedAt
}

// ───────────── Cuenta de mesa ─────────────
enum EstadoCuenta { ABIERTA POR_PAGAR PAGADA CERRADA ANULADA }

model CuentaMesa {
  id          String       @id @default(uuid())
  codigo      Int          @default(autoincrement()) // número visible
  mesaId      String
  mesa        Mesa         @relation(fields: [mesaId], references: [id])
  mozoId      String?
  estado      EstadoCuenta @default(ABIERTA)
  comensales  Int?
  subtotal    Decimal      @default(0) @db.Decimal(10, 2)
  descuento   Decimal      @default(0) @db.Decimal(10, 2)
  total       Decimal      @default(0) @db.Decimal(10, 2)
  pagado      Decimal      @default(0) @db.Decimal(10, 2)
  pedidos     Pedido[]
  pagos       Pago[]
  comprobantes Comprobante[]
  abiertaEn   DateTime     @default(now())
  pagadaEn    DateTime?
  cerradaEn   DateTime?
  version     Int          @default(0)
  @@index([mesaId, estado])
  @@index([estado])
  // + índice único parcial vía migración SQL (ver 5.2)
}

// ───────────── Carta ─────────────
model Categoria {
  id          String     @id @default(uuid())
  nombre      String
  orden       Int        @default(0)
  imagenUrl   String?
  activa      Boolean    @default(true)
  horaInicio  String?    // "07:00"
  horaFin     String?    // "11:00"
  productos   Producto[]
}

model Estacion {
  id        String     @id @default(uuid())
  nombre    String     @unique   // Cocina caliente, Bar...
  productos Producto[]
}

model Producto {
  id            String    @id @default(uuid())
  nombre        String
  descripcion   String?
  imagenUrl     String?
  precio        Decimal   @db.Decimal(10, 2)
  categoriaId   String
  categoria     Categoria @relation(fields: [categoriaId], references: [id])
  estacionId    String
  estacion      Estacion  @relation(fields: [estacionId], references: [id])
  tiempoMin     Int?
  visibleQR     Boolean   @default(true)
  activo        Boolean   @default(true)
  agotado       Boolean   @default(false)
  etiquetas     String[]
  orden         Int       @default(0)
  receta        RecetaItem[]
  gruposMod     ProductoGrupoModificador[]
  updatedAt     DateTime  @updatedAt
  @@index([categoriaId, activo])
}

model GrupoModificador {
  id          String  @id @default(uuid())
  nombre      String  // "Término", "Extras"
  obligatorio Boolean @default(false)
  minSel      Int     @default(0)
  maxSel      Int     @default(1)
  opciones    Modificador[]
  productos   ProductoGrupoModificador[]
}

model ProductoGrupoModificador {
  productoId String
  grupoId    String
  producto   Producto         @relation(fields: [productoId], references: [id])
  grupo      GrupoModificador @relation(fields: [grupoId], references: [id])
  @@id([productoId, grupoId])
}

model Modificador {
  id          String  @id @default(uuid())
  grupoId     String
  grupo       GrupoModificador @relation(fields: [grupoId], references: [id])
  nombre      String
  precioExtra Decimal @default(0) @db.Decimal(10, 2)
  insumoId    String?           // ajuste de receta opcional
  cantidad    Decimal? @db.Decimal(12, 3) // + suma, - resta
}

// ───────────── Pedidos ─────────────
enum OrigenPedido  { QR MOZO }
enum EstadoPedido  { PENDIENTE_VALIDACION RECHAZADO EN_COCINA LISTO ENTREGADO ANULADO }
enum EstadoItem    { PENDIENTE ENVIADO EN_PREPARACION LISTO ENTREGADO ANULADO }

model Pedido {
  id              String       @id @default(uuid())
  numero          Int          @default(autoincrement())
  cuentaId        String
  cuenta          CuentaMesa   @relation(fields: [cuentaId], references: [id])
  origen          OrigenPedido
  estado          EstadoPedido
  creadoPorId     String?      // mozo
  clienteSesionId String?      // QR
  validadoPorId   String?
  validadoEn      DateTime?
  motivoRechazo   String?
  nota            String?
  idempotencyKey  String       @unique
  items           PedidoItem[]
  createdAt       DateTime     @default(now())
  version         Int          @default(0)
  @@index([cuentaId])
  @@index([estado, createdAt])
}

model PedidoItem {
  id              String     @id @default(uuid())
  pedidoId        String
  pedido          Pedido     @relation(fields: [pedidoId], references: [id])
  productoId      String
  nombreSnapshot  String     // nombre al momento del pedido
  precioUnitario  Decimal    @db.Decimal(10, 2)
  cantidad        Int
  modificadores   Json       // [{id, nombre, precioExtra}]
  nota            String?
  estacionId      String
  estado          EstadoItem
  enviadoEn       DateTime?
  preparacionEn   DateTime?
  listoEn         DateTime?
  entregadoEn     DateTime?
  anuladoEn       DateTime?
  anuladoPorId    String?
  motivoAnulacion String?
  version         Int        @default(0)
  @@index([estacionId, estado])   // consulta del KDS
  @@index([pedidoId])
}

// ───────────── Caja / Pagos ─────────────
enum MedioPago   { EFECTIVO TARJETA YAPE PLIN TRANSFERENCIA }
enum EstadoPago  { PENDIENTE CONFIRMADO RECHAZADO ANULADO }

model TurnoCaja {
  id            String    @id @default(uuid())
  cajeroId      String
  montoApertura Decimal   @db.Decimal(10, 2)
  montoCierre   Decimal?  @db.Decimal(10, 2)
  abiertoEn     DateTime  @default(now())
  cerradoEn     DateTime?
  pagos         Pago[]
}

model Pago {
  id             String     @id @default(uuid())
  cuentaId       String
  cuenta         CuentaMesa @relation(fields: [cuentaId], references: [id])
  turnoId        String
  turno          TurnoCaja  @relation(fields: [turnoId], references: [id])
  medio          MedioPago
  monto          Decimal    @db.Decimal(10, 2)
  recibido       Decimal?   @db.Decimal(10, 2) // efectivo
  vuelto         Decimal?   @db.Decimal(10, 2)
  referencia     String?    // nro operación
  estado         EstadoPago @default(CONFIRMADO)
  idempotencyKey String     @unique
  createdAt      DateTime   @default(now())
  @@index([cuentaId])
}

enum TipoComprobante { BOLETA FACTURA TICKET }

model Comprobante {
  id          String          @id @default(uuid())
  cuentaId    String
  cuenta      CuentaMesa      @relation(fields: [cuentaId], references: [id])
  tipo        TipoComprobante
  serie       String
  correlativo Int
  clienteDoc  String?
  clienteNom  String?
  total       Decimal         @db.Decimal(10, 2)
  igv         Decimal         @db.Decimal(10, 2)
  createdAt   DateTime        @default(now())
  @@unique([serie, correlativo])
}

// ───────────── Inventario ─────────────
enum TipoMovimiento {
  COMPRA VENTA DEVOLUCION_VENTA PRODUCCION_SALIDA PRODUCCION_ENTRADA MERMA AJUSTE
}

model Insumo {
  id             String   @id @default(uuid())
  nombre         String   @unique
  unidad         String   // g, ml, und
  stockActual    Decimal  @default(0) @db.Decimal(12, 3)
  stockMinimo    Decimal  @default(0) @db.Decimal(12, 3)
  costoPromedio  Decimal  @default(0) @db.Decimal(12, 4)
  esPreparacion  Boolean  @default(false)
  activo         Boolean  @default(true)
  movimientos    MovimientoInventario[]
  version        Int      @default(0)
}

model RecetaItem {
  id         String   @id @default(uuid())
  productoId String
  producto   Producto @relation(fields: [productoId], references: [id])
  insumoId   String
  cantidad   Decimal  @db.Decimal(12, 3)
  @@unique([productoId, insumoId])
}

model MovimientoInventario {
  id           String         @id @default(uuid())
  insumoId     String
  insumo       Insumo         @relation(fields: [insumoId], references: [id])
  tipo         TipoMovimiento
  cantidad     Decimal        @db.Decimal(12, 3) // con signo
  costoUnit    Decimal?       @db.Decimal(12, 4)
  saldo        Decimal        @db.Decimal(12, 3) // saldo después del mov.
  refTipo      String?        // PedidoItem, OrdenCompra, Produccion...
  refId        String?
  usuarioId    String?
  motivo       String?
  createdAt    DateTime       @default(now())
  @@index([insumoId, createdAt])
  @@index([refTipo, refId])
}

// ───────────── Outbox y auditoría ─────────────
model OutboxEvento {
  id          BigInt    @id @default(autoincrement())
  tipo        String    // pedido.creado, item.listo...
  payload     Json
  publicado   Boolean   @default(false)
  createdAt   DateTime  @default(now())
  publicadoEn DateTime?
  @@index([publicado, id])
}

model Auditoria {
  id        BigInt   @id @default(autoincrement())
  usuarioId String?
  accion    String
  entidad   String
  entidadId String
  antes     Json?
  despues   Json?
  ip        String?
  createdAt DateTime @default(now())
  @@index([entidad, entidadId])
}
```

---

## 9. Tiempo real: eventos y salas

### 9.1 Patrón: Transactional Outbox

```
[Request] → TX Postgres { cambia datos + INSERT OutboxEvento } → COMMIT
                                     │
            [Worker outbox] lee no publicados (FOR UPDATE SKIP LOCKED)
                                     │
                         Redis Pub/Sub / Socket.IO adapter
                                     │
              ┌──────────┬───────────┼──────────┬──────────┐
           cliente      mozo        kds        caja      admin
```

**Por qué:** si se emitiera el socket antes o fuera de la transacción, un rollback dejaría a cocina viendo un pedido que no existe (o al revés, un pedido guardado que cocina nunca recibió). Con outbox, **el evento existe si y solo si los datos se guardaron**.

### 9.2 Salas (rooms) de Socket.IO

| Sala | Quién se une | Recibe |
|------|-------------|--------|
| `cuenta:{cuentaId}` | Clientes QR de esa mesa | Estado de sus pedidos, rechazo, cuenta |
| `zona:{zonaId}` | Mozos de la zona | Pedidos por validar, ítems listos, cuenta pagada |
| `mozo:{usuarioId}` | Mozo específico | Alertas personales |
| `estacion:{estacionId}` | KDS de esa estación | Ítems nuevos, anulaciones |
| `caja` | Cajeros | Cuentas por pagar |
| `admin` | Admin/supervisor | Plano de mesas, alertas de stock, SLA |
| `carta` | Todos los clientes QR | Producto agotado / disponible |

### 9.3 Catálogo de eventos

| Evento | Payload mínimo | Salas destino |
|--------|---------------|--------------|
| `pedido.creado` | pedidoId, mesa, origen, items | `zona:*`, `admin` |
| `pedido.validado` | pedidoId | `cuenta:*`, `zona:*` |
| `pedido.rechazado` | pedidoId, motivo | `cuenta:*` |
| `item.enviado` | itemId, pedidoId, mesa, producto, cantidad, mods, nota | `estacion:*` |
| `item.estado` | itemId, estado, ts | `estacion:*`, `cuenta:*`, `zona:*` |
| `item.listo` | itemId, mesa, producto | `zona:*`, `mozo:*` |
| `item.anulado` | itemId, motivo | `estacion:*`, `cuenta:*` |
| `cuenta.solicitada` | cuentaId, mesa | `zona:*` |
| `cuenta.por_pagar` | cuentaId, mesa, total | `caja` |
| `cuenta.pagada` | cuentaId, mesa | `mozo:*`, `zona:*`, `cuenta:*`, `admin` |
| `mesa.estado` | mesaId, estado | `admin`, `zona:*` |
| `producto.disponibilidad` | productoId, agotado | `carta`, `zona:*` |
| `stock.bajo` | insumoId, stock, minimo | `admin` |
| `llamar.mozo` | mesa, motivo | `zona:*` |
| `sla.validacion` | pedidoId, minutos | `zona:*` / `admin` |

### 9.4 Reconexión sin perder eventos

Los sockets son **notificaciones, no la fuente de verdad**. Cada evento lleva `seq` (id del outbox). Al reconectar:

1. El cliente envía su último `seq` recibido.
2. Si la brecha es pequeña, el servidor reenvía los eventos faltantes desde el outbox.
3. Si es grande, el cliente hace **refetch completo** del estado (`GET /kds/estacion/:id`, `GET /mozo/zona/:id`).

Además, cada pantalla hace un refetch liviano cada 30–60 s como red de seguridad (con React Query). Así una tablet de cocina que perdió WiFi **nunca** se queda con pedidos fantasma.

---

## 10. API REST

Prefijo `/api/v1`. Todas las mutaciones aceptan `Idempotency-Key` y devuelven la entidad con su `version`.

### Público (cliente QR)
| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/public/mesa/:qrToken` | Valida QR, abre/une cuenta, devuelve `sessionToken` |
| GET | `/public/carta` | Carta (cacheada en Redis) |
| POST | `/public/pedidos` | Crear pedido (carrito) |
| GET | `/public/cuenta` | Estado de pedidos y total de la cuenta |
| POST | `/public/cuenta/solicitar` | Pedir la cuenta |
| POST | `/public/llamar-mozo` | Llamar al mozo (rate limited) |

### Mozo
| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/mozo/mesas` | Mesas de su zona con estado |
| POST | `/mozo/mesas/:id/abrir` | Abrir cuenta |
| POST | `/mozo/pedidos` | Crear pedido directo (nace ENVIADO) |
| GET | `/mozo/pedidos/pendientes` | Pedidos QR por validar |
| POST | `/mozo/pedidos/:id/validar` | Validar (con ediciones opcionales) |
| POST | `/mozo/pedidos/:id/rechazar` | Rechazar con motivo |
| POST | `/mozo/items/:id/entregar` | Marcar ENTREGADO |
| POST | `/mozo/items/:id/anular` | Anular (supervisor si ya se preparó) |
| POST | `/mozo/cuentas/:id/precuenta` | Pasar a POR_PAGAR |
| POST | `/mozo/cuentas/:id/reabrir` | Volver a ABIERTA |
| POST | `/mozo/mesas/:id/liberar` | Liberar mesa pagada |
| POST | `/mozo/mesas/:id/mover` | Cambiar/juntar mesas |

### Cocina (KDS)
| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/kds/estaciones/:id/items` | Cola activa de la estación |
| POST | `/kds/items/:id/preparar` | EN_PREPARACION |
| POST | `/kds/items/:id/listo` | LISTO |
| POST | `/kds/items/lote/listo` | Varios ítems a la vez (bump) |
| POST | `/kds/productos/:id/agotar` | Marcar 86 |

### Caja
| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/caja/turnos/abrir` · `/cerrar` | Turno y arqueo |
| GET | `/caja/cuentas?estado=POR_PAGAR` | Cuentas por cobrar |
| GET | `/caja/cuentas/:id` | Detalle con ítems |
| POST | `/caja/cuentas/:id/pagos` | Registrar pago (parcial o total) |
| POST | `/caja/cuentas/:id/dividir` | División por ítems/montos |
| POST | `/caja/cuentas/:id/descuento` | Descuento (supervisor) |
| POST | `/caja/cuentas/:id/comprobante` | Emitir boleta/factura |

### Admin
CRUD de `zonas`, `mesas` (+ `/mesas/:id/rotar-qr`, `/mesas/qr/pdf`), `categorias`, `productos` (+ receta, modificadores), `estaciones`, `insumos`, `proveedores`, `compras`, `producciones`, `ajustes`, `usuarios`, `configuracion`, y `/reportes/*`.

### Errores estándar
| Código | Caso |
|--------|------|
| 400 | Validación (Zod/class-validator) |
| 401/403 | Sin sesión / rol no permitido |
| 404 | No existe |
| 409 | Transición inválida o `version` desactualizada (otro usuario cambió el dato) |
| 422 | Regla de negocio (sin stock, cuenta no abierta, turno de caja cerrado) |
| 429 | Rate limit |

---

## 11. Consistencia: reglas para que nada se rompa

| Riesgo | Solución |
|--------|----------|
| **Pedido duplicado** (doble click, reintento de red) | `Idempotency-Key` único en `Pedido` y `Pago`. Si llega repetida, se devuelve la respuesta original (guardada en Redis 24 h). |
| **Dos cuentas para la misma mesa** | Índice único parcial (5.2) + `INSERT ... ON CONFLICT` → unirse a la existente. |
| **Dos mozos validan el mismo pedido** | `UPDATE ... WHERE id=? AND estado='PENDIENTE_VALIDACION' AND version=?`. El segundo recibe 409 "ya fue validado por Juan". |
| **Cocina y mozo cambian el mismo ítem a la vez** | Optimistic locking con `version` + tabla de transiciones válidas. |
| **Stock negativo por pedidos simultáneos** | `UPDATE ... WHERE stockActual >= cantidad` dentro de la TX. Locks de insumos **ordenados por id** para evitar deadlocks. |
| **Doble cobro** | `Pago.idempotencyKey` único + `SELECT ... FOR UPDATE` de la cuenta al registrar pago + validar `pagado + monto <= total` (o vuelto en efectivo). |
| **Cambiar precio en carta altera cuentas abiertas** | `PedidoItem` guarda snapshot de nombre y precio. |
| **Socket emitido pero TX revertida** | Outbox (9.1). |
| **Tablet desconectada pierde pedidos** | `seq` + refetch (9.4). |
| **Total de cuenta desfasado** | Totales recalculados en la misma TX que agrega/anula ítems o registra pagos. Job de verificación nocturna. |
| **Correlativos de comprobante repetidos** | Secuencia por serie con `UPDATE serie SET correlativo = correlativo + 1 RETURNING` dentro de la TX + `@@unique([serie, correlativo])`. |
| **Pedidos a una cuenta ya pagada** | Solo se aceptan pedidos si cuenta está `ABIERTA` (verificado con lock). |
| **Anulaciones abusivas** | Roles + motivo obligatorio + auditoría con antes/después. |
| **Hora inconsistente** | Todo en UTC en BD (`timestamptz`), se muestra en `America/Lima`. |

### Ejemplo: servicio `enviarACocina` (pseudocódigo NestJS + Prisma)

```ts
async enviarACocina(pedidoId: string, version: number, usuarioId: string) {
  return this.prisma.$transaction(async (tx) => {
    // 1. Transición con optimistic lock
    const res = await tx.pedido.updateMany({
      where: { id: pedidoId, version, estado: 'PENDIENTE_VALIDACION' },
      data:  { estado: 'EN_COCINA', validadoPorId: usuarioId,
               validadoEn: new Date(), version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException('El pedido ya fue procesado');

    const pedido = await tx.pedido.findUniqueOrThrow({
      where: { id: pedidoId },
      include: { items: true, cuenta: true },
    });
    if (pedido.cuenta.estado !== 'ABIERTA')
      throw new UnprocessableEntityException('La cuenta no está abierta');

    // 2. Ítems a ENVIADO
    await tx.pedidoItem.updateMany({
      where: { pedidoId, estado: 'PENDIENTE' },
      data:  { estado: 'ENVIADO', enviadoEn: new Date() },
    });

    // 3. Consumo de insumos agregado y ordenado (evita deadlocks)
    const consumo = await this.recetas.calcularConsumo(tx, pedido.items); // Map<insumoId, cantidad>
    for (const [insumoId, cant] of [...consumo].sort(([a], [b]) => a.localeCompare(b))) {
      await this.inventario.salida(tx, { insumoId, cantidad: cant, tipo: 'VENTA',
                                         refTipo: 'Pedido', refId: pedidoId, usuarioId });
    }

    // 4. Recalcular totales de la cuenta
    await this.cuentas.recalcularTotales(tx, pedido.cuentaId);

    // 5. Outbox (se publica después del commit)
    await tx.outboxEvento.createMany({ data: [
      { tipo: 'pedido.validado', payload: { pedidoId, cuentaId: pedido.cuentaId } },
      ...pedido.items.map((i) => ({ tipo: 'item.enviado', payload: { itemId: i.id, estacionId: i.estacionId } })),
    ]});

    return pedido;
  }, { isolationLevel: 'ReadCommitted', timeout: 10_000 });
}
```

---

## 12. Rendimiento: cómo evitar cuellos de botella

### 12.1 Puntos críticos y su solución

| Posible cuello de botella | Solución |
|--------------------------|----------|
| **Carta consultada por todos los clientes** | Cache en Redis (`carta:v{n}`) + `ETag`/`Cache-Control` en Nginx. Se invalida incrementando versión cuando admin edita. Imágenes en `/uploads` servidas por Nginx (o CDN), en WebP con tamaños responsivos. |
| **Mozo como embudo de validación** | SLA con alertas escaladas, validación con un toque desde la notificación, **validación en lote** por mesa, y opción configurable de **auto-validar** a clientes de mesas ya validadas una vez (cliente de confianza). |
| **Cocina saturada** | KDS por estación, orden por tiempo + prioridad, colores por demora (verde/amarillo/rojo), "bump" de varios ítems, agrupación de ítems iguales ("x3 Ceviche"). |
| **Caja en hora punta** | Varias cajas en paralelo (turnos independientes), pre-cuenta preparada por el mozo, cobro rápido con montos sugeridos. |
| **Conexiones de BD** | Prisma con pool limitado por instancia + **PgBouncer** en modo transaction si hay más de 2 réplicas de API. |
| **Transacciones largas con locks** | TX cortas: nada de llamadas HTTP externas (impresoras, SUNAT, pasarelas) dentro de la TX; eso va a **colas BullMQ** después del commit. |
| **Fan-out de websockets** | Socket.IO con **Redis adapter** → la API escala horizontalmente; Nginx con sticky sessions (`ip_hash`) para el upgrade a WebSocket. |
| **Impresión de comandas/tickets** | Cola `impresion` en BullMQ con reintentos; un agente local (print bridge) en la red del restaurante consume la cola. Si la impresora falla, la comanda sigue visible en KDS. |
| **Reportes pesados** | Se ejecutan sobre **vistas materializadas** refrescadas por job, o réplica de lectura. Nunca sobre tablas calientes en hora punta. |
| **Crecimiento de outbox/auditoría** | Purga/archivado de eventos publicados > 7 días; particionado mensual de `MovimientoInventario` y `Auditoria` cuando crezcan. |

### 12.2 Uso de Redis

| Clave / uso | TTL | Propósito |
|-------------|-----|-----------|
| `carta:v{n}` | ∞ (se versiona) | Carta serializada |
| `idem:{key}` | 24 h | Respuesta guardada de idempotencia |
| `sess:cliente:{id}` | 4 h | Sesión QR |
| `rl:{ip}:{ruta}` | 1 min | Rate limit |
| `mesa:estado:{id}` | — | Estado rápido para plano (fuente de verdad: Postgres) |
| `lock:{recurso}` | 5 s | Locks distribuidos puntuales (p. ej. jobs únicos) |
| BullMQ `outbox`, `impresion`, `sla`, `stock`, `reportes`, `comprobantes` | — | Colas de trabajo |
| Socket.IO adapter | — | Pub/Sub entre réplicas |

> Redis es **acelerador**, no fuente de verdad. Si Redis se reinicia, el sistema reconstruye todo desde Postgres.

### 12.3 Jobs (BullMQ)

| Cola | Frecuencia | Tarea |
|------|-----------|-------|
| `outbox` | continuo (cada 200 ms o LISTEN/NOTIFY) | Publicar eventos |
| `sla` | cada 30 s | Pedidos sin validar, ítems demorados, cuentas pagadas sin liberar |
| `stock` | al mover inventario | Recalcular agotados y alertas de mínimo |
| `impresion` | por evento | Comandas y tickets |
| `comprobantes` | por evento | Envío a OSE/SUNAT (si aplica) con reintentos |
| `mantenimiento` | nocturno | Verificar kardex vs saldo, refrescar vistas, purgar outbox, backup |

---

## 13. Parte web (frontends)

Todas en **React + Vite + TypeScript**, en un monorepo con un paquete UI compartido.

### 13.1 Librerías comunes

| Necesidad | Librería |
|-----------|---------|
| Estado del servidor + cache | TanStack Query |
| Estado local (carrito, UI) | Zustand (con persist en localStorage para el carrito) |
| Ruteo | React Router |
| Formularios | React Hook Form + Zod (esquemas compartidos con backend) |
| UI | Tailwind CSS + shadcn/ui (Radix) |
| Tiempo real | socket.io-client |
| Tablas admin | TanStack Table |
| Gráficos | Recharts |
| Plano de mesas | react-konva o dnd-kit |
| PWA | vite-plugin-pwa (instalable, offline shell, notificaciones) |
| QR | `qrcode` (generar) |
| i18n / formato | `Intl` con `es-PE`, moneda PEN |

### 13.2 Carta Web (cliente QR) — `carta.dominio.pe`

**Prioridad: rapidez en celulares de gama baja y datos móviles.**

Pantallas:
1. **Bienvenida** — nombre del restaurante, mesa N°, botón "Ver carta". (Opcional: número de comensales.)
2. **Carta** — tabs/scroll por categorías con sticky header, buscador, filtros (vegetariano, picante), productos con foto, precio, etiqueta "Agotado" en tiempo real.
3. **Detalle de producto** — foto grande, descripción, alérgenos, modificadores (obligatorios marcados), nota libre, cantidad.
4. **Carrito** — resumen, editar, total estimado, "Enviar pedido".
5. **Mis pedidos** — línea de tiempo por pedido: *Enviado → Validado → En cocina → Listo → Servido*, actualizado en vivo.
6. **Cuenta** — consumo total de la mesa, botón "Pedir la cuenta", botón "Llamar al mozo".

Detalles:
- Bundle inicial < 150 KB gzip, imágenes lazy, skeletons.
- Funciona sin login. La sesión se liga a la cuenta de mesa.
- Si la cuenta se cierra (mesa liberada), la sesión expira y la pantalla lo indica.
- Mensajes claros si el mozo rechaza o edita algo del pedido.
- Accesible: tamaños táctiles ≥ 44 px, contraste AA.

### 13.3 App Mozo (PWA) — `staff.dominio.pe/mozo`

Pantallas:
1. **Login con PIN** + selección de zona/turno.
2. **Plano de mesas** — grilla o plano con colores por estado, badge de "pedido por validar" y "plato listo", tiempo de ocupación.
3. **Bandeja de validación** — lista de pedidos QR pendientes con contador de SLA; aprobar/editar/rechazar con un toque.
4. **Mesa (detalle)** — pedidos agrupados, estado de cada ítem, botón "Nuevo pedido", "Pre-cuenta", "Mover/Juntar", "Liberar".
5. **Toma de pedido** — carta compacta optimizada para velocidad (búsqueda, favoritos, últimos usados), modificadores rápidos, enviar.
6. **Para recoger** — lista de ítems `LISTO` por mesa; marcar entregado (individual o todos).
7. **Notificaciones** — push + sonido + vibración: pedido QR nuevo, plato listo, cuenta pagada, llamado de mesa.

### 13.4 KDS (Cocina / Bar) — `staff.dominio.pe/kds`

- Pantalla horizontal, modo kiosco, letra grande, **sin scroll innecesario**.
- Selección de estación(es) al iniciar.
- Tarjetas por pedido/mesa con ítems, modificadores y notas resaltadas (ej. **SIN CEBOLLA** en rojo).
- Temporizador por tarjeta: verde < tiempo estimado, amarillo, rojo.
- Toque = `EN_PREPARACION`, segundo toque = `LISTO` ("bump"). Deshacer por 10 s.
- Vista "consolidado": cuántos de cada plato hay pendientes (ej. 5 Lomo saltado).
- Alerta sonora en ítems nuevos y en anulaciones (tarjeta tachada).
- Botón "86" para agotar un producto.
- Indicador de conexión visible; si se pierde, banner rojo y refetch al reconectar.

### 13.5 App Caja — `staff.dominio.pe/caja`

- Apertura de turno (monto inicial) obligatoria.
- Lista de cuentas `POR_PAGAR` (orden por tiempo) + búsqueda por mesa.
- Detalle de cuenta con ítems, descuentos, recargo, IGV.
- Cobro: selector de medio de pago, pagos mixtos (parte efectivo, parte Yape), cálculo de vuelto, montos sugeridos (S/ 50, 100, 200).
- División de cuenta: por ítems (arrastrar a "persona 1/2/3") o partes iguales.
- Emisión de boleta/factura (DNI/RUC), reimpresión.
- Cierre de turno con arqueo por medio de pago y diferencia.

### 13.6 Panel Admin — `admin.dominio.pe`

| Módulo | Funciones |
|--------|-----------|
| **Dashboard** | Ventas del día en vivo, ticket promedio, mesas ocupadas, tiempos promedio (validación, preparación, servicio), top productos, alertas de stock |
| **Mesas y zonas** | Editor de plano drag & drop, CRUD, generar/imprimir QR en lote, rotar QR |
| **Carta** | Categorías (orden drag & drop, horarios), productos (foto, precio, estación, receta, modificadores), combos, vista previa de cómo lo ve el cliente |
| **Inventario** | Insumos, stock actual, kardex, ajustes por conteo, mermas, producciones de sub-recetas |
| **Compras** | Proveedores, órdenes de compra, recepción |
| **Usuarios** | CRUD, roles, PIN, asignación de zonas |
| **Caja** | Historial de turnos y arqueos, pagos, comprobantes |
| **Reportes** | Ventas por día/hora/producto/categoría/mozo/medio de pago, food cost y margen, tiempos de cocina por estación, anulaciones por usuario, consumo teórico vs real |
| **Configuración** | Datos del negocio, impuestos, series, SLA, reglas de stock |
| **Auditoría** | Quién hizo qué y cuándo |

Exportación a Excel/CSV en reportes.

### 13.7 Ruteo por dominio (Nginx)

```
carta.dominio.pe   → app cliente (estático)
staff.dominio.pe   → app staff (mozo / kds / caja, misma PWA con rutas por rol)
admin.dominio.pe   → panel admin (estático)
api.dominio.pe     → API NestJS (REST + /socket.io)
```

(Alternativa con un solo dominio: `/`, `/staff`, `/admin`, `/api`.)

---

## 14. Infraestructura: Docker, Nginx, Redis, Postgres

### 14.1 Diagrama

```mermaid
flowchart TB
    U[Clientes / Staff] -->|HTTPS| N[Nginx<br/>TLS, estáticos, proxy, WS]
    N --> FE[(Builds React<br/>carta / staff / admin)]
    N --> API1[API NestJS #1]
    N --> API2[API NestJS #2]
    API1 & API2 --> PGB[PgBouncer]
    PGB --> PG[(PostgreSQL)]
    API1 & API2 <--> R[(Redis<br/>cache, pub/sub, colas)]
    W[Worker<br/>outbox, SLA, stock, impresión] --> PGB
    W <--> R
    PB[Print bridge local] <--> R
    BK[Backup job] --> PG
```

### 14.2 `docker-compose.yml`

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: restaurante
      POSTGRES_USER: ${PG_USER}
      POSTGRES_PASSWORD: ${PG_PASSWORD}
      TZ: UTC
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${PG_USER} -d restaurante"]
      interval: 10s
      retries: 5
    networks: [backend]

  pgbouncer:
    image: edoburu/pgbouncer:latest
    restart: unless-stopped
    environment:
      DATABASE_URL: postgres://${PG_USER}:${PG_PASSWORD}@postgres:5432/restaurante
      POOL_MODE: transaction
      MAX_CLIENT_CONN: 500
      DEFAULT_POOL_SIZE: 25
      AUTH_TYPE: scram-sha-256
    depends_on:
      postgres: { condition: service_healthy }
    networks: [backend]

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes", "--requirepass", "${REDIS_PASSWORD}",
              "--maxmemory-policy", "noeviction"]
    volumes:
      - redisdata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "-a", "${REDIS_PASSWORD}", "ping"]
      interval: 10s
    networks: [backend]

  migrate:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    command: ["npx", "prisma", "migrate", "deploy"]
    environment:
      DATABASE_URL: postgres://${PG_USER}:${PG_PASSWORD}@postgres:5432/restaurante
    depends_on:
      postgres: { condition: service_healthy }
    networks: [backend]

  api:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    restart: unless-stopped
    environment:
      NODE_ENV: production
      # Prisma vía PgBouncer:
      DATABASE_URL: postgres://${PG_USER}:${PG_PASSWORD}@pgbouncer:5432/restaurante?pgbouncer=true&connection_limit=10
      DIRECT_URL:   postgres://${PG_USER}:${PG_PASSWORD}@postgres:5432/restaurante
      REDIS_URL: redis://:${REDIS_PASSWORD}@redis:6379
      JWT_SECRET: ${JWT_SECRET}
      QR_SECRET: ${QR_SECRET}
      TZ: UTC
    depends_on:
      migrate: { condition: service_completed_successfully }
      redis:   { condition: service_healthy }
    deploy:
      replicas: 2
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 15s
    networks: [backend, frontend]

  worker:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    command: ["node", "dist/worker.js"]
    restart: unless-stopped
    environment:
      DATABASE_URL: postgres://${PG_USER}:${PG_PASSWORD}@pgbouncer:5432/restaurante?pgbouncer=true
      REDIS_URL: redis://:${REDIS_PASSWORD}@redis:6379
    depends_on:
      migrate: { condition: service_completed_successfully }
    networks: [backend]

  nginx:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./infra/nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./infra/nginx/conf.d:/etc/nginx/conf.d:ro
      - ./apps/web-carta/dist:/usr/share/nginx/carta:ro
      - ./apps/web-staff/dist:/usr/share/nginx/staff:ro
      - ./apps/web-admin/dist:/usr/share/nginx/admin:ro
      - uploads:/usr/share/nginx/uploads:ro
      - ./infra/certs:/etc/nginx/certs:ro
    depends_on: [api]
    networks: [frontend]

  backup:
    image: prodrigestivill/postgres-backup-local
    restart: unless-stopped
    environment:
      POSTGRES_HOST: postgres
      POSTGRES_DB: restaurante
      POSTGRES_USER: ${PG_USER}
      POSTGRES_PASSWORD: ${PG_PASSWORD}
      SCHEDULE: "@daily"
      BACKUP_KEEP_DAYS: 14
    volumes:
      - ./backups:/backups
    networks: [backend]

volumes:
  pgdata:
  redisdata:
  uploads:

networks:
  backend:
  frontend:
```

> **Nota Prisma + PgBouncer:** usar `?pgbouncer=true` en `DATABASE_URL` y `directUrl = env("DIRECT_URL")` en el `datasource` para que las migraciones vayan directo a Postgres. El worker del outbox que usa `LISTEN/NOTIFY` debe conectarse con `DIRECT_URL` (LISTEN no funciona en modo transaction de PgBouncer).

### 14.3 Nginx (`conf.d/app.conf`)

```nginx
upstream api_upstream {
    ip_hash;                       # sticky para WebSocket
    server api:3000 max_fails=3 fail_timeout=10s;
    keepalive 64;
}

map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

limit_req_zone $binary_remote_addr zone=public_api:10m rate=10r/s;

# ---------- API ----------
server {
    listen 443 ssl http2;
    server_name api.dominio.pe;
    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;

    client_max_body_size 5m;

    location /socket.io/ {
        proxy_pass http://api_upstream;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
    }

    location /api/v1/public/ {
        limit_req zone=public_api burst=20 nodelay;
        proxy_pass http://api_upstream;
        include /etc/nginx/conf.d/proxy_common.inc;
    }

    location /api/ {
        proxy_pass http://api_upstream;
        include /etc/nginx/conf.d/proxy_common.inc;
    }

    location /uploads/ {
        alias /usr/share/nginx/uploads/;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}

# ---------- Carta (cliente) ----------
server {
    listen 443 ssl http2;
    server_name carta.dominio.pe;
    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;
    root /usr/share/nginx/carta;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    location / {
        try_files $uri /index.html;
        add_header Cache-Control "no-cache";
    }
}

# staff.dominio.pe y admin.dominio.pe: mismo bloque que carta cambiando root.

server {
    listen 80;
    server_name _;
    return 301 https://$host$request_uri;
}
```

`proxy_common.inc`:
```nginx
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_read_timeout 30s;
```

### 14.4 Postgres: ajustes recomendados

- `timestamptz` en todas las fechas.
- Índices de la sección 8 + índice único parcial de cuenta activa.
- `statement_timeout = 15s` para la app, `idle_in_transaction_session_timeout = 30s` (evita TX colgadas que bloqueen).
- Backups diarios + prueba de restauración mensual. WAL archiving si se requiere recuperación a un punto en el tiempo.

### 14.5 Despliegue local vs nube

- **Local (servidor en el restaurante):** sigue funcionando si se cae internet (el QR requiere que los clientes estén en el WiFi del local o exponer vía túnel).
- **Nube (VPS):** acceso desde cualquier lugar, pero depende de internet del local. Recomendado: **nube + internet de respaldo (4G)** en el local, y el KDS con indicador de conexión.

---

## 15. Seguridad

| Tema | Medida |
|------|--------|
| QR falsificado | Token HMAC por mesa, rotable; no se expone el ID interno |
| Pedidos de broma desde fuera | Validación del mozo + rate limit por IP/sesión + sesión ligada a cuenta abierta |
| Autenticación staff | JWT corto (15 min) + refresh token httpOnly; PIN para cambio rápido de usuario |
| Autorización | Guards por rol en cada endpoint + verificación de zona para mozos |
| Precios manipulados | El servidor siempre recalcula precios desde BD |
| Inyección / XSS | Prisma parametrizado, validación Zod, React escapa por defecto, CSP en Nginx |
| Acciones sensibles | Anulación, descuento, reapertura → rol supervisor + motivo + auditoría |
| Secretos | `.env` fuera del repo, Docker secrets en producción |
| Datos de clientes (DNI/RUC en comprobantes) | Acceso restringido a caja/admin |

---

## 16. Estructura del monorepo

```
restaurante/
├── apps/
│   ├── api/                    # NestJS
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── worker.ts       # outbox, SLA, stock, impresión
│   │   │   ├── common/         # guards, interceptors (idempotencia), filtros de error
│   │   │   ├── realtime/       # gateway Socket.IO + redis adapter
│   │   │   ├── outbox/
│   │   │   └── modules/
│   │   │       ├── auth/
│   │   │       ├── mesas/
│   │   │       ├── cuentas/
│   │   │       ├── pedidos/    # dominio único para QR y mozo
│   │   │       ├── cocina/
│   │   │       ├── caja/
│   │   │       ├── carta/
│   │   │       ├── inventario/
│   │   │       ├── compras/
│   │   │       ├── usuarios/
│   │   │       ├── reportes/
│   │   │       └── configuracion/
│   │   └── Dockerfile
│   ├── web-carta/              # React cliente QR
│   ├── web-staff/              # React PWA: mozo, kds, caja
│   └── web-admin/              # React panel admin
├── packages/
│   ├── shared/                 # tipos, enums, esquemas Zod, tabla de transiciones
│   ├── ui/                     # componentes compartidos (shadcn)
│   └── realtime-client/        # hook useSocket + manejo de seq/refetch
├── infra/
│   ├── nginx/
│   └── certs/
├── docker-compose.yml
├── docker-compose.dev.yml
├── .env.example
└── package.json                # pnpm workspaces + turborepo
```

**Clave:** `packages/shared` contiene los **enums y la tabla de transiciones** de estados. Frontend y backend usan la misma definición, así un botón nunca ofrece una acción que el backend va a rechazar.

```ts
// packages/shared/src/transiciones.ts
export const TRANSICIONES_ITEM = {
  PENDIENTE:      { ENVIADO: ['MOZO','SUPERVISOR'], ANULADO: ['MOZO','SUPERVISOR'] },
  ENVIADO:        { EN_PREPARACION: ['COCINA'], ANULADO: ['MOZO','SUPERVISOR'] },
  EN_PREPARACION: { LISTO: ['COCINA'], ANULADO: ['SUPERVISOR'] },
  LISTO:          { ENTREGADO: ['MOZO'], ANULADO: ['SUPERVISOR'] },
  ENTREGADO:      {},
  ANULADO:        {},
} as const;
```

---

## 17. Observabilidad y operación

- **Logs estructurados** (pino) con `requestId`, `usuarioId`, `cuentaId`.
- **Métricas** (Prometheus + Grafana, opcional): latencia p95 por endpoint, eventos outbox pendientes, tamaño de colas BullMQ, conexiones socket activas, pool de BD.
- **Métricas de negocio** en el dashboard: tiempo medio de validación, de preparación por estación, de servicio (listo → entregado), de cobro (por pagar → pagada), rotación de mesas.
- **Health checks**: `/health` (API viva) y `/ready` (BD + Redis OK).
- **Alertas**: outbox con > 100 eventos sin publicar, cola de impresión atascada, error de kardex vs saldo.

---

## 18. Roadmap por fases

| Fase | Alcance |
|------|---------|
| **1 — Núcleo operativo** | Auth/roles, mesas y zonas, carta y categorías, flujo mozo → cocina → caja, KDS, tiempo real con outbox, docker-compose |
| **2 — QR cliente** | Carta web, sesión de mesa, validación del mozo, SLA, llamar mozo, pedir cuenta |
| **3 — Inventario** | Insumos, recetas, kardex, descuento automático, agotados en vivo, compras |
| **4 — Caja avanzada** | Turnos y arqueo, pagos mixtos, división de cuenta, comprobantes, impresión |
| **5 — Admin y reportes** | Dashboard, reportes de ventas/food cost/tiempos, auditoría, plano drag & drop |
| **6 — Extras** | Reservas, delivery/para llevar, facturación electrónica SUNAT, fidelización, multi-local |

---

### Checklist de "no hay inconsistencias"

- [ ] Toda mutación usa transacción + `version` (optimistic lock).
- [ ] Toda creación de pedido/pago lleva `Idempotency-Key`.
- [ ] Una sola cuenta activa por mesa (índice único parcial).
- [ ] El stock solo cambia vía `MovimientoInventario`.
- [ ] Ningún socket se emite fuera del outbox.
- [ ] Ningún llamado externo (impresora, SUNAT, pasarela) dentro de una transacción.
- [ ] Precios y nombres guardados como snapshot en `PedidoItem`.
- [ ] Transiciones de estado definidas en `packages/shared` y validadas en backend.
- [ ] Reconexión de sockets con `seq` + refetch.
- [ ] Anulaciones y descuentos con rol, motivo y auditoría.
