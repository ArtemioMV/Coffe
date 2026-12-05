# Facturación electrónica directa a SUNAT (SEE – Del Contribuyente)

El sistema emite **Boletas de Venta (`03`)** y **Facturas (`01`)** al contado **directamente a los servidores SOAP de SUNAT**, sin pagar servicios ni intermediarios de terceros (PSE/OSE).

> **Nota legal:** El envío directo mediante *SEE – Del Contribuyente* es válido y gratuito para la mayoría de restaurantes en Perú (MYPE, Régimen General, RMT). Solo las empresas designadas expresamente por SUNAT como obligadas a OSE (p. ej. principales contribuyentes) deben contratar un OSE.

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

## 3. Cómo probar hoy mismo en SUNAT Beta

SUNAT dispone del entorno gratuito **Beta** (`https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService`), que valida el XML UBL 2.1, la firma digital y devuelve un **CDR real de prueba** sin efectos tributarios:

1. Coloca `SUNAT_ENV=beta`, `SUNAT_SOL_USER=MODDATOS`, `SUNAT_SOL_PASS=moddatos`.
2. Apunta `SUNAT_CERT_PATH` a tu `.pfx` (o a un `.pfx` de prueba autofirmado).
3. Configura un RUC de 11 dígitos, razón social y dirección en **Panel → Gestión → Configuración y personal**, y crea las series `B001` y `F001`.
4. Cobra una cuenta en **Panel → Caja**, pulsa **Emitir documento**, elige **Boleta** o **Factura** y confirma.
5. El worker (`npm run worker`) procesa la cola `fiscal.issue`, firma el XML, lo envía a SUNAT Beta, guarda el CDR y actualiza el estado a **Emitido**.
6. En **Documentos y reembolsos** verás la respuesta de SUNAT y los enlaces directos para descargar el **XML** firmado y el **CDR** oficial.

Para pasar a producción, cambia únicamente `SUNAT_ENV=prod`, coloca tu **Usuario SOL secundario real** y tu **Certificado Digital Tributario `.pfx` real**.

---

## 4. Arquitectura implementada

| Archivo | Responsabilidad |
|---|---|
| `apps/worker/src/sunat/letras.ts` | Convierte importes en céntimos enteros a leyenda oficial SUNAT (catálogo 52, código `1000`). |
| `apps/worker/src/sunat/ubl.ts` | Genera el XML **UBL 2.1** (`CustomizationID 2.0`) para Boleta (`03`) y Factura (`01`), IGV 18% incluido, forma de pago `Contado`, descuentos globales y cadena oficial de código **QR**. |
| `apps/worker/src/sunat/sign.ts` | Lee el `.pfx` (`node-forge`), firma con **XMLDSig** (`RSA-SHA256`, `enveloped-signature`, `exc-c14n`) dentro de `ext:ExtensionContent` y extrae el `DigestValue` (`hash`). |
| `apps/worker/src/sunat/soap.ts` | Empaqueta `{RUC}-{TIPO}-{SERIE}-{NUMERO}.zip`, arma el sobre SOAP `sendBill` con WS-Security y extrae el CDR (`ResponseCode`, `Description`, `Note`). |
| `apps/worker/src/external.ts` | Orquesta el envío directo a SUNAT (y conserva compatibilidad con webhook externo si `SUNAT_*` está vacío). |
| `apps/web/src/modules/caja/documents.ts` | Valida saldo neto pagado, incrementa serie, registra `IssuedDocument` y expone descarga segura de **XML** y **CDR** (`GET /api/v1/operations/documents/:id/xml|cdr`). |

---

## 5. Alcance actual y siguientes pasos opcionales

- **Incluido:** Boleta de Venta (`03`) con DNI / Carnet de Extranjería / RUC / sin documento (`CLIENTES VARIOS`), Factura (`01`) al contado con RUC de 11 dígitos, firma digital `.pfx`, envío directo `sendBill`, almacenamiento y descarga de XML + CDR + código QR, y reintento manual ante caídas temporales de SUNAT.
- **Siguiente fase opcional:** Si necesitas anular comprobantes ya aceptados por SUNAT tras un reembolso, se pueden añadir **Nota de Crédito (`07`)** y **Comunicación de Baja / Resumen Diario** sobre la misma base `apps/worker/src/sunat/`.
