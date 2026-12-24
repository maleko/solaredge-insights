import { defineConfig } from '@adonisjs/core/app';
import { indexEntities } from '@adonisjs/core/generators';

export default defineConfig({
  commands: [() => import('@adonisjs/core/commands'), () => import('@adonisjs/lucid/commands')],

  providers: [
    () => import('@adonisjs/core/providers/app_provider'),
    {
      file: () => import('@adonisjs/core/providers/repl_provider'),
      environment: ['repl', 'test'],
    },
    () => import('@adonisjs/core/providers/vinejs_provider'),
    () => import('@adonisjs/lucid/database_provider'),
    () => import('#providers/temporal_provider'),
  ],

  preloads: [() => import('#start/routes'), () => import('#start/kernel')],

  metaFiles: [{ pattern: 'resources/**/*', reloadServer: false }],

  tests: {
    suites: [
      { files: ['tests/unit/**/*.test.{ts,js}'], name: 'unit', timeout: 5000 },
      { files: ['tests/functional/**/*.test.{ts,js}'], name: 'functional', timeout: 10000 },
      { files: ['tests/workflows/**/*.test.{ts,js}'], name: 'workflows', timeout: 60000 },
    ],
    forceExit: false,
  },

  hooks: {
    init: [indexEntities()],
  },
});
