import type { Client } from '@temporalio/client';
import type { DateRange } from '#lib/dates';
import { SOLAREDGE_TASK_QUEUE } from '#temporal/task_queues';
import type { RunInput, TotalCosts } from '#temporal/types';
import type {
  franklinReadingsWorkflow,
  orchestratorWorkflow,
  solarDailyTotalsWorkflow,
  solarReadingsWorkflow,
  zappiReadingsWorkflow,
} from '#temporal/workflows/index';

export function runWorkflowId(startDate: string): string {
  return `workflow-orchestrator-${startDate}`;
}

export function startRun(client: Client, input: RunInput) {
  return client.workflow.start<typeof orchestratorWorkflow>('orchestratorWorkflow', {
    args: [input],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: runWorkflowId(input.startDate),
  });
}

export async function getCurrentResults(client: Client, workflowId: string): Promise<TotalCosts & { status: string }> {
  const handle = client.workflow.getHandle(workflowId);
  // The status is read first, so COMPLETED always comes with the final totals.
  const { status } = await handle.describe();
  return { ...(await handle.query<TotalCosts>('getCurrentResults')), status: status.name };
}

export function startSolarReadingsRun(client: Client, range: DateRange) {
  return client.workflow.start<typeof solarReadingsWorkflow>('solarReadingsWorkflow', {
    args: [range],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: `workflow-solar-readings-${range.startDate}`,
  });
}

export function startSolarDailyTotalsRun(client: Client, range: DateRange) {
  return client.workflow.start<typeof solarDailyTotalsWorkflow>('solarDailyTotalsWorkflow', {
    args: [range],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: `workflow-solar-daily-totals-${range.startDate}`,
  });
}

export function startFranklinRun(client: Client, range: DateRange) {
  return client.workflow.start<typeof franklinReadingsWorkflow>('franklinReadingsWorkflow', {
    args: [range],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: `workflow-franklinwh-${range.startDate}`,
  });
}

export function startZappiRun(client: Client, range: DateRange) {
  return client.workflow.start<typeof zappiReadingsWorkflow>('zappiReadingsWorkflow', {
    args: [range],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: `workflow-zappi-${range.startDate}`,
  });
}
