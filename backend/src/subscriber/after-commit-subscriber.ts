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
 * This is the module page of the after-commit subscriber.
 *
 * @module internal/subscribers
 */

import {
  EntityManager,
  EntitySubscriberInterface,
  EventSubscriber,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
  TransactionStartEvent,
} from 'typeorm';
import { getConfiguredLogger } from '../helpers/logging';

type Work = () => unknown;

/**
 * Per query runner, one frame of deferred work for each open transaction level:
 * the outer transaction and every savepoint inside it.
 */
const frames = new WeakMap<QueryRunner, Work[][]>();

/**
 * Runs work registered with {@link afterCommit} once the outermost transaction commits.
 *
 * A committed savepoint hands its work to the enclosing level. A rolled back level,
 * savepoint or outer transaction, drops its work, so nothing runs for changes that never
 * became visible.
 */
@EventSubscriber()
export default class AfterCommitSubscriber implements EntitySubscriberInterface {
  afterTransactionStart({ queryRunner }: TransactionStartEvent): void {
    const stack = frames.get(queryRunner) ?? [];
    stack.push([]);
    frames.set(queryRunner, stack);
  }

  afterTransactionCommit({ queryRunner }: TransactionCommitEvent): void {
    const stack = frames.get(queryRunner);
    const frame = stack?.pop();
    if (!stack || !frame) return;

    if (stack.length > 0) {
      stack[stack.length - 1].push(...frame);
      return;
    }

    frames.delete(queryRunner);
    // Not awaited: the commit has happened, and a failure here must not reach its caller.
    for (const work of frame) {
      Promise.resolve().then(work).catch((error) => getConfiguredLogger('AfterCommit').error('after_commit.failed', error));
    }
  }

  afterTransactionRollback({ queryRunner }: TransactionRollbackEvent): void {
    const stack = frames.get(queryRunner);
    stack?.pop();
    if (stack?.length === 0) frames.delete(queryRunner);
  }
}

/**
 * Run `work` once the changes made through `manager` are committed.
 *
 * Inside a transaction the work is deferred until the outermost transaction commits, and
 * dropped if the level it was registered in rolls back. Deferred work runs in the
 * background; a failure is logged, never thrown. Outside a transaction nothing is pending,
 * so the work runs right away and a failure is thrown to the caller.
 * @param manager - The manager the changes were made with.
 * @param work - What to do once those changes are visible to others.
 */
export async function afterCommit(manager: EntityManager, work: Work): Promise<void> {
  const { queryRunner } = manager;
  const stack = queryRunner?.isTransactionActive ? frames.get(queryRunner) : undefined;
  if (!stack || stack.length === 0) {
    await work();
    return;
  }
  stack[stack.length - 1].push(work);
}
