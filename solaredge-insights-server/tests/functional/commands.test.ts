import ace from '@adonisjs/core/services/ace';
import { test } from '@japa/runner';
import RunStart from '../../commands/run_start.js';

test.group('run:start', (group) => {
  group.each.setup(() => {
    ace.ui.switchMode('raw');
    return () => ace.ui.switchMode('normal');
  });

  test('names a missing date', async ({ assert }) => {
    const command = await ace.create(RunStart, ['--start=2021-10-01']);
    await command.exec();
    assert.include(command.error.message, 'endDate');
  });

  test('explains an invalid date', async ({ assert }) => {
    const command = await ace.create(RunStart, ['--start=2021-10-01', '--end=31/10/2021']);
    await command.exec();
    assert.include(command.error.message, 'YYYY-MM-DD');
  });
});
