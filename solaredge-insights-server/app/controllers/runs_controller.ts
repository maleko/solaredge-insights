import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';
import { Client, WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError } from '@temporalio/client';
import { runValidator } from '#validators/run';
import { getCurrentResults, startRun } from '#temporal/runs';

@inject()
export default class RunsController {
  constructor(protected client: Client) {}

  async store({ request, response }: HttpContext) {
    const input = await request.validateUsing(runValidator);
    try {
      const { workflowId } = await startRun(this.client, input);
      return response.accepted({ workflowId });
    } catch (error) {
      if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
      return response.conflict({ message: `Run ${error.workflowId} is already in progress` });
    }
  }

  async show({ params, response }: HttpContext) {
    try {
      return await getCurrentResults(this.client, params.id);
    } catch (error) {
      if (!(error instanceof WorkflowNotFoundError)) throw error;
      return response.notFound({ message: `Run ${params.id} was not found` });
    }
  }
}
