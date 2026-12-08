import type { MetadataRoute } from "next";
import { origin } from "../lib/env";
import { indexableSite } from "../lib/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/", "/api/v1/product-photos/"], disallow: "/api/" },
    sitemap: indexableSite() ? new URL("/sitemap.xml", origin()).href : undefined
  };
}
