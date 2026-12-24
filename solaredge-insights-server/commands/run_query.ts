import { BaseCommand, args } from '@adonisjs/core/ace';
import { Client } from '@temporalio/client';
import { isIsoDate } from '#lib/dates';
import { getCurrentResults, runWorkflowId } from '#temporal/runs';

export default class RunQuery extends BaseCommand {
  static commandName = 'run:query';
  static description = 'Print the current totals of a run';
  static options = { startApp: true };

  @args.string({ description: 'The workflow ID, or the start date of the run (YYYY-MM-DD)' })
  declare run_id: string;

  async run() {
    const workflowId = isIsoDate(this.run_id) ? runWorkflowId(this.run_id) : this.run_id;
    const client = await this.app.container.make(Client);
    this.logger.log(JSON.stringify(await getCurrentResults(client, workflowId)));
  }
}
