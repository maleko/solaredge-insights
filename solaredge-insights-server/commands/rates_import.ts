import { readFile } from 'node:fs/promises';
import { BaseCommand, args } from '@adonisjs/core/ace';

export default class RatesImport extends BaseCommand {
  static commandName = 'rates:import';
  static description = 'Replace the stored electric rates with the rates in a JSON file';
  static options = { startApp: true };

  @args.string({ description: 'Path of the rates file' })
  declare file: string;

  async run() {
    const { importRates } = await import('#lib/import_rates');
    const count = await importRates(await readFile(this.app.makePath(this.file), 'utf8'));
    this.logger.success(`Imported ${count} rates`);
  }
}
