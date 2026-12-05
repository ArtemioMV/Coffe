// Exportaciones de tamaño y formato de las imágenes aprobadas; no requiere API.
// Dos destinos:
//   apps/web/public/brand  → solo lo que la web carga (WebP, iconos, imagen para compartir)
//   design/marca           → kit de diseño: originales, PNG, galería (index.html), catálogo
import sharp from "sharp";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const web = resolve("apps/web/public/brand");
const destination = resolve("design/marca");
const source = process.argv[2];
await mkdir(resolve(destination, "originales"), { recursive: true });
await mkdir(web, { recursive: true });
// Variantes que la web no usa: su WebP queda solo en el kit.
const kitOnly = new Set(["texto-dorado"]);
const entries = [
  ["logo", "exec-62c21643-720d-45d4-b751-2ad531a456ca.png", 1024, 1024, true],
  ["logo-inverso", "exec-398be12d-2d5f-4ac4-b66d-3f0c57406738.png", 1024, 1024, true],
  ["simbolo", "exec-993dc90c-21cf-43c4-946e-29f306cc3ec9.png", 1024, 1024, true],
  ["texto", "exec-e11724f2-3153-4f8d-b193-9326a438c610.png", 1500, 500, true],
  ["texto-inverso", "exec-1ae4e3f2-4c57-4398-9bfa-d35a30dd6b1c.png", 1500, 500, true],
  ["texto-dorado", "exec-6222a6b4-0600-404d-aed8-462f06589a7f.png", 1500, 500, true],
  ["horizontal", "exec-c1fd724b-2a12-4cc0-a63c-a7491b132b1d.png", 1500, 500, true],
  ["horizontal-inverso", "exec-9a691559-ecd4-4b1f-8627-acb0df48bca3.png", 1500, 500, true],
  ["banner-blanco", "exec-8ed8cb3f-c339-4bca-9dc8-e515d58e8fcb.png", 1800, 600, false],
  ["banner-oscuro", "exec-57fd630a-a77a-4191-a849-fd227903d37d.png", 1800, 600, false],
  ["banner-transparente", "exec-92456203-f2d3-450a-9d37-141b18f61ccf.png", 1800, 600, true],
  ["logo-oscuro", "exec-ffc67baf-15a8-4978-b5d8-41ef554ea91b.png", 1024, 1024, false],
];
for (const [name, file, width, height, transparent] of entries) {
  const original = resolve(destination, "originales", `${name}.png`);
  if (source) await copyFile(resolve(source, file), original);
  const pipeline = sharp(original).resize(width, height, { fit: "contain", background: transparent ? "#00000000" : name.includes("oscuro") ? "#321018" : "#ffffff" });
  await pipeline.clone().png().toFile(resolve(destination, `${name}.png`));
  await pipeline.clone().webp({ quality: 90, alphaQuality: 100 }).toFile(resolve(kitOnly.has(name) ? destination : web, `${name}.webp`));
  if (transparent) {
    const dark = name.includes("inverso") || name.includes("dorado");
    await pipeline.clone().flatten({ background: dark ? "#5a0e18" : "#ffffff" }).png().toFile(resolve(destination, `${name}-${dark ? "oscuro" : "blanco"}.png`));
    if (name === "simbolo") await pipeline.clone().flatten({ background: "#5a0e18" }).png().toFile(resolve(destination, "simbolo-oscuro.png"));
  }
}
await sharp(resolve(destination, "banner-blanco.png")).resize(1100, 390, { fit: "contain", background: "#ffffff" }).extend({ top: 120, bottom: 120, left: 50, right: 50, background: "#ffffff" }).png().toFile(resolve(web, "compartir.png"));
for (const size of [32, 64, 180, 192, 512]) {
  await sharp(resolve(destination, "simbolo.png")).resize(size, size).png().toFile(resolve(web, `icono-${size}.png`));
}
const labels = {
  logo: "Emblema completo · transparente", "logo-inverso": "Emblema inverso · transparente", simbolo: "Símbolo · sin texto",
  texto: "Solo texto · granate", "texto-inverso": "Solo texto · marfil", "texto-dorado": "Solo texto · dorado",
  horizontal: "Logo horizontal · transparente", "horizontal-inverso": "Logo horizontal inverso · transparente",
  "banner-blanco": "Banner · fondo blanco", "banner-oscuro": "Banner · fondo oscuro", "banner-transparente": "Banner · transparente",
  "logo-oscuro": "Emblema · fondo oscuro",
};
await writeFile(resolve(destination, "galeria.css"), `:root{font-family:system-ui,sans-serif;color:#321018;background:#faf6ef;font-size:15px}*{box-sizing:border-box}body{margin:0;padding:clamp(16px,4vw,48px)}main{max-width:1200px;margin:auto}h1,h2{font-family:Georgia,serif;font-weight:400}h1{font-size:2rem}h2{font-size:1.05rem}p{max-width:70ch;line-height:1.6}a{color:#7e1623;text-underline-offset:3px;display:inline-flex;align-items:center;min-height:44px;margin-right:16px}a:focus-visible{outline:3px solid #a86408;outline-offset:3px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:20px}article{min-width:0;border:1px solid #e6ddd2;border-radius:8px;overflow:hidden;background:#fff}.preview{display:grid;place-items:center;min-height:230px;padding:20px;background:#fff}.preview.dark{background:#5a0e18}.preview img{display:block;max-width:100%;width:100%;height:200px;object-fit:contain}.caption{padding:0 20px 12px}.caption p{font-size:.85rem;color:#736b63}header{margin-bottom:28px}@media print{a{display:none}.grid{grid-template-columns:1fr 1fr}article{break-inside:avoid}}\n`);
await writeFile(resolve(destination, "index.html"), `<!doctype html><html lang="es-PE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Identidad · La Posada Cajamarquina</title><link rel="stylesheet" href="galeria.css"></head><body><main><header><h1>La Posada Cajamarquina</h1><p>Variantes de marca para web, impresos y redes. Los PNG y WebP señalados como transparentes conservan el canal alfa. Usa las letras granate sobre blanco o crema, y las variantes marfil o dorado sobre fondos oscuros.</p><a href="kit-la-posada.zip" download>Descargar kit completo</a><a href="logo-blanco.png" download>Emblema sobre blanco</a><a href="simbolo-oscuro.png" download>Símbolo sobre oscuro</a></header><div class="grid">${entries.map(([name,,width,height,transparent]) => `<article><div class="preview${name.includes("inverso") || name.includes("oscuro") || name.includes("dorado") ? " dark" : ""}"><img src="${name}.png" width="${width}" height="${height}" alt="${labels[name]}"></div><div class="caption"><h2>${labels[name]}</h2><p>${width} × ${height} px${transparent ? " · Canal alfa" : " · Fondo sólido"}</p><a href="${name}.png" download>PNG</a><a href="${kitOnly.has(name) ? "" : "../../apps/web/public/brand/"}${name}.webp" download>WebP</a><a href="originales/${name}.png" download>Original</a></div></article>`).join("")}</div><p>El emblema completo se reserva para tamaños amplios. Cabecera: logo horizontal de 204–240 px. Pie: logo inverso de 260–288 px. Panel: símbolo de 48 px. Iconos disponibles en 32, 64, 180, 192 y 512 px. No estirar, recortar ni alterar las proporciones.</p></main></body></html>\n`);
console.log(`Exportadas ${entries.length} variantes base, copias PNG/WebP e iconos.`);
