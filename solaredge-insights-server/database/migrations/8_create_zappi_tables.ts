import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('zappi_days', (table) => {
      table.increments('id');
      table.string('day').notNullable().unique();
      table.integer('minutes').notNullable();
      table.binary('raw_minutes').notNullable();
      table.string('retrieved_on').notNullable();
    });

    this.schema.createTable('zappi_hours', (table) => {
      table.increments('id');
      table.string('timestamp').notNullable().unique();
      table.string('day').notNullable().index();
      table.double('charge_green').notNullable();
      table.double('charge_boost').notNullable();
      table.double('grid_import').notNullable();
      table.double('grid_export').notNullable();
      table.double('solar').notNullable();
    });
  }

  async down() {
    this.schema.dropTable('zappi_hours');
    this.schema.dropTable('zappi_days');
  }
}
