# Facturación electrónica directa a SUNAT (SEE – Del Contribuyente)

El sistema emite **Boletas de Venta (`03`)** y **Facturas (`01`)** al contado **directamente a los servidores SOAP de SUNAT**, sin pagar servicios ni intermediarios de terceros (PSE/OSE).

> **Pendiente de confirmar por el negocio (no verificado en fuentes oficiales):** el envío directo (*SEE – Del Contribuyente*) solo vale si SUNAT **no** designó al RUC como obligado a usar un OSE. Confírmalo en SOL o con tu contador antes de pasar a producción; si el RUC está obligado, este envío directo no sirve y habría que integrar un OSE. Confirma también el plazo de envío vigente para facturas y boletas.

---

## 1. Requisitos gratuitos en SUNAT

Antes de pasar a producción necesitas únicamente tres cosas (todas gestionadas desde tu Portal SUNAT Operaciones en Línea):

1. **Certificado Digital Tributario (CDT)**:
   - SUNAT lo entrega **gratis** si tus ingresos anuales no superan 300 UIT (o puedes usar un certificado digital comercial propio en formato `.pfx` / `.p12`).
   - Guárdalo como `infra/sunat/certificado.pfx`. Git ignora esa carpeta salvo su `LEEME.md`.
2. **Usuario SOL secundario**:
   - Crea un usuario secundario en SUNAT Operaciones en Línea con permiso de emisión de comprobantes electrónicos.
   - En `.env` se ingresa **solo el nombre del usuario secundario** (sin anteponer el RUC; el sistema compone `{RUC}{SUNAT_SOL_USER}` automáticamente).
3. **Datos fiscales del emisor en el panel**:
   - Ingresa a **Panel → Gestión del restaurante → Configuración y personal**.
   - Configura **Razón social**, **RUC (11 dígitos)**, **Dirección fiscal** y **Tasa IGV** (`0.18`).
   - Crea tus series oficiales:
     - Boletas: serie de 4 caracteres que empiece con `B` (ej. `B001`).
     - Facturas: serie de 4 caracteres que empiece con `F` (ej. `F001`).

---

## 2. Variables de entorno (`.env`)

Las variables se definen en `.env.example` y se sincronizan con `npm run env:setup`:

```env
# beta = e-beta.sunat.gob.pe (pruebas) | prod = e-factura.sunat.gob.pe (producción)
SUNAT_ENV=beta

# Usuario SOL secundario (sin el RUC adelante) y su contraseña SOL
SUNAT_SOL_USER=MODDATOS
SUNAT_SOL_PASS=moddatos

# Ruta al certificado digital .pfx/.p12 y su contraseña
SUNAT_CERT_PATH=./infra/sunat/certificado.pfx
SUNAT_CERT_PASS=tu-clave-del-certificado

# Ubigeo INEI (6 dígitos) y código de establecimiento anexo SUNAT
SUNAT_UBIGEO=060101
SUNAT_LOCAL_CODE=0000
SUNAT_DEPARTMENT=CAJAMARCA
SUNAT_PROVINCE=CAJAMARCA
SUNAT_DISTRICT=CAJAMARCA
```

> **Seguridad:** `.env` y el archivo `.pfx` **nunca** deben subirse al repositorio.
>
> **Docker:** `compose.yml` ya monta `infra/sunat/` en el `worker` como `/run/sunat`, en solo lectura. Si `SUNAT_CERT_PATH` no está vacía, el worker lee `/run/sunat/certificado.pfx`.
>
> La web solo recibe `SUNAT_ENV` y `SUNAT_SOL_USER`, para saber si la emisión está activa. La clave SOL y la del certificado llegan únicamente al worker.
>
> Si el certificado falta o su clave es incorrecta, el documento pasa a `FAILED` con el aviso «revisa el certificado digital». Ya no se queda en `PENDING`.

---

## 3. Probar en SUNAT Beta

Beta (`https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService`) valida la estructura del XML y la firma y devuelve un CDR de prueba, sin efectos tributarios. **No comprueba** que el RUC, la serie o el cliente existan: un CDR aceptado en beta no garantiza aceptación en producción.

**Prueba automática** (no toca la base ni el `.env`): `npx tsx scripts/sunat-beta.mts`.
- Genera un certificado autofirmado desechable y usa el RUC de prueba `20000000001` con `MODDATOS`.
- Envía cuatro casos:
  - boleta sin cliente;
  - boleta con DNI, cargo por servicio y propina;
  - factura con descuento;
  - nota de crédito de esa factura.
- Resultado al 2026-12-05: los cuatro aceptados (CDR `0`).

**Desde el sistema:**
1. `.env`:
   - `SUNAT_ENV=beta`;
   - `SUNAT_SOL_USER=MODDATOS` y `SUNAT_SOL_PASS=moddatos`;
   - `SUNAT_CERT_PATH` apuntando a un `.pfx` (puede ser de prueba).
2. **Panel → Gestión → Configuración y personal**:
   - RUC, razón social y dirección;
   - series `B001`, `F001` y, para notas de crédito, `BC01`/`FC01`.
3. Cobrar una cuenta en **Caja** y emitir el documento. El worker lo firma, lo envía y guarda el CDR.

