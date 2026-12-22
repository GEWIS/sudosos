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
import {
  PayoutRequestStatusChangedBy1798900000004,
} from '../../src/migrations/1798900000004-payout-request-status-changed-by';
import AuditLogEntry, {
  AuditAction, AuditEntityType, SystemActor,
} from '../../src/entity/audit/audit-log-entry';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import PayoutRequestStatus, { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import User, { UserType } from '../../src/entity/user/user';
import { PayoutRequestSeeder } from '../seed';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Payout request status changed by migration', () => {
  const migration = new PayoutRequestStatusChangedBy1798900000004();
  const updatedAt = new Date('2021-01-30T12:00:00.000Z');
  const { CREATED, APPROVED, DENIED, CANCELLED } = PayoutRequestState;
  let db: DataSource;
  let runner: QueryRunner;

  const runMigration = async (step: () => Promise<void>) => {
    await runner.beforeMigration();
    try {
      await step();
    } finally {
      await runner.afterMigration();
    }
  };

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!await runner.hasColumn('payout_request_status', 'changedById')) {
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    await finishTestDB(db);
  });

  const createUser = async (firstName: string): Promise<User> => User.save({
    firstName, type: UserType.MEMBER, active: true,
  } as User);
  const addStatus = async (payoutRequest: PayoutRequest, state: PayoutRequestState) => {
    await PayoutRequestStatus.save({ payoutRequest, state, updatedAt } as PayoutRequestStatus);
  };
  const log = async (
    entityId: number, actor: User | null, after?: PayoutRequestState, entityType = AuditEntityType.PAYOUT_REQUEST,
  ) => {
    await AuditLogEntry.insert({
      actor,
      actorName: actor?.firstName ?? 'GEWISDB sync',
      systemActor: actor ? null : SystemActor.GEWISDB_SYNC,
      entityType,
      entityId: String(entityId),
      action: after ? AuditAction.PAYOUT_REQUEST_UPDATE_STATUS : AuditAction.PAYOUT_REQUEST_CREATE,
      changes: after ? { state: { before: CREATED, after } } : { forId: 1 },
    });
  };
  const actorsOf = async (payoutRequest: PayoutRequest) => {
    const statuses = await PayoutRequestStatus.find({
      where: { payoutRequest: { id: payoutRequest.id } }, relations: { changedBy: true },
    });
    return Object.fromEntries(statuses.map((s) => [s.state, s.changedBy?.id ?? null]));
  };

  it('fills in who set each status from the audit log and the approver', async () => {
    const requester = await createUser('Requester');
    const treasurer = await createUser('Treasurer');
    const other = await createUser('Other');
    const seeder = new PayoutRequestSeeder();

    const denied = await seeder.init(requester);
    await addStatus(denied, DENIED);
    await log(denied.id, requester);
    await log(denied.id, treasurer, DENIED);
    // The id of another kind of object can be the same.
    await log(denied.id, other, DENIED, AuditEntityType.INVOICE);

    const cancelledBySystem = await seeder.init(requester);
    await addStatus(cancelledBySystem, CANCELLED);
    await log(cancelledBySystem.id, treasurer);
    await log(cancelledBySystem.id, null, CANCELLED);

    const approvedBeforeAuditLog = await seeder.init(requester, 1000, treasurer);

    await runMigration(() => migration.down(runner));
    expect(await runner.hasColumn('payout_request_status', 'changedById')).to.be.false;
    await runMigration(() => migration.up(runner));

    expect(await actorsOf(denied)).to.deep.equal({ [CREATED]: requester.id, [DENIED]: treasurer.id });
    expect(await actorsOf(cancelledBySystem)).to.deep.equal({ [CREATED]: treasurer.id, [CANCELLED]: null });
    expect(await actorsOf(approvedBeforeAuditLog)).to.deep.equal({ [CREATED]: null, [APPROVED]: treasurer.id });

    const deniedStatus = await PayoutRequestStatus.findOneByOrFail({ payoutRequest: { id: denied.id }, state: DENIED });
    expect(deniedStatus.updatedAt).to.deep.equal(updatedAt);
  });
});
