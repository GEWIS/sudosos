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
import VatGroup from '../../../src/entity/vat-group';
import User from '../../../src/entity/user/user';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { VatGroupRequest } from '../../../src/controller/request/vat-group-request';
import Database from '../../../src/database/database';
import VatGroupService from '../../../src/service/vat-group-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { UserFactory } from '../../helpers/user-factory';
import { VatGroupSeeder } from '../../seed';

describe('VatGroupService', () => {
  let ctx: {
    connection: DataSource,
    actor: User,
    vatGroups: VatGroup[],
    validVatCreateReq: VatGroupRequest,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const actor = await (await UserFactory()).get();
    const vatGroups = await new VatGroupSeeder().seed();
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    const validVatCreateReq: VatGroupRequest = {
      name: 'Extreem hoog tarief',
      percentage: 39,
      deleted: false,
      hidden: false,
    };

    ctx = {
      connection,
      actor,
      vatGroups,
      validVatCreateReq,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('Get VAT groups', () => {
    it('should return all VAT groups', async () => {
      const [records, count] = await new VatGroupService().getVatGroups({});

      expect(records.length).to.equal(ctx.vatGroups.length);
      expect(count).to.equal(ctx.vatGroups.length);
    });
    it('should adhere to pagination', async () => {
      const take = 3;
      const skip = 2;
      const [records, count] = await new VatGroupService().getVatGroups({}, {
        take,
        skip,
      });

      expect(records.length).to.equal(Math.min(ctx.vatGroups.length - skip, take));
      expect(count).to.equal(ctx.vatGroups.length);
    });
    it('should filter on id', async () => {
      const vatGroupId = ctx.vatGroups[0].id;
      const [records] = await new VatGroupService().getVatGroups({ vatGroupId });

      expect(records.length).to.equal(1);
      expect(records[0].id).to.equal(vatGroupId);
    });
    it('should filter on name', async () => {
      const { name } = ctx.vatGroups[0];
      const [records] = await new VatGroupService().getVatGroups({ name });
      records.map((r) => expect(r.name).to.equal(name));
    });
    it('should filter on percentage', async () => {
      const { percentage } = ctx.vatGroups[1];
      const [records] = await new VatGroupService().getVatGroups({ percentage });
      records.map((r) => expect(r.percentage).to.equal(percentage));
    });
    it('should filter on deleted', async () => {
      const deleted = false;
      const [records] = await new VatGroupService().getVatGroups({ deleted });
      records.map((r) => expect(r.deleted).to.equal(deleted));
    });
  });

  describe('create VAT groups', () => {
    it('should correctly create a VAT group', async () => {
      const lengthBefore = await VatGroup.count();

      const vatGroup = await new VatGroupService().createVatGroup(ctx.validVatCreateReq, ctx.actor);

      expect(vatGroup.name).to.equal(ctx.validVatCreateReq.name);
      expect(vatGroup.deleted).to.equal(ctx.validVatCreateReq.deleted);
      expect(vatGroup.hidden).to.equal(ctx.validVatCreateReq.hidden);
      expect(vatGroup.percentage).to.equal(ctx.validVatCreateReq.percentage);

      expect(await VatGroup.count()).to.equal(lengthBefore + 1);
    });
    it('should record the creation in the audit log', async () => {
      const vatGroup = await new VatGroupService().createVatGroup(ctx.validVatCreateReq, ctx.actor);

      const entries = await AuditLogEntry.find({
        where: {
          action: AuditAction.VAT_GROUP_CREATE,
          entityType: AuditEntityType.VAT_GROUP,
          entityId: String(vatGroup.id),
        },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.actor.id);
      expect(entries[0].changes).to.deep.equal({
        name: ctx.validVatCreateReq.name,
        percentage: ctx.validVatCreateReq.percentage,
        hidden: ctx.validVatCreateReq.hidden,
      });
    });
    it('should roll back the creation when the audit entry cannot be written', async () => {
      const lengthBefore = await VatGroup.count();
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        await expect(new VatGroupService().createVatGroup(ctx.validVatCreateReq, ctx.actor))
          .to.eventually.be.rejectedWith('audit failed');
      } finally {
        stub.restore();
      }

      expect(await VatGroup.count()).to.equal(lengthBefore);
    });
  });

  describe('update VAT groups', () => {
    it('should correctly update VAT group', async () => {
      const name = 'NewName';

      const vatGroupOld = ctx.vatGroups[0];
      const vatGroupNew = await new VatGroupService().updateVatGroup(vatGroupOld.id, {
        name,
        deleted: !vatGroupOld.deleted,
        hidden: !vatGroupOld.hidden,
      }, ctx.actor);
      const vatGroup = await VatGroup.findOne({ where: { id: vatGroupOld.id } });

      expect(vatGroup.name).to.equal(name);
      expect(vatGroupNew.name).to.equal(name);
      expect(vatGroup.deleted).to.equal(!vatGroupOld.deleted);
      expect(vatGroupNew.deleted).to.equal(!vatGroupOld.deleted);
      expect(vatGroup.hidden).to.equal(!vatGroupOld.hidden);
      expect(vatGroupNew.hidden).to.equal(!vatGroupOld.hidden);
    });

    it('should return undefined if VAT group does not exist', async () => {
      const id = ctx.vatGroups[ctx.vatGroups.length - 1].id + 1000;

      const entriesBefore = await AuditLogEntry.count();
      const vatGroupNew = await new VatGroupService().updateVatGroup(id, {
        name: 'yeee',
        deleted: false,
        hidden: true,
      }, ctx.actor);

      expect(vatGroupNew).to.be.undefined;
      expect(await AuditLogEntry.count()).to.equal(entriesBefore);
    });

    it('should record only the changed fields of an update', async () => {
      const created = await new VatGroupService().createVatGroup({
        name: 'To audit',
        percentage: 12,
        deleted: false,
        hidden: false,
      }, ctx.actor);

      const updated = await new VatGroupService().updateVatGroup(created.id, {
        name: 'Renamed',
        deleted: false,
        hidden: false,
      }, ctx.actor);
      expect(updated.name).to.equal('Renamed');

      const entries = await AuditLogEntry.find({
        where: {
          action: AuditAction.VAT_GROUP_UPDATE,
          entityType: AuditEntityType.VAT_GROUP,
          entityId: String(created.id),
        },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.actor.id);
      expect(entries[0].changes).to.deep.equal({
        name: { before: 'To audit', after: 'Renamed' },
      });
    });

    it('should record setting deleted to true', async () => {
      const created = await new VatGroupService().createVatGroup({
        name: 'To delete',
        percentage: 12,
        deleted: false,
        hidden: false,
      }, ctx.actor);

      await new VatGroupService().updateVatGroup(created.id, {
        name: 'To delete',
        deleted: true,
        hidden: false,
      }, ctx.actor);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.VAT_GROUP_UPDATE,
          entityType: AuditEntityType.VAT_GROUP,
          entityId: String(created.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.changes).to.deep.equal({
        deleted: { before: false, after: true },
      });
    });

    it('should roll back the update when the audit entry cannot be written', async () => {
      const created = await new VatGroupService().createVatGroup({
        name: 'To keep',
        percentage: 12,
        deleted: false,
        hidden: false,
      }, ctx.actor);
      const entriesBefore = await AuditLogEntry.count({ where: { entityId: String(created.id) } });

      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        await expect(new VatGroupService().updateVatGroup(created.id, {
          name: 'Should not persist',
          deleted: false,
          hidden: false,
        }, ctx.actor)).to.eventually.be.rejectedWith('audit failed');
      } finally {
        stub.restore();
      }

      const stored = await VatGroup.findOne({ where: { id: created.id } });
      expect(stored.name).to.equal('To keep');
      expect(await AuditLogEntry.count({ where: { entityId: String(created.id) } })).to.equal(entriesBefore);
    });
  });
});
