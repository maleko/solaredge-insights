import type { SchemaRules } from '@adonisjs/lucid/types/schema_generator';

export default {
  tables: {
    electric_rates: {
      columns: {
        schedule: {
          tsType: 'Schedule',
          imports: [{ source: '#lib/rates', typeImports: ['Schedule'] }],
          decorator: '@column({ prepare: (value) => JSON.stringify(value), consume: (value) => JSON.parse(value) })',
        },
      },
    },
  },
} satisfies SchemaRules;
