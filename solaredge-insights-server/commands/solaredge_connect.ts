import { BaseCommand } from '@adonisjs/core/ace';

export default class SolaredgeConnect extends BaseCommand {
  static commandName = 'solaredge:connect';
  static description = 'Sign in to SolarEdge and allow this application to read your site';
  static options = { startApp: true };

  async run() {
    const { connectSite } = await import('#lib/solaredge_auth');
    await connectSite((url) => this.logger.log(`Open this address in a browser on this computer:\n\n${url}\n`));
    this.logger.success('The site is connected');
  }
}
