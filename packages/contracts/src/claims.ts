/**
 * Plazo de respuesta del Libro de Reclamaciones: 15 días hábiles (docs/REQUISITOS.md), contados desde el día
 * siguiente al registro, en hora de Lima. Responder o cambiar de estado no reinicia el plazo.
 *
 * No son hábiles los sábados, los domingos ni los feriados que administración registra en Configuración
 * (`claimHolidays`, fechas oficiales publicadas en El Peruano / gob.pe). El sistema no trae feriados
 * inventados: si un año del plazo no tiene ninguno registrado, `calendarMissing` lo indica y la fecha
 * mostrada puede ser anterior a la legal (nunca posterior).
 */
export const CLAIM_BUSINESS_DAYS = 15;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** «2026-01-01, 2026-04-02 …» → lista de fechas válidas (se ignoran entradas mal escritas). */
export const holidayList = (text: string | undefined) => (text ?? "").split(/[\s,;]+/).filter(d => DAY.test(d));

const limaDate = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

function businessDay(day: Date, holidays: Set<string>) {
  return ![0, 6].includes(day.getUTCDay()) && !holidays.has(day.toISOString().slice(0, 10));
}
function addBusinessDays(isoDay: string, days: number, holidays: Set<string>) {
  const day = new Date(`${isoDay}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (businessDay(day, holidays)) left--;
  }
  return day.toISOString().slice(0, 10);
}
function businessDaysBetween(fromIso: string, toIso: string, holidays: Set<string>) {
  const day = new Date(`${fromIso}T00:00:00Z`), end = new Date(`${toIso}T00:00:00Z`);
  let count = 0;
  while (day < end) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (businessDay(day, holidays)) count++;
  }
  return count;
}

/**
 * dueDate: último día (Lima, AAAA-MM-DD) para responder; businessDaysLeft: hábiles que quedan (0 = vence hoy);
 * calendarMissing: algún año del plazo no tiene feriados registrados.
 */
export function claimDeadline(createdAt: Date, now = new Date(), holidays: string[] = []) {
  const set = new Set(holidays);
  const start = limaDate(createdAt);
  const dueDate = addBusinessDays(start, CLAIM_BUSINESS_DAYS, set);
  const years = new Set([start.slice(0, 4), dueDate.slice(0, 4)]);
  const calendarMissing = [...years].some(year => !holidays.some(h => h.startsWith(year)));
  const today = limaDate(now);
  const overdue = today > dueDate;
  return { dueDate, overdue, businessDaysLeft: overdue ? 0 : businessDaysBetween(today, dueDate, set), calendarMissing };
}
