import type { ApplicationService } from '@adonisjs/core/types';
import { Client, Connection } from '@temporalio/client';

export default class TemporalProvider {
  #connection?: Connection;

  constructor(protected app: ApplicationService) {}

  register() {
    this.app.container.singleton(Client, async () => {
      const { default: temporal } = await import('#config/temporal');
      this.#connection = Connection.lazy({ address: temporal.address });
      return new Client({ connection: this.#connection, namespace: temporal.namespace });
    });
  }

  async shutdown() {
    await this.#connection?.close();
  }
}
