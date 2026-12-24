import type { Kernel } from '@adonisjs/core/ace';

export class InputError extends Error {
  // Ace calls this method, so a command prints the message without a stack trace.
  render(_error: unknown, kernel: Kernel) {
    kernel.ui.logger.logError(`${kernel.ui.colors.red('ERROR')} ${this.message}`);
  }
}
