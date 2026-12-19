/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `idempotencyKey` to `stripe_deposit`, unique per recipient, so a repeated
 * `POST /stripe/deposit` with the same `Idempotency-Key` header returns the same deposit.
 * Existing deposits keep `NULL`, which the unique index allows any number of times.
 */
export class StripeDepositIdempotencyKey1798000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Plain ADD COLUMN; TypeORM's addColumn rebuilds the table on SQLite.
    // Lead with idempotencyKey so InnoDB does not bind FK(toId) to this index and block down().
    await queryRunner.query('ALTER TABLE stripe_deposit ADD COLUMN idempotencyKey varchar(255) NULL');
    await queryRunner.query('CREATE UNIQUE INDEX IDX_stripe_deposit_to_idempotencyKey ON stripe_deposit (idempotencyKey, toId)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.dataSource.options.type === 'better-sqlite3') {
      await queryRunner.query('DROP INDEX IDX_stripe_deposit_to_idempotencyKey');
    } else {
      await queryRunner.query('DROP INDEX IDX_stripe_deposit_to_idempotencyKey ON stripe_deposit');
    }
    await queryRunner.query('ALTER TABLE stripe_deposit DROP COLUMN idempotencyKey');
  }
}
