import { DateTime } from 'luxon';
import env from '#start/env';

export function siteToday(): string {
  return DateTime.now().setZone(env.get('SITE_TIMEZONE')).toISODate()!;
}

export function siteYearAgo(): string {
  return DateTime.now().setZone(env.get('SITE_TIMEZONE')).minus({ years: 1 }).toISODate()!;
}
