import app from '@adonisjs/core/services/app';
import { test } from '@japa/runner';
import { Client, WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError } from '@temporalio/client';

const TOTALS = {
  startDate: '2021-10-01',
  endDate: '2021-10-31',
  feedInCost: 1,
  selfConsumptionCost: 2,
  totalCostSavings: 3,
  batteryDays: 0,
  daysWithoutReadings: [],
};
const RANGE = { startDate: TOTALS.startDate, endDate: TOTALS.endDate };

function swapClient(workflow: object) {
  app.container.swap(Client, () => ({ workflow }) as unknown as Client);
}

test.group('runs', (group) => {
  group.each.teardown(() => app.container.restore(Client));

  test('POST /runs returns the workflow ID', async ({ client, assert }) => {
    swapClient({ start: async (_: string, { workflowId }: { workflowId: string }) => ({ workflowId }) });
    const response = await client.post('/runs').json(RANGE);
    assert.deepEqual(response.body(), { workflowId: 'workflow-orchestrator-2021-10-01' });
  });

  test('POST /runs passes the validated input to the workflow', async ({ client, assert }) => {
    const calls: unknown[] = [];
    swapClient({
      start: async (_: string, options: { args: unknown[] }) => {
        calls.push(...options.args);
        return { workflowId: 'id' };
      },
    });
    await client.post('/runs').json({ ...RANGE, refresh: true });
    assert.deepEqual(calls, [{ ...RANGE, refresh: true }]);
  });

  test('POST /runs rejects {title}')
    .with([
      { title: 'a missing end date', body: { startDate: '2021-10-01' } },
      { title: 'an invalid date', body: { startDate: '2021-10-01', endDate: '2021-10-32' } },
      { title: 'an end date before the start date', body: { startDate: '2021-10-02', endDate: '2021-10-01' } },
    ])
    .run(async ({ client, assert }, { body }) => {
      swapClient({});
      const response = await client.post('/runs').json(body);
      assert.equal(response.status(), 422);
    });

  test('POST /runs rejects a form body', async ({ client, assert }) => {
    swapClient({});
    const response = await client.post('/runs').form(RANGE);
    assert.equal(response.status(), 422);
  });

  test('POST /runs reports a run that is in progress', async ({ client, assert }) => {
    swapClient({
      start: async () => {
        throw new WorkflowExecutionAlreadyStartedError('started', 'id', 'orchestratorWorkflow');
      },
    });
    const response = await client.post('/runs').json(RANGE);
    assert.equal(response.status(), 409);
  });

  test('GET /runs/:id returns the current totals and the status', async ({ client, assert }) => {
    swapClient({
      getHandle: () => ({ describe: async () => ({ status: { name: 'RUNNING' } }), query: async () => TOTALS }),
    });
    const response = await client.get('/runs/workflow-orchestrator-2021-10-01');
    assert.deepEqual(response.body(), { ...TOTALS, status: 'RUNNING' });
  });

  test('GET /runs/:id reports a run that does not exist', async ({ client, assert }) => {
    swapClient({
      getHandle: () => ({
        describe: async () => {
          throw new WorkflowNotFoundError('not found', 'id', undefined);
        },
      }),
    });
    const response = await client.get('/runs/missing');
    assert.equal(response.status(), 404);
  });
});
