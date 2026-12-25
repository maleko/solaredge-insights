import { BaseCommand, flags } from '@adonisjs/core/ace';
import { Client } from '@temporalio/client';
import { startZappiRun } from '#temporal/runs';
import { getRunResult } from '#temporal/run_result';
import { validateInput } from '#lib/validate_input';

export default class ZappiPull extends BaseCommand {
  static commandName = 'zappi:pull';
  static description = 'Pull and store the charging history of the Zappi that is missing in a date range';
  static options = { startApp: true };

  @flags.string({ description: 'First day, YYYY-MM-DD' })
  declare start: string;

  @flags.string({ description: 'Last day, YYYY-MM-DD' })
  declare end: string;

  async run() {
    const { dateRangeValidator } = await import('#validators/run');
    const range = await validateInput(dateRangeValidator, { startDate: this.start, endDate: this.end });
    const handle = await startZappiRun(await this.app.container.make(Client), range);
    this.logger.info(`Started workflow ${handle.workflowId}`);
    this.logger.log(JSON.stringify(await getRunResult(handle)));
  }
}
