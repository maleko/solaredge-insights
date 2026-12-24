import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities/index.js';
import type { RangeCosts, RunInput } from '../types.js';
import { retry } from './retry_policy.js';

const { retrieveReadings, calculateCostsFromReadings } = proxyActivities<typeof activities>({
  startToCloseTimeout: '1 minute',
  retry,
});

export async function processSolarReadings(input: RunInput): Promise<RangeCosts> {
  await retrieveReadings(input);
  return await calculateCostsFromReadings(input);
}
