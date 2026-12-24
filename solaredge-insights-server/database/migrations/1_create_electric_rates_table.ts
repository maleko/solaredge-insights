import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'electric_rates';

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id');
      table.string('retailer').notNullable();
      table.string('start_date').notNullable();
      table.string('end_date').notNullable();
      table.double('peak_cost_in_dollars').notNullable();
      table.double('shoulder_cost_in_dollars').notNullable();
      table.double('off_peak_cost_in_dollars').notNullable();
      table.double('feed_in_cost_in_dollars').notNullable();
      table.text('schedule').notNullable();
    });
  }

  async down() {
    this.schema.dropTable(this.tableName);
  }
}
