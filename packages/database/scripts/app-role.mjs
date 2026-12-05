// Rol de ejecución de PostgreSQL para la web y el worker (mínimo privilegio).
// Se ejecuta con la cuenta de migraciones (dueña del esquema) justo después de `prisma migrate deploy`:
//   - crea o actualiza el rol POSTGRES_APP_USER con la contraseña POSTGRES_APP_PASSWORD;
//   - le da solo lectura/escritura de filas (SELECT, INSERT, UPDATE, DELETE) y uso de secuencias;
//   - nada de DDL: no puede crear, alterar ni borrar tablas, ni tocar el historial de migraciones;
//   - la auditoría (AuditLog) queda de solo inserción: no puede editarse ni borrarse desde la app.
// Idempotente: se puede ejecutar cuantas veces se quiera.
import { PrismaClient } from "@prisma/client";

const role = process.env.POSTGRES_APP_USER || "restaurant_app";
const password = process.env.POSTGRES_APP_PASSWORD || "";
if (!/^[a-z_][a-z0-9_]{2,62}$/.test(role)) throw new Error("POSTGRES_APP_USER inválido (minúsculas, números y _).");
if (password.length < 16) throw new Error("POSTGRES_APP_PASSWORD falta o es muy corta. Ejecuta npm run env:setup.");

const db = new PrismaClient();
// Arma la sentencia en el servidor con format(%I/%L): el nombre y la contraseña nunca se concatenan a mano.
const run = async (template, ...args) => {
  const [{ sql }] = await db.$queryRawUnsafe(`SELECT format($1, ${args.map((_, i) => `$${i + 2}::text`).join(", ")}) AS sql`, template, ...args);
  await db.$executeRawUnsafe(sql);
};
try {
  const [{ exists, owner, database }] = await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${role}) AS exists, current_user AS owner, current_database() AS database`;
  if (role === owner) throw new Error("POSTGRES_APP_USER no puede ser la misma cuenta de migraciones.");
  const attributes = "LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT";
  await run(`${exists ? "ALTER" : "CREATE"} ROLE %I WITH ${attributes}`, role, password);
  await run("GRANT CONNECT ON DATABASE %I TO %I", database, role);
  await run("GRANT USAGE ON SCHEMA public TO %I", role);
  await run("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I", role);
  await run("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO %I", role);
  await run('REVOKE ALL ON TABLE public."_prisma_migrations" FROM %I', role);
  await run('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public."AuditLog" FROM %I', role);
  // Tablas y secuencias que creen las migraciones futuras quedan con los mismos permisos.
  await run("ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I", owner, role);
  await run("ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I", owner, role);
  console.log(`Rol de ejecución «${role}» listo (solo datos, sin cambios de esquema).`);
} finally {
  await db.$disconnect();
}
