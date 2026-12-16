import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, realpathSync, rmSync } from "node:fs";

const args = process.argv.slice(2);
const portArg = args.find(arg => arg.startsWith("--port="));
const port = Number(portArg?.slice("--port=".length) ?? 3100);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Usa --port=N con un puerto local entre 1024 y 65535");
const playwrightArgs = args.filter(arg => arg !== portArg);

const connection = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(connection.hostname)) throw new Error("Las pruebas solo pueden crear una base en PostgreSQL local");
const databaseName = `restaurant_test_${Date.now()}_${randomBytes(4).toString("hex")}`;
if (!/^restaurant_test_\d+_[a-f0-9]{8}$/.test(databaseName)) throw new Error("Nombre de base de prueba inválido");
const adminUrl = new URL(connection); adminUrl.pathname = "/postgres";
const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() });
connection.pathname = `/${databaseName}`;
const cacheRoot = resolve("apps/web/.next-e2e");
const cacheDir = join(cacheRoot, databaseName);
const env = {
  ...process.env,
  DATABASE_URL: connection.toString(),
  APP_ORIGIN: `http://127.0.0.1:${port}`,
  REDIS_URL: "",
  RESTAURANT_E2E: "true",
  RESTAURANT_E2E_RUN: databaseName,
  SEED_DEMO: "true",
  SMTP_HOST: "",
  MAIL_FROM: ""
};
const run = (file, args) => new Promise((resolveRun, reject) => {
  const child = spawn(process.execPath, [resolve(file), ...args], { env, stdio: "inherit", windowsHide: true });
  child.on("error", reject); child.on("exit", code => code === 0 ? resolveRun() : reject(new Error(`Proceso de prueba terminó con código ${code}`)));
});
try {
  await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
  await run("node_modules/prisma/build/index.js", ["migrate", "deploy", "--schema", "packages/database/prisma/schema.prisma"]);
  await run("node_modules/tsx/dist/cli.mjs", ["packages/database/src/seed.ts"]);
  await run("node_modules/@playwright/test/cli.js", ["test", ...playwrightArgs]);
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  // Solo se elimina la base efímera de nombre generado y validado en este proceso.
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  } finally {
    await admin.$disconnect();
    if (existsSync(cacheDir)) {
      const expected = join(realpathSync(resolve("apps/web")), ".next-e2e", databaseName);
      if (realpathSync(cacheDir) !== expected) throw new Error("Ruta de caché E2E inesperada");
      rmSync(cacheDir, { recursive: true, force: true });
    }
  }
}
