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
import { nextRevision, ParentBase, reviseParents } from '../../../src/helpers/revisions';

interface ParentRevision {
  id: number;
  revision: number;
  name?: string;
}

describe('revisions helpers', () => {
  describe('nextRevision', () => {
    it('should start at 1 when there is no current revision', () => {
      expect(nextRevision({ currentRevision: null })).to.equal(1);
    });

    it('should increment the current revision', () => {
      expect(nextRevision({ currentRevision: 3 })).to.equal(4);
    });
  });

  describe('reviseParents', () => {
    const base = (id: number, currentRevision: number, deletedAt: Date | null = null): ParentBase => ({
      id,
      currentRevision,
      deletedAt,
    });

    it('should skip deleted, non-current and missing-base parents', async () => {
      const parents: ParentRevision[] = [
        { id: 1, revision: 1 },
        { id: 2, revision: 1 },
        { id: 3, revision: 1 },
        { id: 4, revision: 1 },
      ];
      const bases = new Map<number, ParentBase>([
        [1, base(1, 1)],
        [2, base(2, 1, new Date())],
        [3, base(3, 2)],
      ]);
      const revised: number[] = [];

      await reviseParents(parents, (p) => bases.get(p.id), async (p) => {
        revised.push(p.id);
      });

      expect(revised).to.deep.equal([1]);
    });

    it('should revise a duplicate base only once', async () => {
      const parents: ParentRevision[] = [
        { id: 1, revision: 1, name: 'first' },
        { id: 1, revision: 1, name: 'second' },
        { id: 2, revision: 1, name: 'other' },
      ];
      const bases = new Map<number, ParentBase>([
        [1, base(1, 1)],
        [2, base(2, 1)],
      ]);
      const revised: string[] = [];

      await reviseParents(parents, (p) => bases.get(p.id), async (p) => {
        revised.push(p.name);
      });

      expect(revised).to.deep.equal(['first', 'other']);
    });

    it('should revise parents sequentially in the given order', async () => {
      const parents: ParentRevision[] = [
        { id: 1, revision: 1 },
        { id: 2, revision: 1 },
        { id: 3, revision: 1 },
      ];
      const bases = new Map<number, ParentBase>([
        [1, base(1, 1)],
        [2, base(2, 1)],
        [3, base(3, 1)],
      ]);
      const events: string[] = [];

      await reviseParents(parents, (p) => bases.get(p.id), async (p) => {
        events.push(`start ${p.id}`);
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push(`end ${p.id}`);
      });

      expect(events).to.deep.equal([
        'start 1', 'end 1',
        'start 2', 'end 2',
        'start 3', 'end 3',
      ]);
    });
  });
});
