import { brandAssets, brandName } from "@/lib/brand";

export type Slide = {
  id: string;
  tone: "granate" | "verde" | "dorado";
  eyebrow: string;
  title: string;
  text: string;
  action: { href: string; label: string };
  secondary?: { href: string; label: string };
  /**
   * Foto propia del local o de los platos. Guárdala en `apps/web/public/carrusel/`
   * y escribe aquí, por ejemplo, `{ src: "/carrusel/terraza.jpg", alt: "Terraza al atardecer" }`.
   * No usar fotos de otros negocios ni imágenes generadas presentadas como reales (docs/DISENO.md).
   */
  image?: { src: string; alt: string };
  /**
   * Sin foto: una nota de papel escrita en lugar de un icono decorativo.
   * «comanda» imita el papelito que llega a cocina; «nota» es un mensaje escrito a mano.
   */
  note?: { kind: "comanda" | "nota"; title: string; lines: string[]; sign?: string };
};

export const slides: Slide[] = [
  {
    id: "bienvenida",
    tone: "granate",
    eyebrow: "Cajamarca, Perú",
    title: brandName,
    text: "Cocina típica cajamarquina para compartir en una mesa de campo, preparada al momento.",
    action: { href: "/carta", label: "Ver la carta" },
    image: { src: brandAssets.logoInverse.src, alt: `Emblema de ${brandName}` },
  },
  {
    id: "pedido-en-mesa",
    tone: "verde",
    eyebrow: "Desde tu teléfono",
    title: "Pide desde tu mesa",
    text: "Escanea el QR de tu mesa, elige tus platos y tu mozo confirma el pedido antes de enviarlo a cocina.",
    action: { href: "/#como-pedir", label: "Cómo funciona" },
    note: { kind: "comanda", title: "Mesa 4 · Terraza", lines: ["1 × Caldo verde", "2 × Humitas de la casa", "Sin ají, por favor"], sign: "Enviado a tu mozo" },
  },
  {
    id: "opinion",
    tone: "dorado",
    eyebrow: "Te escuchamos",
    title: "Cuéntanos cómo te fue",
    text: "Déjanos una sugerencia o valora tu visita. El Libro de Reclamaciones también está disponible en línea.",
    action: { href: "/sugerencias", label: "Dejar una sugerencia" },
    secondary: { href: "/libro-de-reclamaciones", label: "Libro de Reclamaciones" },
    note: { kind: "nota", title: "¿Qué tal estuvo todo?", lines: ["Lo que nos cuentes", "nos ayuda a mejorar."], sign: "La Posada" },
  },
];
