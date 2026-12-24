import { DateTime } from 'luxon';
import env from '#start/env';

export function siteToday(): string {
  return DateTime.now().setZone(env.get('SITE_TIMEZONE')).toISODate()!;
}
