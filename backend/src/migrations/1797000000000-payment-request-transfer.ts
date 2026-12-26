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

export class PaymentRequestTransfer1797000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const sqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    if (sqlite) {
      // Native ADD COLUMN preserves the ledger and all incoming foreign keys.
      await queryRunner.query('ALTER TABLE transfer ADD COLUMN paymentRequestId varchar(36) REFERENCES payment_request(id) ON DELETE RESTRICT ON UPDATE NO ACTION');
      await queryRunner.query('CREATE INDEX IDX_transfer_paymentRequestId ON transfer(paymentRequestId)');
    } else {
      await queryRunner.query(`ALTER TABLE transfer
        ADD COLUMN paymentRequestId varchar(36) NULL,
        ADD INDEX IDX_transfer_paymentRequestId (paymentRequestId),
        ADD CONSTRAINT FK_transfer_paymentRequest FOREIGN KEY (paymentRequestId) REFERENCES payment_request(id) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    // One credit per successful intent, or one externally marked credit per request.
    // Prefer the old deposit FK where it exists. For description-based matches,
    // verify the beneficiary, amount and audit reference, and skip duplicate candidates.
    const matches = `
      SELECT MIN(credit.id) AS transferId, req.id AS requestId
      FROM payment_request_attempt attempt
      JOIN payment_request req ON req.id = attempt.paymentRequestUuid
      JOIN stripe_payment_intent intent ON intent.id = attempt.paymentIntentId
      JOIN stripe_payment_intent_status success ON success.stripePaymentIntentId = intent.id AND success.state = 3
      LEFT JOIN stripe_deposit deposit ON deposit.stripePaymentIntentId = intent.id
      JOIN transfer credit ON credit.toId = req.forId AND credit.fromId IS NULL AND credit.amountInclVat = intent.amount
        AND (credit.id = deposit.transferId OR (deposit.id IS NULL AND HEX(credit.description) = HEX(intent.stripeId)))
      GROUP BY req.id, intent.id HAVING COUNT(*) = 1

      UNION ALL

      SELECT MIN(credit.id) AS transferId, req.id AS requestId
      FROM transfer credit
      JOIN payment_request req ON req.id = SUBSTR(credit.description, LENGTH('PaymentRequest ') + 1, 36)
      WHERE credit.fromId IS NULL AND credit.toId = req.forId AND credit.amountInclVat = req.amount
        AND req.paidAt IS NOT NULL AND req.fulfilledById IS NOT NULL
        AND INSTR(HEX(credit.description), HEX(CONCAT('PaymentRequest ', req.id, ' fulfilled externally by ', req.fulfilledById, ': '))) = 1
      GROUP BY req.id HAVING COUNT(*) = 1`;

    // MariaDB normally changes updatedAt on UPDATE. Preserve the original ledger timestamps.
    if (sqlite) {
      await queryRunner.query(`UPDATE transfer SET paymentRequestId = matched.requestId
        FROM (${matches}) matched WHERE transfer.id = matched.transferId`);
    } else {
      await queryRunner.query(`UPDATE transfer credit JOIN (${matches}) matched ON credit.id = matched.transferId
        SET credit.paymentRequestId = matched.requestId, credit.updatedAt = credit.updatedAt`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.dataSource.options.type === 'better-sqlite3') {
      await queryRunner.query('DROP INDEX IDX_transfer_paymentRequestId');
      await queryRunner.query('ALTER TABLE transfer DROP COLUMN paymentRequestId');
    } else {
      await queryRunner.query(`ALTER TABLE transfer DROP FOREIGN KEY FK_transfer_paymentRequest,
        DROP INDEX IDX_transfer_paymentRequestId, DROP COLUMN paymentRequestId`);
    }
  }
}
