import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { brandName } from "@/lib/brand";
import { origin } from "@/lib/env";
import "./globals.css";
import { Pwa } from "@/components/pwa";
import { WhatsAppFloat } from "@/components/whatsapp-float";

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  metadataBase: new URL(origin()),
  title: { default: brandName, template: `%s · ${brandName}` },
  description: "Restaurante campestre en Cajamarca, Perú. Cocina tradicional y pedidos desde tu mesa.",
  icons: {
    icon: [
      { url: "/brand/icono-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/icono-64.png", sizes: "64x64", type: "image/png" },
      { url: "/brand/icono-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: { url: "/brand/icono-180.png", sizes: "180x180", type: "image/png" },
  },
  openGraph: {
    title: brandName,
    locale: "es_PE",
    type: "website",
    images: [{ url: "/brand/compartir.png", width: 1200, height: 630, alt: brandName }],
  },
  twitter: { card: "summary_large_image", title: brandName, images: ["/brand/compartir.png"] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" data-scroll-behavior="smooth">
      <body>
        <Pwa />
        <a href="#contenido" className="skip-link">Ir al contenido</a>
        <SiteHeader />
        <main id="contenido">{children}</main>
        <SiteFooter />
        <WhatsAppFloat />
      </body>
    </html>
  );
}
