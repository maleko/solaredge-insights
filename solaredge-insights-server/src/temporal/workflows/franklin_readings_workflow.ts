import { ActivityFailure, ApplicationFailure, executeChild, proxyActivities, workflowInfo } from '@temporalio/workflow';
import { type DateRange, getDateArray } from '../../lib/dates.js';
import type * as activities from '../activities/index.js';
import { FRANKLINWH_TASK_QUEUE } from '../task_queues.js';
import type { FranklinActivities, FranklinPowerSamplesResult } from '../types.js';
import { retry } from './retry_policy.js';

const franklinOptions = { taskQueue: FRANKLINWH_TASK_QUEUE, startToCloseTimeout: '3 minutes' } as const;
const { fetch_franklinwh_daily_totals: fetchTotals } = proxyActivities<FranklinActivities>({
  ...franklinOptions,
  retry,
});
const { fetch_franklinwh_power_samples: fetchSamples } = proxyActivities<FranklinActivities>({
  ...franklinOptions,
  retry: { ...retry, maximumAttempts: 3 },
});

const { storeFranklinDay } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute', retry });

// For some days FranklinWH has the totals but always answers a samples request with HTTP 500.
async function fetchSamplesOrNone(date: string): Promise<FranklinPowerSamplesResult> {
  try {
    return await fetchSamples({ date });
  } catch (error) {
    const cause = error instanceof ActivityFailure ? error.cause : undefined;
    if (cause instanceof ApplicationFailure && cause.type === 'FranklinWHRequestError') {
      return { date, samples: [], raw: {} };
    }
    throw error;
  }
}

export async function processFranklinDay(date: string): Promise<number> {
  const power = await fetchSamplesOrNone(date);
  const daily = await fetchTotals({ date });
  await storeFranklinDay(power, daily);
  return power.samples.length;
}

export async function franklinReadingsWorkflow(
  range: DateRange,
): Promise<DateRange & { samples: number; daysWithoutSamples: string[] }> {
  let samples = 0;
  const daysWithoutSamples: string[] = [];
  // One child per day keeps the raw payloads out of this history, which Temporal limits to 50 MB.
  for (const day of getDateArray(range)) {
    const count = await executeChild(processFranklinDay, {
      args: [day],
      workflowId: `${workflowInfo().workflowId}-${day}`,
    });
    samples += count;
    if (count === 0) daysWithoutSamples.push(day);
  }
  return { ...range, samples, daysWithoutSamples };
}
