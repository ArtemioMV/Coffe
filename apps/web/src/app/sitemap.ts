import type { MetadataRoute } from "next";
import { origin } from "../lib/env";
import { indexableSite, publicPages } from "../lib/seo";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return indexableSite() ? Object.keys(publicPages).map(path => ({ url: new URL(path, origin()).href })) : [];
}
