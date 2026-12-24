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
import { PaymentRequestTransfer1797000000000 } from '../../src/migrations/1797000000000-payment-request-transfer';
import {
  TransferFulfilledExternally1798900000010,
} from '../../src/migrations/1798900000010-transfer-fulfilled-externally';
import User, { UserType } from '../../src/entity/user/user';
import PaymentRequestService from '../../src/service/payment-request-service';
import TransferService from '../../src/service/transfer-service';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Payment request transfer migration', () => {
  const migration = new PaymentRequestTransfer1797000000000();
  const externalMigration = new TransferFulfilledExternally1798900000010();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
    // CI uses either a migrated schema or a synchronized one with a generated FK name.
    const table = await runner.getTable('transfer');
    const fk = table!.foreignKeys.find((key) => key.columnNames.includes('paymentRequestId'))!;
    await runner.dropForeignKey('transfer', fk);
    await runner.dropIndex('transfer', 'IDX_transfer_paymentRequestId');
    await runner.dropColumn('transfer', 'paymentRequestId');
    await runner.dropColumn('transfer', 'fulfilledExternally');
  });

  afterAll(async () => {
    if (!await runner.hasColumn('transfer', 'paymentRequestId')) await migration.up(runner);
    if (!await runner.hasColumn('transfer', 'fulfilledExternally')) await externalMigration.up(runner);
    await runner.release();
    await finishTestDB(db);
  });

  it('links unambiguous historical credits and preserves the ledger on upgrade and rollback', async () => {
    const member = await User.save({ firstName: 'Member', type: UserType.MEMBER, active: true });
    const request = await new PaymentRequestService().createPaymentRequest({
      for: member, createdBy: member, amount: DineroTransformer.Instance.from(700),
      expiresAt: new Date(Date.now() + 86400000),
    });
    await runner.query('UPDATE payment_request SET paidAt = CURRENT_TIMESTAMP, fulfilledById = ? WHERE id = ?', [member.id, request.id]);

    for (const id of [1, 2, 3]) {
      await runner.query('INSERT INTO stripe_payment_intent (id, stripeId, amount, version) VALUES (?, ?, 700, 1)', [id, `pi_test_${id}`]);
      await runner.query('INSERT INTO payment_request_attempt (paymentRequestUuid, paymentIntentId, version) VALUES (?, ?, 1)', [request.id, id]);
      await runner.query('INSERT INTO stripe_payment_intent_status (stripePaymentIntentId, state, version) VALUES (?, 3, 1)', [id]);
    }

    const descriptions = [
      'pi_test_1', 'legacy deposit credit', `PaymentRequest ${request.id} fulfilled externally by ${member.id}: bank`,
      'pi_test_3', 'pi_test_3', 'manual credit',
    ];
    for (const [index, description] of descriptions.entries()) {
      await runner.query('INSERT INTO transfer (id, toId, amountInclVat, description, version) VALUES (?, ?, 700, ?, 1)', [index + 1, member.id, description]);
    }
    await runner.query('INSERT INTO stripe_deposit (stripePaymentIntentId, transferId, toId, version) VALUES (2, 2, ?, 1)', [member.id]);
    const readLedger = () => runner.query('SELECT id, toId, amountInclVat, description, updatedAt FROM transfer ORDER BY id');
    const before = await readLedger();

    await migration.up(runner);

    const rows = await runner.query('SELECT paymentRequestId FROM transfer ORDER BY id');
    expect(rows.map((row: { paymentRequestId: string | null }) => row.paymentRequestId))
      .to.deep.equal([request.id, request.id, request.id, null, null, null]);
    expect(await readLedger()).to.deep.equal(before);

    await externalMigration.up(runner);
    const external = await runner.query('SELECT id FROM transfer WHERE fulfilledExternally = 1');
    expect(external).to.deep.equal([{ id: 3 }]);
    expect(await readLedger()).to.deep.equal(before);
    const summary = await new TransferService().getTransferSummary({ toId: member.id });
    expect(summary.total.count).to.equal(6);
    expect(summary.paymentRequests.count).to.equal(2);
    expect(summary.externalPaymentRequests.count).to.equal(1);
    expect(summary.deposits.count).to.equal(0);
    expect(summary.manualCreations.count).to.equal(3);

    await externalMigration.down(runner);
    expect(await runner.hasColumn('transfer', 'fulfilledExternally')).to.be.false;
    expect(await readLedger()).to.deep.equal(before);
    await migration.down(runner);
    expect(await runner.hasColumn('transfer', 'paymentRequestId')).to.be.false;
    expect(await readLedger()).to.deep.equal(before);
    expect(await runner.query('SELECT transferId FROM stripe_deposit')).to.deep.equal([{ transferId: 2 }]);
  });
});
