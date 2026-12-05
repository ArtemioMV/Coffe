import { defineConfig } from "vitest/config";
// vmThreads: con los pools «threads»/«forks» Vitest 5 falla en Windows + Node 24 antes de ejecutar
// cualquier prueba («Cannot read properties of undefined (reading 'config')»). Funciona igual en Linux.
export default defineConfig({ test: { include: ["tests/unit/**/*.test.ts"], environment: "node", pool: "vmThreads" } });
