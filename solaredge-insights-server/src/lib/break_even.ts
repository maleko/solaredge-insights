import { DateTime } from 'luxon';

export interface DaySaving {
  day: string;
  saving: number;
}

export interface BreakEven {
  cost: number;
  saved: number;
  savingPerDay: number;
  date: string | null;
}

const AVERAGE_OVER_DAYS = 365;

export function estimateBreakEven(cost: number, savings: DaySaving[], lastDay: string): BreakEven {
  const sum = (items: DaySaving[]) => items.reduce((total, { saving }) => total + saving, 0);
  const end = DateTime.fromISO(lastDay);
  const averageStart = end.minus({ days: AVERAGE_OVER_DAYS - 1 }).toISODate()!;
  const recent = savings.filter(({ day }) => day >= averageStart);
  const saved = sum(savings);
  const savingPerDay = recent.length > 0 ? sum(recent) / recent.length : 0;
  const date =
    saved < cost && savingPerDay > 0 ? end.plus({ days: Math.ceil((cost - saved) / savingPerDay) }).toISODate() : null;
  return { cost, saved, savingPerDay, date };
}
