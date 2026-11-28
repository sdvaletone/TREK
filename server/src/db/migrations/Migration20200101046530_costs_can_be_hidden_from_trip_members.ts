import { Migration } from '@mikro-orm/migrations';

/**
 * A trip's owner can hide its costs from chosen members. `cost_hidden_user_ids`
 * is a JSON array of the user ids that may not see the Costs of the trip; NULL
 * (every existing trip) means everyone on the trip sees them, as before.
 */
export class Migration20200101046530_costs_can_be_hidden_from_trip_members extends Migration {
  override name = 'Migration20200101046530_costs_can_be_hidden_from_trip_members';

  override up(): void {
    this.addSql('ALTER TABLE trips ADD COLUMN cost_hidden_user_ids TEXT');
  }
}
