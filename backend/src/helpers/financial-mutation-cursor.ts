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

/**
 * Cursor pagination for the combined financial mutation history.
 *
 * The history is ordered by `createdAt` descending, then transfers before transactions,
 * then `id` descending. A cursor names the last mutation of a page; the next page holds
 * the mutations that sort after it.
 *
 * @module helpers
 */

import { EntityManager } from 'typeorm';
import Transaction from '../entity/transactions/transaction';
import Transfer from '../entity/transactions/transfer';

export type FinancialMutationType = 'transaction' | 'transfer';

export interface FinancialMutationCursor {
  type: FinancialMutationType;
  id: number;
}

export class UnknownFinancialMutationCursorError extends Error {
  constructor() {
    super('Unknown cursor.');
  }
}

const CURSOR_PATTERN = /^(transaction|transfer):([1-9]\d*)$/;
const MAX_CURSOR_ID = 0x7fffffff;

export function encodeFinancialMutationCursor(cursor: FinancialMutationCursor): string {
  return Buffer.from(`${cursor.type}:${cursor.id}`).toString('base64url');
}

/**
 * @throws {Error} if the input is not a cursor produced by {@link encodeFinancialMutationCursor}
 */
export function decodeFinancialMutationCursor(input: unknown): FinancialMutationCursor {
  if (typeof input !== 'string') throw new Error('Invalid cursor.');
  const match = CURSOR_PATTERN.exec(Buffer.from(input, 'base64url').toString('utf8'));
  if (!match) throw new Error('Invalid cursor.');
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id) || id > MAX_CURSOR_ID) throw new Error('Invalid cursor.');
  const parsed: FinancialMutationCursor = { type: match[1] as FinancialMutationType, id };
  if (encodeFinancialMutationCursor(parsed) !== input) throw new Error('Invalid cursor.');
  return parsed;
}

const entityOf = (type: FinancialMutationType) => (type === 'transfer' ? Transfer : Transaction);

export async function financialMutationCursorExists(
  manager: EntityManager, cursor: FinancialMutationCursor, userId: number,
): Promise<boolean> {
  if (cursor.type === 'transfer') {
    return manager.exists(Transfer, {
      where: [
        { id: cursor.id, fromId: userId },
        { id: cursor.id, toId: userId },
      ],
      withDeleted: true,
    });
  }
  return manager.createQueryBuilder(Transaction, 'transaction')
    .withDeleted()
    .leftJoin('transaction.subTransactions', 'subTransaction')
    .where('transaction.id = :id', { id: cursor.id })
    .andWhere('(transaction.fromId = :userId OR subTransaction.toId = :userId)', { userId })
    .getExists();
}

/**
 * Which rows of `table` follow the cursor:
 * those created before the cursor row, plus on equal `createdAt`
 * all of them (`'all'`), none of them (`'none'`) or those with a lower id (a number).
 *
 * `createdAtSql` selects the cursor row's `createdAt` in SQL: the column keeps microseconds
 * that a JavaScript Date would drop, so comparing against a Date could skip rows.
 */
export interface FinancialMutationKeyset {
  createdAtSql: string;
  params: { mutationCursorId: number };
  tie: 'all' | 'none' | number;
}

export function financialMutationKeyset(
  manager: EntityManager, table: FinancialMutationType, cursor: FinancialMutationCursor,
): FinancialMutationKeyset {
  const createdAtSql = manager.createQueryBuilder(entityOf(cursor.type), 'mutationCursor')
    .withDeleted()
    .select('mutationCursor.createdAt')
    .where('mutationCursor.id = :mutationCursorId')
    .getQuery();

  let tie: FinancialMutationKeyset['tie'];
  if (cursor.type === table) tie = cursor.id;
  else tie = cursor.type === 'transfer' ? 'all' : 'none';

  return { createdAtSql, params: { mutationCursorId: cursor.id }, tie };
}
