import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities/index.js';
import type { RangeCosts, RunInput } from '../types.js';
import { retry } from './retry_policy.js';

const { findDaysToRetrieve, retrieveReadings, calculateCostsFromReadings } = proxyActivities<typeof activities>({
  startToCloseTimeout: '3 minutes',
  retry,
});

export async function processSolarReadings(input: RunInput): Promise<RangeCosts> {
  for (const day of await findDaysToRetrieve(input)) await retrieveReadings(day);
  return await calculateCostsFromReadings(input);
}
