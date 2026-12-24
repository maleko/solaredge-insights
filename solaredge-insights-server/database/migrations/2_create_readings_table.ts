import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'readings';

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id');
      table.string('site_id').notNullable();
      table.string('meter_type').notNullable();
      table.string('timestamp').notNullable();
      table.string('day').notNullable();
      table.double('value').nullable();
      table.string('retrieved_on').notNullable();
      table.unique(['site_id', 'meter_type', 'timestamp']);
      table.index(['site_id', 'day']);
    });
  }

  async down() {
    this.schema.dropTable(this.tableName);
  }
}
