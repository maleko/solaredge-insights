import { BaseSchema } from '@adonisjs/lucid/schema';

const SAMPLE_VALUES = [
  'solar',
  'grid',
  'battery_discharge',
  'battery_charge',
  'generator',
  'v2l',
  'home',
  'grid_import',
  'grid_export',
  'battery_soc',
  'kwh_total',
  'run_status',
];

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('franklin_days', (table) => {
      table.string('retrieved_on').nullable();
    });
    this.schema.alterTable('franklin_power_samples', (table) => {
      for (const column of SAMPLE_VALUES) table.setNullable(column);
    });
  }

  async down() {
    this.schema.alterTable('franklin_power_samples', (table) => {
      for (const column of SAMPLE_VALUES) table.dropNullable(column);
    });
    this.schema.alterTable('franklin_days', (table) => {
      table.dropColumn('retrieved_on');
    });
  }
}
