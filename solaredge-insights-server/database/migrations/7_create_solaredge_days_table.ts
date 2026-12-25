import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'solaredge_days';

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id');
      table.string('site_id').notNullable();
      table.string('day').notNullable();
      table.double('production').nullable();
      table.double('feed_in').nullable();
      table.double('purchased').nullable();
      table.string('retrieved_on').notNullable();
      table.unique(['site_id', 'day']);
    });
  }

  async down() {
    this.schema.dropTable(this.tableName);
  }
}
