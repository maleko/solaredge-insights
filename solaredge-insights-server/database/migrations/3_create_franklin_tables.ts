import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('franklin_power_samples', (table) => {
      table.increments('id');
      table.string('timestamp').notNullable().unique();
      table.string('day').notNullable().index();
      table.double('solar').notNullable();
      table.double('grid').notNullable();
      table.double('battery_discharge').notNullable();
      table.double('battery_charge').notNullable();
      table.double('generator').notNullable();
      table.double('v2l').notNullable();
      table.double('home').notNullable();
      table.double('grid_import').notNullable();
      table.double('grid_export').notNullable();
      table.double('battery_soc').notNullable();
      table.double('kwh_total').notNullable();
      table.double('run_status').notNullable();
    });

    this.schema.createTable('franklin_days', (table) => {
      table.increments('id');
      table.string('day').notNullable().unique();
      table.double('solar').nullable();
      table.double('generator').nullable();
      table.double('grid_import').nullable();
      table.double('grid_export').nullable();
      table.double('battery_charge').nullable();
      table.double('battery_discharge').nullable();
      table.double('home').nullable();
      table.double('v2l_export').nullable();
      table.double('v2l_import').nullable();
      table.text('raw_power').notNullable();
      table.text('raw_totals').notNullable();
    });
  }

  async down() {
    this.schema.dropTable('franklin_days');
    this.schema.dropTable('franklin_power_samples');
  }
}
