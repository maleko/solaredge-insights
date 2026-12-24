const DAY_IN_MS = 24 * 60 * 60 * 1000;

export interface DateRange {
  startDate: string;
  endDate: string;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_IN_MS).toISOString().slice(0, 10);
}

export function getDateArray({ startDate, endDate }: DateRange): string[] {
  const days: string[] = [];
  for (let day = startDate; day <= endDate; day = nextDay(day)) days.push(day);
  return days;
}

export function splitByMonth(range: DateRange): DateRange[] {
  const months: DateRange[] = [];
  for (const day of getDateArray(range)) {
    const current = months.at(-1);
    if (current?.startDate.slice(0, 7) === day.slice(0, 7)) current.endDate = day;
    else months.push({ startDate: day, endDate: day });
  }
  return months;
}
