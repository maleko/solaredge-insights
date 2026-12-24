import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'solaredge_connections';

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id');
      table.string('site_id').notNullable().unique();
      table.text('tokens').notNullable();
    });
  }

  async down() {
    this.schema.dropTable(this.tableName);
  }
}
