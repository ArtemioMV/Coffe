import Image from "next/image";
import Link from "next/link";
import { brandAssets, brandName } from "@/lib/brand";
import { SiteNav } from "./site-nav";

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link href="/" className="brand" aria-label={`${brandName} · Inicio`}>
        <Image src={brandAssets.horizontal.src} width={240} height={80} alt={brandName} sizes="(max-width: 760px) 204px, 240px" priority />
      </Link>
      <SiteNav />
    </header>
  );
}
