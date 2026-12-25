import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import encryption from '@adonisjs/core/services/encryption';
import env from '#start/env';
import SolaredgeConnection from '#models/solaredge_connection';

export const REDIRECT_URL = 'http://localhost:8080/oauth/callback';
const AUTHORIZE_URL = 'https://connect.solaredge.com/authorize';
const EXPIRY_MARGIN_IN_MS = 60_000;

interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export class SolarEdgeConnectionError extends Error {
  constructor(reason: string) {
    super(`${reason}. Run: node ace solaredge:connect`);
    this.name = 'SolarEdgeConnectionError';
  }
}

async function requestTokens(grant: Record<string, string>): Promise<Tokens> {
  const response = await fetch(new URL('/v2/oauth2/token', env.get('BASE_SOLAREDGE_URL')), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...grant,
      client_id: env.get('SOLAREDGE_CLIENT_ID'),
      client_secret: env.get('SOLAREDGE_CLIENT_SECRET').release(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status >= 500 || response.status === 429) {
    throw new Error(`SolarEdge sign-in failed with HTTP status ${response.status}`);
  }

  const reply = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || !reply.access_token || !reply.refresh_token) {
    const code = /^[a-z_]+$/.test(String(reply.error)) ? ` (${reply.error})` : '';
    throw new SolarEdgeConnectionError(`SolarEdge refused the sign-in with HTTP status ${response.status}${code}`);
  }
  return {
    accessToken: String(reply.access_token),
    refreshToken: String(reply.refresh_token),
    expiresAt: Date.now() + Number(reply.expires_in ?? 0) * 1000,
  };
}

async function saveTokens(tokens: Tokens): Promise<void> {
  await SolaredgeConnection.updateOrCreate({ siteId: env.get('SITE_ID') }, { tokens: encryption.encrypt(tokens) });
}

async function loadOrRefresh(rejectedToken?: string): Promise<string> {
  const connection = await SolaredgeConnection.findBy('siteId', env.get('SITE_ID'));
  if (!connection) throw new SolarEdgeConnectionError('The site is not connected to SolarEdge');
  const tokens = encryption.decrypt<Tokens>(connection.tokens);
  if (!tokens) throw new SolarEdgeConnectionError('The stored sign-in cannot be read with this APP_KEY');

  if (tokens.accessToken !== rejectedToken && tokens.expiresAt - EXPIRY_MARGIN_IN_MS > Date.now()) {
    return tokens.accessToken;
  }
  const renewed = await requestTokens({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
  await saveTokens(renewed);
  return renewed.accessToken;
}

let queue: Promise<unknown> = Promise.resolve();

// A refresh token works once, so refreshes run one at a time. This holds inside one worker process only.
export function getAccessToken(rejectedToken?: string): Promise<string> {
  const token = queue.then(() => loadOrRefresh(rejectedToken));
  queue = token.catch(() => {});
  return token;
}

export async function connectSite(showUrl: (url: string) => void, redirectUrl = REDIRECT_URL): Promise<void> {
  const externalId = randomUUID();
  const { hostname, port, pathname } = new URL(redirectUrl);
  const query = new URLSearchParams({
    client_id: env.get('SOLAREDGE_CLIENT_ID'),
    scope: 'SITE_DATA DEVICE_DATA',
    redirect_uri: redirectUrl,
    // SolarEdge does not send `state` back, but it does send `external_id`.
    external_id: externalId,
  });

  const callback = Promise.withResolvers<URLSearchParams>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', redirectUrl);
    // The external ID proves that the reply belongs to this sign-in. Any other request is ignored.
    const valid = url.pathname === pathname && url.searchParams.get('external_id') === externalId;
    response.writeHead(valid ? 200 : 404, { 'Content-Type': 'text/plain', Connection: 'close' });
    response.end(valid ? 'You can close this page and go back to the terminal.' : 'Not found');
    if (valid) callback.resolve(url.searchParams);
  });
  server.on('error', callback.reject);
  server.listen(Number(port), hostname, () => showUrl(`${AUTHORIZE_URL}?${query.toString().replaceAll('+', '%20')}`));

  try {
    const reply = await callback.promise;
    const code = reply.get('code');
    if (!code) throw new SolarEdgeConnectionError('SolarEdge did not approve the sign-in');
    if (reply.get('site_id') !== env.get('SITE_ID')) {
      throw new SolarEdgeConnectionError('The approved site is not the site in SITE_ID');
    }
    await saveTokens(await requestTokens({ grant_type: 'authorization_code', code, redirect_uri: redirectUrl }));
  } finally {
    server.close();
  }
}
