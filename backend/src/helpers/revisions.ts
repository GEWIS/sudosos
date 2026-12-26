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
 * Shared logic for entities that keep immutable revisions under a base row.
 *
 * @module helpers
 */

import { EntityTarget, ObjectLiteral } from 'typeorm';
import { AppDataSource } from '../database/app-data-source';

/**
 * The revision number to create next for the given base row.
 * @param base - The base row with its current revision.
 */
export function nextRevision(base: { currentRevision: number | null }): number {
  return (base.currentRevision ?? 0) + 1;
}

/**
 * SQL for the current revision of a base row, or the given revision when
 * one is supplied.
 * @param base - The base entity to select the current revision from.
 * @param baseIdColumn - The outer column that refers to the base row id.
 * @param revision - An explicit revision to use instead of the current one.
 */
export function currentRevisionSubQuery(
  base: EntityTarget<ObjectLiteral>,
  baseIdColumn: string,
  revision?: number,
): string {
  if (revision !== undefined) return `${revision}`;
  return AppDataSource.manager
    .createQueryBuilder(base, 'base')
    .select('base.currentRevision')
    .where(`base.id = ${baseIdColumn}`)
    .getSql();
}

export interface ParentBase {
  id: number;
  currentRevision: number | null;
  deletedAt?: Date | null;
}

/**
 * Revise the current, non-deleted parent revisions of a change, once per base
 * row, in the order they were given.
 *
 * The revisions run one at a time because they all write through the same
 * EntityManager and its open transaction.
 * @param parents - The parent revisions to consider.
 * @param baseOf - Looks up the base row of a parent revision.
 * @param revise - Applies the revision to a single parent.
 */
export async function reviseParents<R extends { revision: number }>(
  parents: R[],
  baseOf: (parent: R) => ParentBase | null | undefined,
  revise: (parent: R) => Promise<unknown>,
): Promise<void> {
  const seen = new Set<number>();
  const current: R[] = [];
  for (const parent of parents) {
    const base = baseOf(parent);
    if (!base || base.deletedAt != null || parent.revision !== base.currentRevision) continue;
    if (seen.has(base.id)) continue;
    seen.add(base.id);
    current.push(parent);
  }

  for (const parent of current) {
    await revise(parent);
  }
}
