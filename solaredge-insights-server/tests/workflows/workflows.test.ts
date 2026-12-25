import { execFileSync } from 'node:child_process';
import app from '@adonisjs/core/services/app';
import { test } from '@japa/runner';
import { ApplicationFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import type { DateRange } from '#lib/dates';
import { getRunResult } from '#temporal/run_result';
import {
  getCurrentResults,
  startFranklinRun,
  startRun,
  startSolarDailyTotalsRun,
  startSolarReadingsRun,
  startZappiRun,
} from '#temporal/runs';
import { FRANKLINWH_TASK_QUEUE, SOLAREDGE_TASK_QUEUE } from '#temporal/task_queues';
import type { FranklinActivities } from '#temporal/types';
import { buildFranklinPower, buildFranklinTotals, captureError } from '../helpers.js';

const TWO_MONTHS = { startDate: '2021-01-30', endDate: '2021-02-02' };
const COSTS = { feedInCost: 1, selfConsumptionCost: 2, totalCostSavings: 3, batteryDays: 1, daysWithoutReadings: [] };

let env: TestWorkflowEnvironment;

async function runWithWorker<T>(activities: object, run: () => Promise<T>): Promise<T> {
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: SOLAREDGE_TASK_QUEUE,
    workflowsPath: app.makePath('src/temporal/workflows'),
    activities,
  });
  return worker.runUntil(run);
}

async function runFranklin(fetchSamples: FranklinActivities['fetch_franklinwh_power_samples']) {
  const stored: string[] = [];
  const franklinWorker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: FRANKLINWH_TASK_QUEUE,
    activities: {
      fetch_franklinwh_power_samples: fetchSamples,
      fetch_franklinwh_daily_totals: async ({ date }: { date: string }) => buildFranklinTotals(date),
    },
  });
  const activities = {
    storeFranklinDay: async (power: { date: string; samples: unknown[] }, daily: { totals: { day: string } }) => {
      stored.push(`${power.date} ${power.samples.length} ${daily.totals.day}`);
    },
  };
  const result = await franklinWorker.runUntil(() =>
    runWithWorker(activities, async () => (await startFranklinRun(env.client, TWO_MONTHS)).result()),
  );
  return { stored, result };
}

