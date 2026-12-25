import { Env } from '@adonisjs/core/env';
import { IANAZone } from 'luxon';

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),
  APP_KEY: Env.schema.secret(),

  DB_PATH: Env.schema.string(),

  TEMPORAL_ADDRESS: Env.schema.string.optional(),
  TEMPORAL_NAMESPACE: Env.schema.string.optional(),

  BASE_SOLAREDGE_URL: Env.schema.string({ format: 'url', tld: false }),
  SITE_ID: Env.schema.string(),
  SOLAREDGE_CLIENT_ID: Env.schema.string(),
  SOLAREDGE_CLIENT_SECRET: Env.schema.secret(),
  SITE_TIMEZONE: (name, value) => {
    if (!value || !IANAZone.isValidZone(value)) {
      throw new Error(`${name} must be an IANA time zone such as Australia/Melbourne`);
    }
    return value;
  },
  MYENERGI_HUB_SERIAL: Env.schema.string.optional(),
  MYENERGI_API_KEY: Env.schema.secret.optional(),
  SYSTEM_COST_IN_DOLLARS: Env.schema.number.optional(),
  PETROL_FILE: Env.schema.string.optional(),
});
