import { proxyActivities } from '@temporalio/workflow';
import type { DateRange } from '../../lib/dates.js';
import type * as activities from '../activities/index.js';
import { retry } from './retry_policy.js';

const { findZappiDaysToRetrieve, retrieveZappiDay } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 minutes',
  retry,
});

export async function zappiReadingsWorkflow(
  range: DateRange,
): Promise<DateRange & { days: number; daysWithoutReadings: number; firstDay: string | null }> {
  const days = await findZappiDaysToRetrieve(range);
  const withReadings: string[] = [];
  for (const day of days) if ((await retrieveZappiDay(day)) > 0) withReadings.push(day);
  return {
    ...range,
    days: days.length,
    daysWithoutReadings: days.length - withReadings.length,
    firstDay: withReadings[0] ?? null,
  };
}
