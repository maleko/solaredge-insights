import { executeChild, proxyActivities, workflowInfo } from '@temporalio/workflow';
import { type DateRange, getDateArray } from '../../lib/dates.js';
import type * as activities from '../activities/index.js';
import { FRANKLINWH_TASK_QUEUE } from '../task_queues.js';
import type { FranklinActivities } from '../types.js';
import { retry } from './retry_policy.js';

const franklin = proxyActivities<FranklinActivities>({
  taskQueue: FRANKLINWH_TASK_QUEUE,
  startToCloseTimeout: '3 minutes',
  retry,
});

const { storeFranklinDay } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute', retry });

export async function processFranklinDay(date: string): Promise<number> {
  const power = await franklin.fetch_franklinwh_power_samples({ date });
  const daily = await franklin.fetch_franklinwh_daily_totals({ date });
  await storeFranklinDay(power, daily);
  return power.samples.length;
}

export async function franklinReadingsWorkflow(range: DateRange): Promise<DateRange & { samples: number }> {
  let samples = 0;
  // One child per day keeps the raw payloads out of this history, which Temporal limits to 50 MB.
  for (const day of getDateArray(range)) {
    samples += await executeChild(processFranklinDay, {
      args: [day],
      workflowId: `${workflowInfo().workflowId}-${day}`,
    });
  }
  return { ...range, samples };
}
