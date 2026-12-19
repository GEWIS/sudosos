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
import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const MAX_SIGNED_INT32 = 0x7fffffff;
const DESCRIPTION_PATTERN = /^Fine for balance of (.+?) on /;
// Matches an optional sign before or after the euro sign (not both), followed by either
// en-US (`1,234.56` or `1234.56`) or nl-NL (`1.234,56` or `1234,56`) two-decimal digits.
const AMOUNT_PATTERN = /^(?:([-\u2212])[\s\u00a0]*\u20ac|\u20ac[\s\u00a0]*([-\u2212])?)[\s\u00a0]*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})[\s\u00a0]*$/;

/**
 * Reads the balance (in cents) from a fine transfer description such as
 * `Fine for balance of €-12,34 on 1-1-2026.` Handles both the `en-US` format
 * (`-€12.34`) and the `nl-NL` format (`€ -12,34`) that fines were written in.
 *
 * @returns the balance in cents, or `null` if the description does not match.
 */
export function parseFineDescriptionBalance(description: string | null): number | null {
  const match = description?.match(DESCRIPTION_PATTERN);
  if (!match) return null;

  const parsed = match[1].match(AMOUNT_PATTERN);
  if (!parsed) return null;

  const negative = Boolean(parsed[1] || parsed[2]);
  const cents = Number.parseInt(parsed[3].replace(/[.,]/g, ''), 10);
  if (!Number.isSafeInteger(cents) || cents > MAX_SIGNED_INT32) return null;
  if (cents === 0) return 0;

  return negative ? -cents : cents;
}

/**
 * Adds `referenceBalance` to `fine`: the user's balance on the handout's reference date.
 * Until now this value only existed inside the English transfer description, so clients
 * had to parse prose. Existing fines are backfilled from that description; fines whose
 * description does not match keep `NULL`.
 */
export class FineReferenceBalance1797900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn('fine', new TableColumn({
      name: 'referenceBalance',
      type: 'integer',
      isNullable: true,
    }));

    const rows: { id: number, description: string | null }[] = await queryRunner.query(
      'SELECT `fine`.`id` AS `id`, `transfer`.`description` AS `description` '
      + 'FROM `fine` INNER JOIN `transfer` ON `transfer`.`id` = `fine`.`transferId`',
    );
    for (const row of rows) {
      const balance = parseFineDescriptionBalance(row.description);
      if (balance === null) continue;
      await queryRunner.query(
        'UPDATE `fine` SET `referenceBalance` = ?, `updatedAt` = `updatedAt` WHERE `id` = ?',
        [balance, row.id],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('fine', 'referenceBalance');
  }
}
