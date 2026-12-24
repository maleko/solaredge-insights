import { builtinModules } from 'node:module';
import { configApp } from '@adonisjs/eslint-config';

export default configApp(
  { ignores: ['database/schema.ts', 'build/', '.adonisjs/'] },
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // An activity, workflow or client call that is not awaited loses its error.
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  { files: ['bin/*.ts'], rules: { '@typescript-eslint/no-floating-promises': 'off' } },
  { files: ['tests/**/*.ts'], rules: { '@unicorn/no-await-expression-member': 'off' } },
  {
    files: ['src/temporal/workflows/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: builtinModules.flatMap((name) => [name, `node:${name}`]),
          patterns: ['@adonisjs/*', '#*'],
        },
      ],
    },
  },
);
