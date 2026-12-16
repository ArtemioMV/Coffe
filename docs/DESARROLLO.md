# Desarrollo de la aplicación Next.js

Esta guía cubre la configuración, el flujo del restaurante y las pruebas. El arranque rápido está en [INSTALL.md](../INSTALL.md).

## Inicio

Node.js 24, npm y Docker Desktop con motor Linux operativo. Desde la raíz:

```powershell
npm ci
npm run env:setup
npm run infra:up        # PostgreSQL + Redis en 127.0.0.1 (compose.yml + compose.dev.yml)
npm run db:generate
npm run db:deploy
```

Para probar todo como en producción, detrás de Nginx: `npm run stack:up` → http://localhost:8080. Los dos modos están en [INSTALL.md](../INSTALL.md).

`env:setup` agrega claves ausentes y genera secretos aleatorios sin imprimirlos ni reemplazar valores existentes. Revisar `.env`: `APP_ORIGIN` debe coincidir exactamente con el origen del navegador. No publicar `.env`.

Los marcadores `generar-con-npm-run-env-setup` y `CAMBIAR` de la plantilla se sustituyen por valores locales; los secretos reales existentes se conservan.

Si Docker no tiene motor disponible, alternativa exclusiva de desarrollo: `node scripts/postgres-local.mjs` inicia PostgreSQL 17 en loopback, conserva datos en `.cache/postgres` y usa el mismo puerto/credenciales del entorno. No ejecutarlo simultáneamente con el contenedor PostgreSQL. Redis y el worker requieren el Compose operativo para verificar colas/correo; la base, pedidos y bandeja funcionan con caché no disponible.

Para cargar datos de demostración de forma explícita:

```powershell
$env:SEED_DEMO = 'true'
npm run db:seed
Remove-Item Env:SEED_DEMO
npm run dev
```

Web: http://localhost:3000. En otra terminal: `npm run worker` para correo/recordatorios. Usuarios demo: `admin@restaurante.test`, `mozo@restaurante.test`, `cocina@restaurante.test` y `caja@restaurante.test`; contraseña aleatoria en `SEED_PASSWORD` de tu `.env`. La semilla no modifica contraseñas de cuentas existentes y se niega a correr en producción. Carta/precios demo no representan oferta comercial confirmada.

## Probar el flujo del local

1. Iniciar sesión como mozo, ir a Mesas y QR y abrir una atención.
2. En **Ver QR**, abre o imprime la hoja. El QR abre `/carta?mesa=<codigo>`. Si usas otro dispositivo, configura un origen alcanzable en `APP_ORIGIN` para desarrollo o `STACK_ORIGIN` detrás de Nginx.
3. El cliente puede escanear primero o armar el pedido en la carta y pulsar **Escanear QR de la mesa**. Si usa el mismo navegador y origen, los platos se conservan al identificar la mesa. La cámara en vivo pide permiso y requiere HTTPS en el celular cuando este entra por la red del local. También puede cargar una foto del QR o abrirlo con la app Cámara. El pedido se registra al pulsar **Enviar al mozo** y entrega un enlace de seguimiento.
4. Mozo confirma; cocina recibe comanda. Si rechaza, exige motivo y no descuenta insumos.
5. Cocina inicia preparación y marca listo. Mozo confirma recogida y después entrega.
6. Si la mesa pide más antes de pagar, se suma al mismo pedido como comanda 2, 3…; el mozo puede tomarlo desde «Tomar pedido» y va directo a cocina. Caja registra el pago verificado del pedido completo. Imprimir precuenta (todo el pedido), comanda (solo esa tanda) o ticket.
7. Caja o administración libera la mesa desde «Mesas y QR» cuando termina la visita y no quedan entregas ni saldo pendientes. El cliente puede valorar el pedido entregado.

Administración publica carta, crea/desactiva mesas, renueva QR, define insumos/recetas y controla usuarios. Una mesa desactivada o sin atención abierta no admite pedidos por QR. La carta cambia desde el panel sin editar código.

### Cobrar y arquear

