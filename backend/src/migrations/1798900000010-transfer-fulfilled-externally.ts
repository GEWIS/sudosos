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
 * Adds `transfer.fulfilledExternally`, which tells the credit of a payment request that was
 * marked as paid by hand apart from one that Stripe paid. Until now only the description did,
 * so existing credits are recognised by the fixed start of theirs.
 */
export class TransferFulfilledExternally1798900000010 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Native ADD COLUMN preserves the ledger and all incoming foreign keys on SQLite.
    await queryRunner.query('ALTER TABLE transfer ADD COLUMN fulfilledExternally boolean NOT NULL DEFAULT 0');
    await queryRunner.query(`UPDATE transfer SET fulfilledExternally = 1, updatedAt = updatedAt
      WHERE paymentRequestId IS NOT NULL
      AND description LIKE CONCAT('PaymentRequest ', paymentRequestId, ' fulfilled externally by %')`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE transfer DROP COLUMN fulfilledExternally');
  }
}
