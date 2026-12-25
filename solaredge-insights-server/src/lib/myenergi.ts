import { createHash, randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';

export interface MyenergiAccount {
  hubSerial: string;
  apiKey: string;
}

export interface Zappi {
  host: string;
  serial: string;
}

// The values are joules in one minute. A field that is zero is left out, also the hour and the minute.
export interface ZappiMinute {
  yr: number;
  mon: number;
  dom: number;
  hr?: number;
  min?: number;
  imp?: number;
  exp?: number;
  gep?: number;
  h1d?: number;
  h2d?: number;
  h3d?: number;
  h1b?: number;
  h2b?: number;
  h3b?: number;
}

export interface ZappiHour {
  timestamp: string;
  charge_green: number;
  charge_boost: number;
  grid_import: number;
  grid_export: number;
  solar: number;
}

const DIRECTOR = 'director.myenergi.net';
const JOULES_PER_KWH = 3_600_000;

export class MyenergiLoginError extends Error {
  constructor() {
    super('myenergi refused the sign-in. Check MYENERGI_HUB_SERIAL and MYENERGI_API_KEY');
    this.name = 'MyenergiLoginError';
  }
}

const md5 = (text: string) => createHash('md5').update(text).digest('hex');

function digestHeader(challenge: string, path: string, { hubSerial, apiKey }: MyenergiAccount): string {
  const field = (name: string) => new RegExp(`\\b${name}="?([^",]+)`, 'i').exec(challenge)?.[1] ?? '';
  const [realm, nonce, opaque] = [field('realm'), field('nonce'), field('opaque')];
  const cnonce = randomBytes(8).toString('hex');
  const user = md5(`${hubSerial}:${realm}:${apiKey}`);
  const response = md5(`${user}:${nonce}:00000001:${cnonce}:auth:${md5(`GET:${path}`)}`);
  const values = { username: hubSerial, realm, nonce, uri: path, cnonce, response, ...(opaque && { opaque }) };
  const quoted = Object.entries(values).map(([name, value]) => `${name}="${value}"`);
  return `Digest ${quoted.join(', ')}, qop=auth, nc=00000001`;
}

async function get(host: string, path: string, account: MyenergiAccount): Promise<Response> {
  const send = (headers: Record<string, string>) =>
    fetch(`https://${host}${path}`, { headers, signal: AbortSignal.timeout(60_000) });
  let response = await send({ Accept: 'application/json' });
  const challenge = response.headers.get('www-authenticate');
  if (response.status === 401 && challenge) {
    response = await send({ Accept: 'application/json', Authorization: digestHeader(challenge, path, account) });
  }
  if (response.status === 401) throw new MyenergiLoginError();
  if (!response.ok) throw new Error(`The myenergi request failed with HTTP status ${response.status}`);
  return response;
}

export async function findZappi(account: MyenergiAccount): Promise<Zappi> {
  const { headers } = await get(DIRECTOR, '/cgi-jstatus-Z', account);
  const host = headers.get('x_myenergi-asn') ?? '';
  // The host receives the sign-in, so a name outside myenergi is not accepted.
  if (!/^[\w.-]+\.myenergi\.net$/i.test(host)) throw new Error('myenergi did not name the server of the account');
  const response = await get(host, '/cgi-jstatus-Z', account);
  const status = (await response.json()) as { zappi?: Array<{ sno: number }> };
  const serial = status.zappi?.[0]?.sno;
  if (!serial) throw new Error('The myenergi account has no Zappi');
  return { host, serial: String(serial) };
}

const utcTime = ({ yr, mon, dom, hr = 0, min = 0 }: ZappiMinute) => DateTime.utc(yr, mon, dom, hr, min);

export async function fetchZappiDay(
  account: MyenergiAccount,
  { host, serial }: Zappi,
  day: string,
  timeZone: string,
): Promise<ZappiMinute[]> {
  const start = DateTime.fromISO(day, { zone: timeZone });
  const end = start.plus({ days: 1 });
  const minutes = end.diff(start, 'minutes').minutes;
  const from = start.toUTC().toFormat('yyyy-M-d-H-m');
  const response = await get(host, `/cgi-jday-Z${serial}-${from}-${minutes}`, account);
  const rows = ((await response.json()) as Record<string, ZappiMinute[]>)[`U${serial}`];
  if (!Array.isArray(rows)) throw new Error('myenergi sent a reply without the history of the Zappi');
  // The reply also contains the first minute after the requested period.
  return rows.filter((row) => utcTime(row) < end);
}

export function toZappiHours(minutes: ZappiMinute[], timeZone: string): ZappiHour[] {
  const local = (minute: ZappiMinute) => utcTime(minute).setZone(timeZone).toFormat('yyyy-MM-dd HH:00:00');
  return [...Map.groupBy(minutes, local)].map(([timestamp, rows]) => {
    const kWh = (...fields: Array<'imp' | 'exp' | 'gep' | `h${1 | 2 | 3}${'d' | 'b'}`>) =>
      rows.reduce((sum, row) => sum + fields.reduce((total, field) => total + (row[field] ?? 0), 0), 0) /
      JOULES_PER_KWH;
    return {
      timestamp,
      charge_green: kWh('h1d', 'h2d', 'h3d'),
      charge_boost: kWh('h1b', 'h2b', 'h3b'),
      grid_import: kWh('imp'),
      grid_export: kWh('exp'),
      solar: kWh('gep'),
    };
  });
}
