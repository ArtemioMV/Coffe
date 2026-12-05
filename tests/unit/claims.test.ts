import { describe, expect, it } from "vitest";
import { claimDeadline } from "@restaurant/contracts";

// Plazo: 15 días hábiles (lunes a viernes) contados desde el día siguiente al registro, en hora de Lima.
describe("vencimiento de hojas del Libro de Reclamaciones", () => {
  it("cuenta 15 días hábiles saltando fines de semana", () => {
    // Lunes 7 de diciembre de 2026, 10:00 en Lima → 15 hábiles después: lunes 28 de diciembre.
    expect(claimDeadline(new Date("2026-12-07T15:00:00Z"), new Date("2026-12-07T15:00:00Z"))).toEqual({ dueDate: "2026-12-28", overdue: false, businessDaysLeft: 15 });
  });

  it("usa la fecha de Lima, no la UTC (registro a las 21:00 de Lima del viernes)", () => {
    // 02:00 UTC del sábado = 21:00 del viernes 11 en Lima → cuenta desde el lunes 14.
    expect(claimDeadline(new Date("2026-12-12T02:00:00Z"), new Date("2026-12-12T02:00:00Z")).dueDate).toBe("2027-01-01");
  });

  it("marca la hoja vencida al día siguiente del vencimiento, y vence hoy con 0 días restantes", () => {
    const created = new Date("2026-12-07T15:00:00Z");
    expect(claimDeadline(created, new Date("2026-12-28T20:00:00Z"))).toMatchObject({ overdue: false, businessDaysLeft: 0 });
    expect(claimDeadline(created, new Date("2026-12-29T15:00:00Z"))).toMatchObject({ overdue: true, businessDaysLeft: 0 });
  });
});
