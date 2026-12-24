import { readFile } from 'node:fs/promises';
import { BaseCommand, args } from '@adonisjs/core/ace';

export default class BillsImport extends BaseCommand {
  static commandName = 'bills:import';
  static description = 'Replace the stored electricity bills with the bills in a JSON file';
  static options = { startApp: true };

  @args.string({ description: 'Path of the bills file' })
  declare file: string;

  async run() {
    const { importBills } = await import('#lib/import_bills');
    const count = await importBills(await readFile(this.app.makePath(this.file), 'utf8'));
    this.logger.success(`Imported ${count} bills`);
  }
}