Los documentos emitidos en beta quedan marcados «Prueba (beta)». Una serie usada en beta **no se puede usar en producción**: crea series nuevas al pasar a `prod`, para que la numeración real empiece limpia.

---

## 4. Estados del documento y conciliación

| Estado | En pantalla | Qué significa |
|---|---|---|
| `PENDING` | Por enviar | En cola; el worker lo enviará (o reintentará con espera creciente). |
| `UNKNOWN` | Por confirmar con SUNAT | Se envió y no llegó respuesta (corte de red o tiempo agotado). **No es un rechazo.** |
| `ISSUED` | Aceptado por SUNAT | CDR `0` o con observaciones (`4000+`). |
| `REJECTED` | Rechazado | SUNAT lo rechazó (`2000–3999`, o `1032`). Ese número queda usado: emitir un documento nuevo. |
| `REVIEW` | Revisar | SUNAT dice «ya registrado» (`1033`) sin que conste un envío nuestro: revisar en SOL. |
| `FAILED` | Falló | Error de configuración (clave SOL, certificado, perfil). Corregir y pulsar «Reintentar». |

**Corte de conexión, la regla principal:** si SUNAT no responde, el documento nunca se marca como rechazado.
1. Queda `UNKNOWN` y el worker lo vuelve a intentar cada 30 s, con espera creciente (1, 2, 4… hasta 60 min).
2. Antes de reenviar consulta el CDR (`getStatusCdr`). Esa consulta solo existe en producción y para series `F` (facturas y sus notas).
3. Si no hay consulta posible, reenvía **el mismo XML firmado**: misma serie, número y hash.
4. Si SUNAT contesta `1033` («ya registrado») a un documento que ya habíamos enviado, se da por aceptado y se intenta recuperar el CDR.

Más garantías:
- **Sin duplicados:** el worker toma cada documento con un bloqueo de 120 s. Dos procesos no pueden enviarlo a la vez.
- **Cuenta y documento:** cada cuenta tiene como máximo un documento activo. Para emitir otro, primero hay que anular el anterior con una nota de crédito.
- **Errores transitorios** (`0100`, `0109`, `0130`, `0131`, `0133`, `0200`) y 401 intermitentes: se reintentan solos.
- **Ambientes separados:** el documento guarda el ambiente con que se creó. Si el worker corre en otro ambiente, no lo envía y lo marca `FAILED`.

## 5. Impuestos y montos

- Precios con IGV incluido. El IGV se calcula sobre la venta neta: consumo menos descuento (descuento global, código `02`, reduce la base).
- **Cargo por servicio:** cargo no afecto (catálogo 53, código `46`), suma al total pero no a la base del IGV.
- **Propina:** no va en el comprobante; el total del documento es venta + cargo por servicio.

## 6. Nota de crédito (anular un comprobante aceptado)

Caja → Documentos → **Anular** (solo ADMIN, solo documentos aceptados):
- **Serie:** de tipo «Nota de crédito», con la misma letra que el original (`B…` para boletas, `F…` para facturas).
- **Motivo** (catálogo 09):
  - `01` anulación de la operación;
  - `02` anulación por error en el RUC;
  - `06` devolución total.
- **Detalle:** obligatorio.

Se emite una sola nota por documento. La nota espera a que el original esté aceptado y queda auditada. Solo se anula en el mismo ambiente en que se emitió: un comprobante de beta no se anula en producción (no tiene efecto tributario), y la validación ocurre antes de gastar el correlativo de la serie.

## 7. Arquitectura

| Archivo | Responsabilidad |
|---|---|
| `apps/worker/src/sunat/ubl.ts` | XML UBL 2.1: factura, boleta y nota de crédito; montos con `documentAmounts`; cadena del QR. |
| `apps/worker/src/sunat/sign.ts` | Firma XMLDSig (`RSA-SHA256`) con el `.pfx`. |
| `apps/worker/src/sunat/soap.ts` | ZIP, `sendBill`, `getStatusCdr`, lectura del CDR; distingue respuesta de SUNAT (`SunatFault`) de falla de red (`SunatTransportError`). |
| `apps/worker/src/sunat/process.ts` | Motor de envío: bloqueo, reintentos, conciliación y estados. |
| `apps/worker/src/index.ts` | Revisa la cola cada 30 s (`sunatTick`). |
| `apps/web/src/modules/caja/documents.ts` | Emisión, nota de crédito, reintento, impresión (`/panel/documento/:id`) y descarga de XML/CDR. |

Pruebas: `tests/unit/sunat.test.ts`, que cubre montos, XML y fallas, y `tests/integration/sunat-reconcile.test.ts`, que simula corte de red, `1033`, rechazos, 401, concurrencia y nota de crédito.

## 8. No implementado (y por qué)

- **Resumen diario y comunicación de baja:** las boletas se envían una por una con `sendBill`, lo que beta acepta, y la anulación se hace con nota de crédito. Agregarlos solo si SUNAT o el contador lo exigen.
- **Nota de débito (`08`):** el restaurante no cobra recargos posteriores a la venta.
- **Validación XSD local:** beta valida la estructura y las pruebas cubren el XML generado.
- **Contingencia (comprobantes físicos):** si SUNAT cae, los documentos esperan en `PENDING`/`UNKNOWN` y salen solos al volver. La contingencia en papel es un procedimiento del negocio, no del sistema.
