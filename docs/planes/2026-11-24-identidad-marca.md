# Variantes de identidad de La Posada

**Objetivo:** preparar los archivos de marca solicitados y utilizarlos por defecto en la web.

**Criterios:** conservar el diseño de referencia y su texto; exportar emblema, símbolo, texto y composición horizontal; ofrecer fondo blanco, oscuro y transparencia real. Mantener proporciones, márgenes y accesibilidad. No modificar datos ni flujos del negocio.

- [x] Revisar imagen original, consumidores y reglas visuales existentes.
- [x] Comprobar que la prueba de archivos detecta la ausencia del catálogo de variantes.
- [x] Generar y revisar cada variante; guardar los originales y exportaciones optimizadas en `public/brand`.
- [x] Adaptar cabecera, pie, portada, panel, iconos y vista previa compartida a su tamaño de uso.
- [x] Verificar imágenes, tipos, pruebas unitarias e integración y la vista móvil de 390 px.

Resultado: tipos sin errores, 292 pruebas unitarias y 31 de integración. E2E de marca y redes: 2/2 en una base efímera aislada. La corrida completa inicial pasó 7/8 y agotó el límite de ingresos en `social.spec.ts`; esa prueba pasó al repetirla con servidor nuevo. El kit ZIP contiene 57 archivos. Vista de 390 px sin desbordes.

Se ejecuta directamente en esta sesión conforme a la petición del usuario «hazlo bien… vamos».
