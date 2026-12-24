import { BaseCommand } from '@adonisjs/core/ace';
import { NativeConnection, Worker } from '@temporalio/worker';
import { SOLAREDGE_TASK_QUEUE } from '#temporal/task_queues';

export default class TemporalWorker extends BaseCommand {
  static commandName = 'temporal:worker';
  static description = 'Start the Temporal worker for the SolarEdge workflows';
  static options = { startApp: true };

  async run() {
    const { default: temporal } = await import('#config/temporal');
    const activities = await import('#temporal/activities/index');
    const connection = await NativeConnection.connect({ address: temporal.address });
    try {
      const worker = await Worker.create({
        connection,
        namespace: temporal.namespace,
        taskQueue: SOLAREDGE_TASK_QUEUE,
        workflowsPath: this.app.makePath('src/temporal/workflows'),
        activities,
      });
      const running = worker.run();
      // On SIGTERM the application waits here, so an activity in progress can still use the database.
      this.app.terminating(() => running);
      await running;
    } finally {
      await connection.close();
    }
  }
}
