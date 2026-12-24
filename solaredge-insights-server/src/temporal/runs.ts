import type { Client } from '@temporalio/client';
import type { DateRange } from '#lib/dates';
import { SOLAREDGE_TASK_QUEUE } from '#temporal/task_queues';
import type { RunInput, TotalCosts } from '#temporal/types';
import type { franklinReadingsWorkflow, orchestratorWorkflow } from '#temporal/workflows/index';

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

export function getCurrentResults(client: Client, workflowId: string): Promise<TotalCosts> {
  return client.workflow.getHandle(workflowId).query<TotalCosts>('getCurrentResults');
}

export function startFranklinRun(client: Client, range: DateRange) {
  return client.workflow.start<typeof franklinReadingsWorkflow>('franklinReadingsWorkflow', {
    args: [range],
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowId: `workflow-franklinwh-${range.startDate}`,
  });
}
