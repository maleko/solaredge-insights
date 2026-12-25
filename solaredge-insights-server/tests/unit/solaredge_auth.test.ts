import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import { connectSite, getAccessToken } from '#lib/solaredge_auth';
import SolaredgeConnection from '#models/solaredge_connection';
import { captureError, stubFetch } from '../helpers.js';

const REDIRECT_URL = 'http://localhost:18080/oauth/callback';

function tokenReply(name: string, expiresIn = 7200): Response {
  return Response.json({ access_token: `${name}-access`, refresh_token: `${name}-refresh`, expires_in: expiresIn });
}

const realFetch = globalThis.fetch;

async function connect(
  reply: Response,
  callback: (externalId: string) => string = (externalId) => `code=c&site_id=12345&external_id=${externalId}`,
) {
  const bodies: Array<Record<string, string>> = [];
  const { restore } = stubFetch((_url, { body }) => {
    bodies.push(JSON.parse(String(body)));
    return reply;
  });
  try {
    await connectSite((url) => {
      const externalId = new URL(url).searchParams.get('external_id')!;
      void realFetch(`${REDIRECT_URL}?${callback(externalId)}`);
    }, REDIRECT_URL);
  } finally {
    restore();
  }
  return bodies;
}

test.group('SolarEdge sign-in', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('exchanges the code for tokens', async ({ assert }) => {
    const [body] = await connect(tokenReply('first'));
    assert.deepEqual([body.grant_type, body.code, body.redirect_uri], ['authorization_code', 'c', REDIRECT_URL]);
  });

  test('uses the stored token while it is valid', async ({ assert }) => {
    await connect(tokenReply('first'));
    assert.equal(await getAccessToken(), 'first-access');
  });

  test('stores the tokens encrypted', async ({ assert }) => {
    await connect(tokenReply('first'));
    assert.notInclude((await SolaredgeConnection.firstOrFail()).tokens, 'first-refresh');
  });

  test('rejects the approval of another site', async ({ assert }) => {
    const error = await captureError(() =>
      connect(tokenReply('first'), (externalId) => `code=c&site_id=999&external_id=${externalId}`),
    );
    assert.include(error.message, 'SITE_ID');
  });

  test('ignores a callback with another external ID', async ({ assert }) => {
    let answered = 0;
    await connect(tokenReply('first'), (externalId) => {
      void realFetch(`${REDIRECT_URL}?code=evil&site_id=12345&external_id=wrong`).then(
        ({ status }) => (answered = status),
      );
      return `code=c&site_id=12345&external_id=${externalId}`;
    });
    assert.notEqual(answered, 200);
  });

  test('saves the new refresh token before the next refresh', async ({ assert, cleanup }) => {
    await connect(tokenReply('first', 0));
    const used: string[] = [];
    const { restore } = stubFetch((_url, { body }) => {
      used.push(JSON.parse(String(body)).refresh_token);
      return tokenReply(`renewed-${used.length}`, 0);
    });
    cleanup(restore);
    await getAccessToken();
    await getAccessToken();
    assert.deepEqual(used, ['first-refresh', 'renewed-1-refresh']);
  });

  test('refreshes once for requests at the same time', async ({ assert, cleanup }) => {
    await connect(tokenReply('first', 0));
    const { requests, restore } = stubFetch(() => tokenReply('renewed'));
    cleanup(restore);
    await Promise.all([getAccessToken(), getAccessToken(), getAccessToken()]);
    assert.lengthOf(requests, 1);
  });

  test('refreshes a token that SolarEdge rejected', async ({ assert, cleanup }) => {
    await connect(tokenReply('first'));
    cleanup(stubFetch(() => tokenReply('renewed')).restore);
    assert.equal(await getAccessToken('first-access'), 'renewed-access');
  });

  test('says how to connect a site that is not connected', async ({ assert }) => {
    const error = await captureError(() => getAccessToken());
    assert.include(error.message, 'node ace solaredge:connect');
  });

  test('says how to connect again when the refresh token expired', async ({ assert, cleanup }) => {
    await connect(tokenReply('first', 0));
    cleanup(stubFetch(() => Response.json({ error: 'invalid_request' }, { status: 400 })).restore);
    const error = await captureError(() => getAccessToken());
    assert.match(error.message, /invalid_request.*solaredge:connect/);
  });

  test('keeps the connection when the sign-in service is down', async ({ assert, cleanup }) => {
    await connect(tokenReply('first', 0));
    cleanup(stubFetch(() => new Response('', { status: 503 })).restore);
    const error = await captureError(() => getAccessToken());
    assert.notEqual(error.name, 'SolarEdgeConnectionError');
  });

  test('keeps secrets out of the error', async ({ assert, cleanup }) => {
    await connect(tokenReply('first', 0));
    cleanup(stubFetch(() => Response.json({ error: 'first-refresh' }, { status: 400 })).restore);
    const error = await captureError(() => getAccessToken());
    assert.notMatch(`${error.stack}${JSON.stringify(error)}`, /first-refresh|fake-client-secret/);
  });
});
