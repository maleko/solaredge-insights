import type { MeterReading } from './costs.js';
import { type DateRange, nextDay } from './dates.js';

export interface SolarReading {
  energyDetails: {
    timeUnit: string;
    unit: string;
    meters: Array<{
      type: string;
      values: Array<{ date: string; value?: number | null }>;
    }>;
  };
}

export interface SolarEdgeSite {
  baseUrl: string;
  siteId: string;
  apiKey: string;
}

export class SolarEdgeRequestError extends Error {
  constructor(public status: number) {
    const reason = status === 410 ? ': SolarEdge retired Monitoring API V1 on 2026-11-03' : '';
    super(`SolarEdge energyDetails request failed with HTTP status ${status}${reason}`);
    this.name = 'SolarEdgeRequestError';
  }
}

export async function fetchEnergyDetails(
  site: SolarEdgeSite,
  { startDate, endDate }: DateRange,
): Promise<SolarReading> {
  const url = new URL(`/site/${encodeURIComponent(site.siteId)}/energyDetails`, site.baseUrl);
  url.search = new URLSearchParams({
    startTime: `${startDate} 00:00:00`,
    endTime: `${nextDay(endDate)} 00:00:00`,
    timeUnit: 'HOUR',
    api_key: site.apiKey,
  }).toString();

  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new SolarEdgeRequestError(response.status);
  return (await response.json()) as SolarReading;
}

export function toMeterReadings(reading: SolarReading, { startDate, endDate }: DateRange): MeterReading[] {
  const end = nextDay(endDate);

  return reading.energyDetails.meters.flatMap(({ type, values }) => {
    const byTimestamp = new Map<string, number | null>();
    for (const { date, value = null } of values) {
      if (date < startDate || date >= end) continue;
      const earlier = byTimestamp.get(date) ?? null;
      // The hour that repeats when daylight saving ends has one local timestamp, so its two values are added.
      byTimestamp.set(date, earlier === null ? value : earlier + (value ?? 0));
    }
    return [...byTimestamp].map(([timestamp, value]) => ({ meterType: type, timestamp, value }));
  });
}
