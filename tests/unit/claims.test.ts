import { describe, expect, it } from "vitest";
import { claimDeadline, holidayList, settingsInput } from "@restaurant/contracts";

// Plazo: 15 días hábiles (lunes a viernes) contados desde el día siguiente al registro, en hora de Lima.
describe("vencimiento de hojas del Libro de Reclamaciones", () => {
  it("cuenta 15 días hábiles saltando fines de semana", () => {
    // Lunes 7 de diciembre de 2026, 10:00 en Lima → 15 hábiles después: lunes 28 de diciembre.
    expect(claimDeadline(new Date("2026-12-07T15:00:00Z"), new Date("2026-12-07T15:00:00Z"))).toEqual({ dueDate: "2026-12-28", overdue: false, businessDaysLeft: 15, calendarMissing: true });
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

  it("no cuenta los feriados registrados: el vencimiento se corre y no se marca vencida antes de tiempo", () => {
    // Fechas de ejemplo para la prueba (las oficiales las registra administración en Configuración).
    const holidays = holidayList("2026-12-08, 2026-12-25");
    const created = new Date("2026-12-07T15:00:00Z");
    expect(claimDeadline(created, created, holidays)).toEqual({ dueDate: "2026-12-30", overdue: false, businessDaysLeft: 15, calendarMissing: false });
    // El 29 ya figuraba «vencida» sin feriados; con ellos aún le queda un día hábil.
    expect(claimDeadline(created, new Date("2026-12-29T15:00:00Z"), holidays)).toMatchObject({ overdue: false, businessDaysLeft: 1 });
  });

  it("avisa cuando un año del plazo no tiene feriados registrados", () => {
    // Plazo que cruza a 2027 con feriados solo de 2026 → la fecha es estimada.
    expect(claimDeadline(new Date("2026-12-12T02:00:00Z"), new Date("2026-12-12T02:00:00Z"), ["2026-12-25"]).calendarMissing).toBe(true);
    expect(claimDeadline(new Date("2026-12-12T02:00:00Z"), new Date("2026-12-12T02:00:00Z"), ["2026-12-25", "2027-01-01"])).toMatchObject({ dueDate: "2027-01-05", calendarMissing: false });
  });

  it("la configuración acepta fechas AAAA-MM-DD separadas por coma, espacio o salto de línea y rechaza otras", () => {
    expect(settingsInput.parse({ claimHolidays: "2026-01-01, 2026-04-02\n2026-04-03," }).claimHolidays).toBe("2026-01-01, 2026-04-02\n2026-04-03,");
    expect(holidayList("2026-01-01, 2026-04-02\n2026-04-03,")).toEqual(["2026-01-01", "2026-04-02", "2026-04-03"]);
    expect(settingsInput.safeParse({ claimHolidays: "1 de enero" }).success).toBe(false);
    expect(settingsInput.safeParse({ claimHolidays: "2026-01-012026-04-02" }).success).toBe(false);
    expect(settingsInput.parse({}).claimHolidays).toBe("");
  });
});
