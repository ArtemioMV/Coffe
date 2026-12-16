import { defineConfig } from "@playwright/test";
import "dotenv/config";
import { resolve } from "node:path";

// Los navegadores se usan desde la caché estándar de Playwright (%LOCALAPPDATA%\ms-playwright),
// compartida con otros proyectos; si faltan: npx playwright install chromium.

const baseURL = process.env.APP_ORIGIN || "http://localhost:3000";
const origin = new URL(baseURL);
if (!["localhost", "127.0.0.1"].includes(origin.hostname)) throw new Error("E2E solo permitido sobre origen local de desarrollo");
export default defineConfig({ testDir: "./tests/e2e", workers: 1, timeout: 60000, retries: 0, reporter: "list",
  use: { baseURL, viewport: { width: 1440, height: 1000 }, trace: "retain-on-failure" },
  webServer: { command: `node ../../node_modules/next/dist/bin/next dev --hostname ${origin.hostname} --port ${origin.port || "3000"}`, cwd: resolve("apps/web"), url: `${baseURL}/api/v1/health`, reuseExistingServer: false, timeout: 120000 }
});
