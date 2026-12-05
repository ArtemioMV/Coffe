# Depuración operativa y acceso personal

> **For agentic workers:** Implement this plan task-by-task using `test-driven-development`, and confirm each task with `verification-before-completion`.

**Goal:** Corregir inconsistencias verificables y habilitar perfil personal y pantalla completa para todos los roles.

**Architecture:** Conservar los servicios transaccionales, SSE y el panel existente. Repartir archivos por dominio entre agentes de Codex y conservar los cambios previos; el trabajo externo de Gemini no es visible desde esta sesión.

**Tech Stack:** Next.js 16, React 19, Prisma 6, PostgreSQL, Vitest y Playwright.

**Spec:** Pedido del usuario del 05/12/2026 y `docs/REQUISITOS.md`.

## Restricciones generales

- Español (Perú), importes en céntimos, interfaz sobria y controles de tamaño único.
- No leer `.env`, reiniciar datos ni sobrescribir cambios ajenos.
- No activar emisión fiscal sin proveedor configurado y validado.
- No atribuir cobertura completa a una revisión parcial.

## Casos prioritarios de revisión

- Un mozo puede consultar y actualizar su nombre sin cambiar su rol.
- La salida nativa de pantalla completa actualiza el botón; los errores son visibles.
- Editar un plato conserva su estado de publicación y disponibilidad.
- Un aviso pendiente antiguo sigue accesible aunque existan más de 100 recientes.
- Reembolsar para corregir un pago bloquea nuevas emisiones mientras quede saldo.

## Tareas de esta entrega

- [ ] Perfil: crear `modules/identidad/profile.ts` y `profile-view.tsx`; exponer PATCH `auth/me`, nombre validado, usuario determinado por sesión, auditoría y outbox transaccionales. Probar integración y acceso del mozo desde el panel.
- [ ] Pantalla completa: crear `components/fullscreen-button.tsx`, integrar en `administracion/panel.tsx`; usar API nativa, eventos de salida y mensaje ante error. Probar entrada/salida y ancho de 390 px con Playwright.
- [ ] Catálogo: corregir `catalogo/catalog-admin.tsx`, probar en `tests/e2e/catalogo-edicion.spec.ts` que editar no reactiva ni desagota el plato.
- [ ] Avisos: corregir `notificaciones/service.ts`, probar destinatario y pendiente antiguo en `tests/integration/notificaciones-pendientes.test.ts`.
- [ ] Documentos: corregir `caja/documents.ts`, probar saldo tras reembolso en `tests/integration/documentos-saldo.test.ts`.
- [ ] Verificar `npm run typecheck`, `npm test`, `npm run test:integration` y E2E afectados. Registrar resultados y pendientes.

## Trabajo posterior identificado por lectura (requiere reproducción)

- SSE no se inicia si falla la primera consulta de avisos: recuperar suscripción después del fallo inicial.
- Revisar destinatarios supervisor, cocina y caja en cancelaciones sin ampliar acceso a avisos administrativos confidenciales.
- Facturación: prevenir emisiones fiscales duplicadas con claves distintas, refrescar resultados del proveedor, buscar histórico completo e imprimir desde snapshot.
- Completar administración de opciones, horarios, fotos y visibilidad QR ya disponibles parcialmente en servicios.
- Revisar todos los cierres, anulaciones y concurrencia de pedidos, mesas e inventario con pruebas específicas.
- Elegir proveedor fiscal y validar su contrato antes de implementar emisión electrónica real; no presentar tickets como boletas o facturas.
