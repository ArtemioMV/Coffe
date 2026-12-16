import type { NextConfig } from "next";
import path from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });

const testRun = process.env.RESTAURANT_E2E_RUN;
const config: NextConfig = {
  distDir: process.env.RESTAURANT_E2E === "true" && testRun && /^restaurant_test_\d+_[a-f0-9]{8}$/.test(testRun)
    ? `.next-e2e/${testRun}`
    : ".next",
  transpilePackages: ["@restaurant/database", "@restaurant/contracts", "@restaurant/ui"],
  output: "standalone",
  outputFileTracingRoot: path.join(process.cwd(), "../.."),
  poweredByHeader: false,
  devIndicators: false,
  // Los metadatos usan configuración local rápida. Entrega la canónica en el head inicial, también para rastreadores.
  htmlLimitedBots: /.*/,
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }
    ] }];
  }
};
export default config;
