import type { Metadata } from "next";
import { connection } from "next/server";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { brandName } from "@/lib/brand";
import { origin } from "@/lib/env";
import { noIndex } from "@/lib/seo";
import "./globals.css";
import { Pwa } from "@/components/pwa";
import { WhatsAppFloat } from "@/components/whatsapp-float";
import { Toaster } from "@/components/toast";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const google = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  return {
    manifest: "/manifest.webmanifest",
    metadataBase: new URL(origin()),
    title: { default: brandName, template: `%s · ${brandName}` },
    robots: noIndex,
    verification: google ? { google } : undefined,
    icons: {
      icon: [
        { url: "/brand/icono-32.png", sizes: "32x32", type: "image/png" },
        { url: "/brand/icono-64.png", sizes: "64x64", type: "image/png" },
        { url: "/brand/icono-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: { url: "/brand/icono-180.png", sizes: "180x180", type: "image/png" },
    }
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-PE" data-scroll-behavior="smooth">
      <body>
        <Pwa />
        <a href="#contenido" className="skip-link">Ir al contenido</a>
        <SiteHeader />
        <main id="contenido">{children}</main>
        <SiteFooter />
        <WhatsAppFloat />
        <Toaster />
      </body>
    </html>
  );
}
