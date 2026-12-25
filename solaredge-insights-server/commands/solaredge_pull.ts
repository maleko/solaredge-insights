import { BaseCommand, flags } from '@adonisjs/core/ace';
import { Client, type WorkflowHandle } from '@temporalio/client';
import type { Workflow } from '@temporalio/common';
import { startSolarDailyTotalsRun, startSolarReadingsRun } from '#temporal/runs';
import { getRunResult } from '#temporal/run_result';
import { validateInput } from '#lib/validate_input';

export default class SolaredgePull extends BaseCommand {
  static commandName = 'solaredge:pull';
  static description = 'Pull and store the SolarEdge readings that are missing in a date range';
  static options = { startApp: true };

  @flags.string({ description: 'First day, YYYY-MM-DD' })
  declare start: string;

  @flags.string({ description: 'Last day, YYYY-MM-DD' })
  declare end: string;

  @flags.boolean({ description: 'Pull the energy of each day, which SolarEdge also has for old days' })
  declare totals: boolean;

  async run() {
    const { dateRangeValidator } = await import('#validators/run');
    const range = await validateInput(dateRangeValidator, { startDate: this.start, endDate: this.end });
    const client = await this.app.container.make(Client);
    await (this.totals
      ? this.report(await startSolarDailyTotalsRun(client, range))
      : this.report(await startSolarReadingsRun(client, range)));
  }

  private async report<T extends Workflow>(handle: WorkflowHandle<T>) {
    this.logger.info(`Started workflow ${handle.workflowId}`);
    this.logger.log(JSON.stringify(await getRunResult(handle)));
  }
}
