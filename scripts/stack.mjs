// Atajos de Docker Compose para el restaurante (funciona igual en PowerShell, cmd y bash).
//   node scripts/stack.mjs up      → construye y levanta la pila completa detrás de Nginx
//   node scripts/stack.mjs infra   → solo PostgreSQL y Redis en 127.0.0.1 para `npm run dev`
//   node scripts/stack.mjs down    → detiene y quita contenedores (conserva volúmenes; nunca usa -v)
//   node scripts/stack.mjs ps | logs
//   node scripts/stack.mjs nginx-test → valida la configuración de Nginx sin tocar la pila en marcha
//   node scripts/stack.mjs admin      → crea la primera cuenta de administración de forma interactiva
// Con --tls se agrega compose.tls.yml (HTTPS; requiere RESTAURANT_DOMAIN y certificado, ver docs/OPERACION_COMPLETA.md).
import { spawnSync } from "node:child_process";

const tls = process.argv.includes("--tls");
const base = ["compose", "-f", "compose.yml", ...(tls ? ["-f", "compose.tls.yml"] : [])];
const dev = ["compose", "-f", "compose.yml", "-f", "compose.dev.yml"];
const commands = {
  // --remove-orphans retira contenedores de servicios que ya no existen (p. ej. las dos Redis antiguas).
  up: [...base, "up", "-d", "--build", "--wait", "--remove-orphans"],
  infra: [...dev, "up", "-d", "--wait", "--remove-orphans", "postgres", "redis"],
  down: [...base, "down"],
  ps: [...base, "ps"],
  logs: [...base, "logs", "--tail", "100", "-f", "web", "worker", "nginx"],
  "nginx-test": [...base, "run", "--rm", "--no-deps", "nginx", "nginx", "-t"],
  admin: [...base, "run", "--rm", "--no-deps", "migrate", "node", "packages/database/scripts/bootstrap-admin.mjs"]
};

const name = process.argv[2];
const args = commands[name];
if (!args) {
  console.error(`Uso: node scripts/stack.mjs <${Object.keys(commands).join("|")}>`);
  process.exit(2);
}
// Compose 5 construye con Bake, que en Windows pide permiso interactivo para leer la carpeta del proyecto
// (la ruta llega como c:\ en vez de C:\). El contexto es este mismo repositorio, así que se desactiva esa pregunta.
const env = { ...process.env, BUILDX_BAKE_ENTITLEMENTS_FS: "0" };
const result = spawnSync("docker", args, { stdio: "inherit", env, shell: process.platform === "win32" });
if (name === "up" && result.status === 0) {
  // «migrate» es de un solo uso: ya aplicó las migraciones y terminó. Se quita para no dejar un contenedor
  // detenido a la vista; el próximo «up» lo vuelve a crear.
  spawnSync("docker", [...base, "rm", "-f", "migrate"], { stdio: "ignore", env, shell: process.platform === "win32" });
  console.log(`\nListo: ${process.env.STACK_ORIGIN || "http://localhost:" + (process.env.HTTP_PORT || "8080")}`);
}
process.exit(result.status ?? 1);
