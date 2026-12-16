import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { serial } from "@/lib/transaction";
import { activeZones, tableZone } from "@/modules/mesas/zones";
import { saveTableLayout } from "@/modules/mesas/layout-service";
import { expectStatus, user } from "./helpers";

afterAll(() => db.$disconnect());

const unique = () => randomUUID().slice(0, 8);

// Las zonas se administran en Gestión → Zonas. La mesa elige una registrada y el plano ya no la cambia.
it("una zona desactivada no recibe mesas y no se ofrece al crear una mesa", async () => {
  const name = `Cerrada ${unique()}`;
  await db.diningZone.create({ data: { name, active: false } });
  await expectStatus(serial(tx => tableZone(tx, name)), 422);
  expect((await activeZones()).map(z => z.name)).not.toContain(name);
});

it("una zona nueva por la API queda registrada una sola vez (aparece en Gestión)", async () => {
  const name = `Patio ${unique()}`;
  const first = await serial(tx => tableZone(tx, name));
  const second = await serial(tx => tableZone(tx, name));
  expect(second.id).toBe(first.id);
  expect((await activeZones()).map(z => z.name)).toContain(name);
});

it("guardar el plano cambia posición y tipo, pero no la zona de la mesa", async () => {
  const admin = await user("ADMIN");
  const zone = await db.diningZone.create({ data: { name: `Salón ${unique()}` } });
  const other = await db.diningZone.create({ data: { name: `Otra ${unique()}` } });
  const table = await db.diningTable.create({ data: { name: `P-${unique()}`, zone: zone.name, zoneId: zone.id, qrToken: randomBytes(24).toString("base64url") } });

  // Un cliente viejo que aún mande zoneId no mueve la mesa de zona.
  await saveTableLayout([{ id: table.id, version: table.version, x: 120, y: 80, type: "PARA_LLEVAR", zoneId: other.id }], admin);
  const after = await db.diningTable.findUniqueOrThrow({ where: { id: table.id } });
  expect({ x: after.x, y: after.y, type: after.type, zone: after.zone, zoneId: after.zoneId }).toEqual({ x: 120, y: 80, type: "PARA_LLEVAR", zone: zone.name, zoneId: zone.id });
});
