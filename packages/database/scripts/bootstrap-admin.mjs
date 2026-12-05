import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { z } from "zod";

const inputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().max(254).pipe(z.email()).transform(value => value.toLowerCase()),
  password: z.string().min(12).refine(value => Buffer.byteLength(value) <= 72)
});

export async function firstAdmin(db, input) {
  const { name, email, password } = inputSchema.parse(input);
  const passwordHash = await hash(password, 12);
  try {
    return await db.$transaction(async tx => {
      if (await tx.user.findFirst({ where: { role: "ADMIN" }, select: { id: true } })) {
        throw new Error("Ya existe una cuenta de administración. Usa el panel para crear otra.");
      }
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new Error("El correo ya pertenece a una cuenta. Usa un correo de administración distinto.");
      }
      const admin = await tx.user.create({ data: { name, email, passwordHash, role: "ADMIN" }, select: { id: true, email: true } });
      await tx.auditLog.create({ data: { actorId: admin.id, action: "staff.bootstrap", resource: admin.id } });
      return admin;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error?.code === "P2034" || error?.code === "P2002") throw new Error("Otra operación cambió las cuentas. Vuelve a comprobar el alta.");
    throw error;
  }
}

async function main() {
  if (!process.stdin.isTTY) throw new Error("Abre una terminal interactiva para crear al primer administrador.");
  let hidden = false;
  const output = new Writable({ write(chunk, _encoding, done) {
    if (hidden) done();
    else process.stdout.write(chunk, done);
  } });
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  const db = new PrismaClient();
  try {
    const name = await prompt.question("Nombre del administrador: ");
    const email = await prompt.question("Correo del administrador: ");
    async function passwordPrompt(label) {
      process.stdout.write(label);
      hidden = true;
      try { return await prompt.question(""); }
      finally { hidden = false; process.stdout.write("\n"); }
    }
    const password = await passwordPrompt("Contraseña (mínimo 12 caracteres): ");
    if (password !== await passwordPrompt("Repite la contraseña: ")) throw new Error("Las contraseñas no coinciden.");
    await firstAdmin(db, { name, email, password });
    console.log("Cuenta de administración creada. Ya puedes iniciar sesión en /panel.");
  } finally {
    prompt.close();
    await db.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    if (error instanceof z.ZodError) console.error("Revisa el nombre, el correo y la contraseña (mínimo 12 caracteres y máximo 72 bytes).");
    else if (error?.name?.startsWith("PrismaClient")) console.error("No se pudo crear la cuenta. Comprueba que PostgreSQL y las migraciones estén listos.");
    else console.error(error.message);
    process.exitCode = 1;
  }
}
