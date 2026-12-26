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

import { expect } from 'chai';
import { DataSource, QueryRunner } from 'typeorm';
import Database from '../../src/database/database';
import { StripeDepositIdempotencyKey1798000000000 } from '../../src/migrations/1798000000000-stripe-deposit-idempotency-key';
import User, { UserType } from '../../src/entity/user/user';
import StripePaymentIntent from '../../src/entity/stripe/stripe-payment-intent';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Stripe deposit idempotency key migration', () => {
  const migration = new StripeDepositIdempotencyKey1798000000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('stripe_deposit', 'idempotencyKey'))) {
      await migration.up(runner);
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('keeps existing deposits and makes keys unique per recipient', async () => {
    const [user, other] = await User.save([
      { firstName: 'Deposit', type: UserType.LOCAL_USER, active: true },
      { firstName: 'Other', type: UserType.LOCAL_USER, active: true },
    ] as User[]);
    let sequence = 0;
    const insert = async (toId: number, key?: string) => {
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_migration_${sequence++}`, amount: DineroTransformer.Instance.from(1000), paymentIntentStatuses: [],
      });
      const columns = key === undefined ? '' : ', idempotencyKey';
      const values = key === undefined ? [toId, intent.id] : [toId, intent.id, key];
      await runner.query(
        `INSERT INTO stripe_deposit (toId, stripePaymentIntentId${columns}, version) VALUES (?, ?${key === undefined ? '' : ', ?'}, 1)`,
        values,
      );
    };

    await migration.down(runner);
    expect(await runner.hasColumn('stripe_deposit', 'idempotencyKey')).to.be.false;
    await insert(user.id);

    await migration.up(runner);
    const rows = await runner.query('SELECT idempotencyKey FROM stripe_deposit WHERE toId = ?', [user.id]);
    expect(rows).to.deep.equal([{ idempotencyKey: null }]);

    await insert(user.id);
    await insert(user.id, 'key');
    await insert(other.id, 'key');
    let duplicate: unknown;
    try {
      await insert(user.id, 'key');
    } catch (error) {
      duplicate = error;
    }
    expect(duplicate, 'a repeated key for one recipient is rejected').to.be.instanceOf(Error);
  });
});
