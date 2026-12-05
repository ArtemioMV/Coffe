# Revisión de errores y estructura

**Objetivo:** corregir errores reproducibles y retirar duplicados comprobados conservando el trabajo de Claude y los datos.

**Arquitectura:** mantener el monolito modular Next.js y el worker. Separar las utilidades de transacción de los pedidos cuando causen dependencias circulares. Mantener rutas y contratos públicos.

**Tecnología:** TypeScript, Next.js, Prisma, PostgreSQL, Vitest y Playwright. Referencias: `docs/REQUISITOS.md`, `docs/ARQUITECTURA.md`, `AGENTS.md`.

## Restricciones y revisión

- No leer secretos, borrar datos, reescribir migraciones ni revertir cambios de otros agentes.
- Antes de borrar código: demostrar que no lo usan las rutas, componentes, scripts ni pruebas.
- Revisar saldos, permisos, reintentos de cobro, formularios y referencias tras movimientos de archivos.
- Mantener ticket interno; integraciones fiscales e impresora física pospuestas por el usuario.

## Tareas

- [x] Diagnóstico: tipos, unitarias, integración, navegador y dependencias/referencias.
- [x] Añadir pruebas de los fallos encontrados y corregir sus causas.
- [x] Extraer utilidades compartidas del dominio, retirar código sin uso y corregir documentación contradictoria.
- [x] Verificar tipos, pruebas y flujos móviles; reconstruir Docker y comprobar salud.
- [x] Registrar cambios y límites comprobados en coordinación.

Resultado: 346 unitarias, 56 de integración y 12 E2E aprobados; tipos con `noUnusedLocals` correctos. Cero ciclos de ejecución en servidor y cero enlaces locales rotos. Docker compiló y migraciones no tienen cambios pendientes. Panel/ready 200, rutas privadas 401 sin sesión, ancho móvil 390 px, puerto 3000 libre. Sin nuevas migraciones ni borrado de datos. Los archivos de aplicación permanecen referenciados: no se borran archivos útiles solo para reducir su cantidad.