test.group('workflows', (group) => {
  group.setup(async () => {
    const path = execFileSync('which', ['temporal'], { encoding: 'utf8' }).trim();
    env = await TestWorkflowEnvironment.createLocal({ server: { executable: { type: 'existing-path', path } } });
    return () => env.teardown();
  });

  test('adds the costs of each month', async ({ assert }) => {
    const activities = { findDaysToRetrieve: async () => [], calculateCostsFromReadings: async () => COSTS };
    const result = await runWithWorker(activities, async () => (await startRun(env.client, TWO_MONTHS)).result());
    assert.deepEqual(result, {
      ...TWO_MONTHS,
      feedInCost: 2,
      selfConsumptionCost: 4,
      totalCostSavings: 6,
      batteryDays: 2,
      daysWithoutReadings: [],
    });
  });

  test('retrieves each day that is missing', async ({ assert }) => {
    const retrieved: string[] = [];
    const activities = {
      findDaysToRetrieve: async ({ startDate, endDate }: DateRange) => [startDate, endDate],
      retrieveReadings: async (day: string) => {
        retrieved.push(day);
      },
      calculateCostsFromReadings: async () => COSTS,
    };
    await runWithWorker(activities, async () => (await startRun(env.client, TWO_MONTHS)).result());
    assert.deepEqual(retrieved, ['2021-01-30', '2021-01-31', '2021-02-01', '2021-02-02']);
  });

  test('pulls the missing days without a rate', async ({ assert }) => {
    const activities = {
      findDaysToRetrieve: async ({ startDate, endDate }: DateRange) => [startDate, endDate],
      retrieveReadings: async () => {},
    };
    const result = await runWithWorker(activities, async () =>
      (await startSolarReadingsRun(env.client, TWO_MONTHS)).result(),
    );
    assert.deepEqual(result, { ...TWO_MONTHS, days: 2 });
  });

  test('pulls the daily totals of the missing months', async ({ assert }) => {
    const retrieved: string[] = [];
    const activities = {
      findMonthsToRetrieve: async () => ['2021-01', '2021-02'],
      retrieveMonthTotals: async (month: string) => void retrieved.push(month),
    };
    await runWithWorker(activities, async () => (await startSolarDailyTotalsRun(env.client, TWO_MONTHS)).result());
    assert.deepEqual(retrieved, ['2021-01', '2021-02']);
  });

  test('reports the first day that has Zappi readings', async ({ assert }) => {
    const activities = {
      findZappiDaysToRetrieve: async () => ['2021-01-30', '2021-01-31', '2021-02-01'],
      retrieveZappiDay: async (day: string) => (day === '2021-01-30' ? 0 : 1440),
    };
    const { firstDay } = await runWithWorker(activities, async () =>
      (await startZappiRun(env.client, TWO_MONTHS)).result(),
    );
    assert.equal(firstDay, '2021-01-31');
  });

  test('answers the current results query', async ({ assert }) => {
    const activities = { findDaysToRetrieve: async () => [], calculateCostsFromReadings: async () => COSTS };
    const totals = await runWithWorker(activities, async () => {
      const handle = await startRun(env.client, TWO_MONTHS);
      await handle.result();
      return getCurrentResults(env.client, handle.workflowId);
    });
    assert.equal(totals.totalCostSavings, 6);
  });

  test('reports the status of a run that failed part of the way', async ({ assert }) => {
    const activities = {
      findDaysToRetrieve: async ({ startDate }: DateRange) => [startDate],
      retrieveReadings: async (day: string) => {
        if (day === '2021-02-01') throw ApplicationFailure.nonRetryable('HTTP status 403');
      },
      calculateCostsFromReadings: async () => COSTS,
    };
    const { status, totalCostSavings } = await runWithWorker(activities, async () => {
      const handle = await startRun(env.client, TWO_MONTHS);
      await captureError(() => handle.result());
      return getCurrentResults(env.client, handle.workflowId);
    });
    assert.deepEqual({ status, totalCostSavings }, { status: 'FAILED', totalCostSavings: 3 });
  });

  test('fails the run when a request is non-retryable', async ({ assert }) => {
    const activities = {
      findDaysToRetrieve: async ({ startDate }: DateRange) => [startDate],
      retrieveReadings: async () => {
        throw ApplicationFailure.nonRetryable('HTTP status 403');
      },
      calculateCostsFromReadings: async () => COSTS,
    };
    await runWithWorker(activities, async () => {
      const handle = await startRun(env.client, TWO_MONTHS);
      const error = await captureError(() => getRunResult(handle));
      assert.include(error.message, 'HTTP status 403');
    });
  });

  test('stores what the franklinwh task queue returns for each day', async ({ assert }) => {
    const { stored } = await runFranklin(async ({ date }) => buildFranklinPower(3, date));
    assert.deepEqual(stored, [
      '2021-01-30 3 2021-01-30',
      '2021-01-31 3 2021-01-31',
      '2021-02-01 3 2021-02-01',
      '2021-02-02 3 2021-02-02',
    ]);
  });

  test('continues after a day whose samples FranklinWH refuses', async ({ assert }) => {
    const { result } = await runFranklin(async ({ date }) => {
      if (date === '2021-01-31') throw ApplicationFailure.nonRetryable('HTTP 500', 'FranklinWHRequestError');
      return buildFranklinPower(3, date);
    });
    assert.deepEqual(result, { ...TWO_MONTHS, samples: 9, daysWithoutSamples: ['2021-01-31'] });
  });

  test('stores the totals of a day whose samples FranklinWH refuses', async ({ assert }) => {
    const { stored } = await runFranklin(async () => {
      throw ApplicationFailure.nonRetryable('HTTP 500', 'FranklinWHRequestError');
    });
    assert.equal(stored[0], '2021-01-30 0 2021-01-30');
  });

  test('stops when FranklinWH refuses the sign-in', async ({ assert }) => {
    const error = await captureError(() =>
      runFranklin(async () => {
        throw ApplicationFailure.nonRetryable('account locked', 'FranklinWHLoginError');
      }),
    );
    assert.equal(error.name, 'WorkflowFailedError');
  });
});
