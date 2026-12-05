import { type Prisma } from "@restaurant/database";
import { digest } from "@/modules/identidad/service";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { assert } from "@/lib/http";

export async function operation<T>(kind: string, input: unknown, key: string | null, actor: Actor, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  assert(key && /^[a-zA-Z0-9_-]{20,100}$/.test(key), 400, "Falta clave de idempotencia");
  const id = digest(key), requestHash = digest(JSON.stringify(input));
  return serial(async tx => {
    const previous = await tx.businessOperation.findUnique({ where: { id } });
    if (previous) {
      assert(previous.kind === kind && previous.actorId === actor.id && previous.requestHash === requestHash, 409, "La clave corresponde a otra operación");
      return previous.result as T;
    }
    const result = await work(tx);
    await tx.businessOperation.create({ data: { id, kind, actorId: actor.id, requestHash, result: JSON.parse(JSON.stringify(result)) } });
    return result;
  });
}
