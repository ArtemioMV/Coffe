import { db, Prisma } from "@restaurant/database";
import { setTimeout as pause } from "node:timers/promises";

export async function serial<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await db.$transaction(fn, { isolationLevel: "Serializable", timeout: 10000 }); }
    catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034" && attempt < 2)) throw e;
      await pause(20 * 2 ** attempt + Math.floor(Math.random() * 20));
    }
  }
}
