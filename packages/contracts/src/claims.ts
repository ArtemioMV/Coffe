/**
 * Plazo de respuesta del Libro de Reclamaciones: 15 días hábiles (docs/REQUISITOS.md), contados desde el día
 * siguiente al registro, en hora de Lima. Responder o cambiar de estado no reinicia el plazo.
 *
 * Solo se excluyen sábados y domingos. Los feriados NO se descuentan: el vencimiento calculado puede caer antes
 * que el legal, nunca después (criterio conservador). Si se quiere el cómputo exacto con feriados, hay que
 * mantener un calendario oficial; no se inventa aquí.
 */
export const CLAIM_BUSINESS_DAYS = 15;

const limaDate = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const isWeekend = (day: Date) => [0, 6].includes(day.getUTCDay());

function addBusinessDays(isoDay: string, days: number) {
  const day = new Date(`${isoDay}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (!isWeekend(day)) left--;
  }
  return day.toISOString().slice(0, 10);
}
function businessDaysBetween(fromIso: string, toIso: string) {
  const day = new Date(`${fromIso}T00:00:00Z`), end = new Date(`${toIso}T00:00:00Z`);
  let count = 0;
  while (day < end) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (!isWeekend(day)) count++;
  }
  return count;
}

/** dueDate: último día (Lima, AAAA-MM-DD) para responder; businessDaysLeft: hábiles que quedan desde hoy (0 = vence hoy). */
export function claimDeadline(createdAt: Date, now = new Date()) {
  const dueDate = addBusinessDays(limaDate(createdAt), CLAIM_BUSINESS_DAYS);
  const today = limaDate(now);
  const overdue = today > dueDate;
  return { dueDate, overdue, businessDaysLeft: overdue ? 0 : businessDaysBetween(today, dueDate) };
}
