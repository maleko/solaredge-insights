import { BaseCommand, flags } from '@adonisjs/core/ace';
import { Client } from '@temporalio/client';
import { startRun } from '#temporal/runs';
import { getRunResult } from '#temporal/run_result';
import { validateInput } from '#lib/validate_input';

export default class RunStart extends BaseCommand {
  static commandName = 'run:start';
  static description = 'Calculate the savings for a date range and print the result';
  static options = { startApp: true };

  @flags.string({ description: 'First day, YYYY-MM-DD' })
  declare start: string;

  @flags.string({ description: 'Last day, YYYY-MM-DD' })
  declare end: string;

  @flags.boolean({ description: 'Request every day again, even when it is stored' })
  declare refresh: boolean;

  async run() {
    const { runValidator } = await import('#validators/run');
    const input = await validateInput(runValidator, {
      startDate: this.start,
      endDate: this.end,
      refresh: this.refresh,
    });
    const handle = await startRun(await this.app.container.make(Client), input);
    this.logger.info(`Started workflow ${handle.workflowId}`);
    this.logger.log(JSON.stringify(await getRunResult(handle)));
  }
}
