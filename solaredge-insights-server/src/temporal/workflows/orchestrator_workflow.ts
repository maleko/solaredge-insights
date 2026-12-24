import { defineQuery, executeChild, setHandler, workflowInfo } from '@temporalio/workflow';
import { splitByMonth } from '../../lib/dates.js';
import type { RunInput, TotalCosts } from '../types.js';
import { processSolarReadings } from './process_solar_readings_workflow.js';

export const getCurrentResultsQuery = defineQuery<TotalCosts>('getCurrentResults');

export async function orchestratorWorkflow({ startDate, endDate, refresh }: RunInput): Promise<TotalCosts> {
  const result: TotalCosts = {
    startDate,
    endDate,
    feedInCost: 0,
    selfConsumptionCost: 0,
    totalCostSavings: 0,
    batteryDays: 0,
    daysWithoutReadings: [],
  };
  setHandler(getCurrentResultsQuery, () => result);

  // One child per month keeps the history of each workflow small.
  for (const month of splitByMonth({ startDate, endDate })) {
    const costs = await executeChild(processSolarReadings, {
      args: [{ ...month, refresh }],
      workflowId: `${workflowInfo().workflowId}-${month.startDate}`,
    });
    result.feedInCost += costs.feedInCost;
    result.selfConsumptionCost += costs.selfConsumptionCost;
    result.totalCostSavings += costs.totalCostSavings;
    result.batteryDays += costs.batteryDays;
    result.daysWithoutReadings.push(...costs.daysWithoutReadings);
  }

  return result;
}
