# Identidad de La Posada Cajamarquina

Fuente: logo proporcionado por el usuario el 24 de noviembre de 2026. El original se conserva en `design/marca/la-posada.png`.

Dos carpetas, para no publicar el kit en la web:

- **`design/marca/`** — kit de diseño (no se publica): originales, PNG, `kit-la-posada.zip` y la galería `index.html`, que se abre directamente en el navegador.
- **`apps/web/public/brand/`** — solo lo que la web carga: WebP de logos y banners, iconos (32–512 px) y `compartir.png`.

`node scripts/export-brand.mjs` regenera ambas carpetas.

| Variante | Archivo | Uso |
|---|---|---|
| Emblema completo transparente | `logo.png` | Impresión y acceso al panel |
| Emblema completo sobre blanco | `logo-blanco.png` | Documentos y fondos claros |
| Emblema inverso transparente | `logo-inverso.png` | Portada sobre granate |
| Emblema sobre oscuro | `logo-oscuro.png` | Composición con fondo incluido |
| Símbolo sin texto | `simbolo.png` | Panel e iconos |
| Símbolo con fondo | `simbolo-blanco.png`, `simbolo-oscuro.png` | Uso independiente |
| Solo texto transparente | `texto.png` | Fondos blancos y crema |
| Solo texto inverso | `texto-inverso.png`, `texto-dorado.png` | Fondos oscuros |
| Logo horizontal transparente | `horizontal.png` | Cabecera y hoja QR |
| Logo horizontal inverso | `horizontal-inverso.png` | Pie |
| Banner con lema | `banner-blanco.png`, `banner-oscuro.png`, `banner-transparente.png` | Redes y piezas amplias |
| Vista previa compartida | `compartir.png` | Open Graph y Twitter, 1200 × 630 px |
| Iconos | `icono-{32,64,180,192,512}.png` | Navegador y acceso desde dispositivos |

Las variantes base también están en WebP. Los PNG transparentes tienen canal alfa real; su previsualización en negro no representa un fondo incrustado. Las versiones inversas tienen letras claras para conservar el contraste.

## Proporciones

- Emblemas y símbolo: 1024 × 1024 px; no comprimir ni estirar.
- Texto y composiciones horizontales: 1500 × 500 px.
- Banners: 1800 × 600 px.
- Cabecera: 240 × 80 px en escritorio; 204 × 68 px en móvil.
- Pie: 288 × 96 px en escritorio; 260 px de ancho en móvil.
- Panel: símbolo de 48 × 48 px. Acceso: emblema de 156 × 156 px.
- Mantener los márgenes incluidos. Reservar el emblema con lema para tamaños amplios; los iconos usan únicamente el símbolo.

## Generación y exportación

Variantes generadas mediante la herramienta integrada `image_gen`, con la imagen original como referencia. El conjunto de instrucciones se conserva en `design/marca/prompts.json`. No se ha realizado una vectorización: los archivos de origen son PNG.

Para repetir las exportaciones de tamaño y formato desde los originales guardados:

```powershell
node scripts/export-brand.mjs
```

Los consumidores de la aplicación consultan `src/lib/brand.ts`; el nombre y los títulos conservan texto accesible. La galería es una página estática de consulta y no añade enlaces a la navegación pública del restaurante.
