import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'bills';

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id');
      table.string('retailer').notNullable();
      table.string('start_date').notNullable();
      table.string('end_date').notNullable();
      table.double('amount_in_dollars').nullable();
      table.double('grid_import_in_kwh').nullable();
      table.double('feed_in_in_kwh').nullable();
      table.string('note').nullable();
    });
  }

  async down() {
    this.schema.dropTable(this.tableName);
  }
}
