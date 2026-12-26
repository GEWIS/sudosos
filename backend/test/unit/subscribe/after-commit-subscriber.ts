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

import { DataSource } from 'typeorm';
import { expect } from 'chai';
import sinon from 'sinon';
import Database from '../../../src/database/database';
import { afterCommit } from '../../../src/subscriber/after-commit-subscriber';
import { finishTestDB } from '../../helpers/test-helpers';

/** Deferred work runs on a later microtask; let it. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('afterCommit', () => {
  let connection: DataSource;

  beforeAll(async () => {
    connection = await Database.initialize();
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  it('runs work right away outside a transaction', async () => {
    const work = sinon.stub();
    await afterCommit(connection.manager, work);
    expect(work).to.have.been.calledOnce;
  });

  it('throws a failure of undeferred work to the caller', async () => {
    const error = new Error('work failed');
    await expect(afterCommit(connection.manager, () => { throw error; })).to.be.rejectedWith(error);
  });

  it('defers work until the transaction commits', async () => {
    const work = sinon.stub();
    await connection.manager.transaction(async (manager) => {
      await afterCommit(manager, work);
      await settle();
      expect(work).not.to.have.been.called;
    });
    await settle();
    expect(work).to.have.been.calledOnce;
  });

  it('drops work when the transaction rolls back', async () => {
    const work = sinon.stub();
    await expect(connection.manager.transaction(async (manager) => {
      await afterCommit(manager, work);
      throw new Error('rollback');
    })).to.be.rejectedWith('rollback');
    await settle();
    expect(work).not.to.have.been.called;
  });

  it('runs work of a committed savepoint only when the outer transaction commits', async () => {
    const work = sinon.stub();
    await connection.manager.transaction(async (manager) => {
      await manager.transaction((inner) => afterCommit(inner, work));
      await settle();
      expect(work).not.to.have.been.called;
    });
    await settle();
    expect(work).to.have.been.calledOnce;
  });

  it('drops only the work of a rolled back savepoint', async () => {
    const kept = sinon.stub();
    const dropped = sinon.stub();
    await connection.manager.transaction(async (manager) => {
      await afterCommit(manager, kept);
      await expect(manager.transaction(async (inner) => {
        await afterCommit(inner, dropped);
        throw new Error('rollback savepoint');
      })).to.be.rejectedWith('rollback savepoint');
    });
    await settle();
    expect(kept).to.have.been.calledOnce;
    expect(dropped).not.to.have.been.called;
  });

  it('does not let a failure of deferred work reach the committer', async () => {
    await connection.manager.transaction(async (manager) => {
      await afterCommit(manager, () => { throw new Error('work failed'); });
    });
    await settle();
  });
});
