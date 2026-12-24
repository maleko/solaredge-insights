import { type WorkflowHandle, WorkflowFailedError } from '@temporalio/client';
import { rootCause } from '@temporalio/common';
import { InputError } from '#lib/input_error';

export async function getRunResult<T>(handle: WorkflowHandle<() => Promise<T>>): Promise<T> {
  try {
    return (await handle.result()) as T;
  } catch (error) {
    if (!(error instanceof WorkflowFailedError)) throw error;
    throw new InputError(`Workflow ${handle.workflowId} failed: ${rootCause(error.cause)}`, { cause: error });
  }
}
