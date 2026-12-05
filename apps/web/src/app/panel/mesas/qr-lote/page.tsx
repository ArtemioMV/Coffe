import { db } from "@restaurant/database";
import { requireUser } from "@/modules/identidad/service";
import { QrBatch } from "@/modules/mesas/qr-batch";
export const dynamic = "force-dynamic";
export default async function Page() {
  await requireUser(["ADMIN", "WAITER"]);
  const tables = await db.diningTable.findMany({ where: { active: true }, select: { id: true, name: true, zone: true }, orderBy: [{ zone: "asc" }, { name: "asc" }] });
  return <QrBatch tables={tables} />;
}
