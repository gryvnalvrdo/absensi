import type { OfficeHoliday } from '@/lib/attendance/policyConfig';

/** Calendar dates, independent of delivery schedules and of attendance records. */
export function hrWorkingDates(month: string, holidays: OfficeHoliday[]): string[] {
  const date = new Date(`${month}-01T00:00:00Z`);
  const excluded = new Set(holidays.map((h) => h.date));
  const dates: string[] = [];
  while (Number.isFinite(date.getTime())) {
    const iso = date.toISOString().slice(0, 10);
    if (!iso.startsWith(`${month}-`)) break;
    const day = date.getUTCDay();
    if (day >= 1 && day <= 5 && !excluded.has(iso)) dates.push(iso);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return dates;
}

export function keepsElapsedHolidays(
  before: OfficeHoliday[], after: OfficeHoliday[], today: string
): boolean {
  const elapsed = (holidays: OfficeHoliday[]) =>
    new Map(holidays.filter((h) => h.date < today).map((h) => [h.date, h.name]));
  const old = elapsed(before);
  const next = elapsed(after);
  return old.size === next.size && [...old].every(([date, name]) => next.get(date) === name);
}

/** Ensures past-date holiday exclusions cannot be altered retroactively. */
export function keepsElapsedDateExclusions(
  before: string[],
  after: string[],
  today: string
): boolean {
  const oldSet = new Set(before.filter((d) => d < today));
  const nextSet = new Set(after.filter((d) => d < today));
  return oldSet.size === nextSet.size && [...oldSet].every((d) => nextSet.has(d));
}
