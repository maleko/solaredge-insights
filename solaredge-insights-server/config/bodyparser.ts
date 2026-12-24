import { defineConfig } from '@adonisjs/core/bodyparser';

// The API has no authentication, so it accepts only JSON: a browser cannot send JSON cross-origin without a preflight.
export default defineConfig({
  allowedMethods: ['POST'],
  form: { types: [] },
  json: { types: ['application/json'] },
  multipart: { types: [] },
});