1. En **Caja**, abre el turno con el efectivo que realmente tienes como fondo inicial.
2. Abre la cuenta de la mesa. Para efectivo, **Exacto** vuelve a consultar el saldo y completa el importe recibido para el pago elegido. Si otro cajero cambió el saldo antes de confirmar, revisa el importe nuevo y confirma de nuevo.
3. Pulsa **Cerrar turno y arquear**. El efectivo esperado incluye el fondo inicial, los cobros y las devoluciones en efectivo de ese turno. Para tarjeta, Yape, Plin y transferencias, compara lo esperado con el neto de sus respectivos movimientos.
4. Registra los importes y pulsa **Confirmar cierre**. Si hubo movimientos en el mismo turno durante el conteo, revisa la nueva previsión. Si otra pestaña cerró ese turno y abrió uno nuevo, inicia un conteo nuevo para el turno vigente.
5. En **Caja → Mis arqueos**, abre un cierre con **Ver detalle** para ver cuánto se esperaba, cuánto se contó y el faltante o sobrante por medio. El historial muestra los turnos de la cuenta con la que ingresaste.

## Variables

| Grupo | Variables principales | Criterio |
|---|---|---|
| Web | `APP_ORIGIN`, `NEXT_PUBLIC_APP_NAME`, `AUTH_SECRET`, `SESSION_HOURS` | Solo nombre es público; HTTPS configura cookie Secure |
| PostgreSQL | `POSTGRES_*`, `DATABASE_URL` | Conexión local de Node a 35432. Docker usa sus propias credenciales del mismo entorno |
| Redis | `REDIS_URL`, `REDIS_PORT` | Un solo Redis (`noeviction`, AOF) para caché y cola, publicado en 36379. Toda clave de caché debe llevar vencimiento |
| Pruebas/semilla | `SEED_DEMO`, `SEED_PASSWORD` | Datos locales; nunca cuentas demo en producción |
| Proveedor | `BUSINESS_NAME`, `BUSINESS_RUC`, `BUSINESS_ADDRESS`, `CLAIMS_EMAIL` | Sin identidad completa el libro no acepta hojas y explica la alternativa presencial |
| Reseñas públicas | `GOOGLE_PLACES_PLACE_ID`, `GOOGLE_PLACES_API_KEY` | Variables opcionales de servidor para Google Places API (New) |
| Indexación | `SEO_INDEX_ENABLED`, `GOOGLE_SITE_VERIFICATION` | Habilitar en el dominio HTTPS. Si se elige verificación por etiqueta HTML, su valor sale de Search Console. [Guía de SEO](SEO.md) |
| Correo | `SMTP_*`, `MAIL_FROM` | Sin configuración las tareas quedan pendientes/fallidas, no se simula correo enviado |
| Consulta DNI/RUC | `DOCUMENT_LOOKUP_TOKEN` (y opcionales `DOCUMENT_LOOKUP_PROVIDER=decolecta`, `DOCUMENT_LOOKUP_URL`) | Token de decolecta.com → perfil. Llena nombre o razón social al emitir boleta o factura; vacío = se escriben a mano. Solo el servidor lo usa |
| Emisión | `INVOICE_ENDPOINT`, `INVOICE_API_TOKEN` | Vacías = desactivadas; ticket interno por el navegador |
| Impresoras | ninguna en `.env` | Se registran en Gestión → Impresoras; el agente del local usa su propio `.env.agente` (`PRINT_AGENT_SERVER`, `PRINT_AGENT_TOKEN`). Ver [OPERACION_COMPLETA.md](OPERACION_COMPLETA.md#impresoras-del-local) |
| Proxy | `TRUST_PROXY` | Solo `true` detrás de Nginx que sobrescribe X-Real-IP; mantener falso en acceso directo |

La ficha oficial de la Posada en Víctor Larco Herrera ya viene configurada. Para habilitar las reseñas de portada, activa Places API (New) y la facturación del proyecto de Google Cloud. Restringe la clave de servidor a esa API y define una cuota acorde al uso esperado. Configura `GOOGLE_PLACES_API_KEY` en el entorno de la aplicación y reconstruye la portada en producción. `GOOGLE_PLACES_PLACE_ID` permite reemplazar la ficha si cambia.

Las reseñas se consultan al pulsar «Cargar reseñas de Google Maps». La respuesta no se guarda en la base, en Redis ni en la caché HTTP. Sin configurar Places API, la sección enlaza a la ficha oficial en Google Maps y al formulario de sugerencias.

La migración `202611190003_site_social` instala las redes oficiales de la Posada. Desde **Administración → Redes sociales** se pueden editar los tres perfiles, la publicación de Instagram y el video de TikTok. La portada carga automáticamente la publicación pública de Instagram, la cronología pública de Facebook y el perfil de TikTok al acercarse a la sección. Si se configura un enlace completo de video de TikTok (`/@usuario/video/…`), este ocupa el lugar del perfil. Dejar un campo vacío oculta ese enlace o publicación.

## Comandos

```powershell
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
npm run build
npm start
npm run db:studio
```

`npm run test:integration` levanta un PostgreSQL embebido efímero y aplica las migraciones versionadas. Cubre concurrencia, idempotencia, inventario, cobros, puntos y cierre de mesa.

Antes de ejecutar las pruebas de navegador, deja PostgreSQL local disponible (`npm run infra:up`) y ejecuta `npx playwright install chromium`. `test:e2e` crea una base efímera `restaurant_test_*`, aplica las migraciones, carga la semilla de demostración y levanta la web en el puerto 3100 con su propia caché de compilación. Las pruebas usan los límites en memoria, con la conexión a Redis deshabilitada. Al terminar se eliminan la base y la caché de esa ejecución. Para usar otro puerto y guardar sus trazas aparte, ejecuta `npm run test:e2e -- --port=3126 --output=.cache/e2e-3126`.

Para repetir recorridos concretos:

```powershell
npm run test:e2e -- qa-panel.spec.ts qa-atencion.spec.ts panel-feedback.spec.ts
npm run test:e2e -- avisos-vivo.spec.ts caja.spec.ts seo.spec.ts
```

Prisma 6.19.3 fijado con migraciones SQL en Git. Nuevos cambios: `npm run db:migrate -- --name descripcion`, revisar SQL y validar staging. Producción: `db:deploy` una vez por release, nunca reset/db push/borrado de volumen. La migración incluye restricciones de integridad adicionales y una única atención abierta por mesa.

## Estado de implementación y límites

Actualización del 25 de noviembre: el estado vigente está en [IMPLEMENTACION_ARQUITECTURA.md](IMPLEMENTACION_ARQUITECTURA.md). Ya están implementados los flujos por plato, supervisor/asignaciones, turnos/cierre, reembolsos y canje, catálogo avanzado, compras/producción, plano, PWA, reportes, diagnóstico/reintento del outbox y respaldos con restauración de prueba. Las referencias históricas a esos módulos como pendientes quedan sustituidas por dicho registro.

Para usar las ampliaciones: `/panel?vista=operations` (administración) y pestaña Reportes. El usuario decidió mantener ticket interno por ahora; se imprime con el navegador o con impresoras de red registradas en Gestión → Impresoras. Proveedor fiscal y dominio/certificados quedan expresamente pospuestos.

El servicio `backup` guarda dumps diarios en `backups/docker` y comprueba una restauración mensual aislada. `scripts/print-agent.mjs` es el agente de impresión del local (sin dependencias); prueba local con una impresora simulada en `tests/e2e/impresoras.spec.ts`. El adaptador fiscal recibe snapshot e `Idempotency-Key` y exige respuesta `ISSUED` con `providerReference` o `REJECTED`; no equivale a una integración ya certificada con un OSE concreto. La configuración opcional TLS vive en `compose.tls.yml`, requiere `RESTAURANT_DOMAIN`, certificado `infra/certs/fullchain.pem`, clave `infra/certs/privkey.pem` y `STACK_ORIGIN` HTTPS coincidente.

QA local del 5 de diciembre de 2026: tipos correctos, 368 pruebas unitarias, 98 de integración y 28 de navegador aprobadas. Los recorridos cubrieron los seis roles, pedido por QR, cocina y entrega en vivo, caja y arqueo concurrente, catálogo, inventario, gestión, reclamos, sugerencias y vistas de móvil, tableta y escritorio. El correo real, SUNAT y Search Console se verifican con el entorno de publicación. [Despliegue y operación](OPERACION_COMPLETA.md) · [Configuración de SUNAT](FACTURACION_SUNAT.md) · [Configuración de Search Console](SEO.md)
