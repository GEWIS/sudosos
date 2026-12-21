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
import VatGroup from '../../../src/entity/vat-group';
import { VatGroupRequest } from '../../../src/controller/request/vat-group-request';
import Database from '../../../src/database/database';
import VatGroupService from '../../../src/service/vat-group-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { VatGroupSeeder } from '../../seed';

describe('VatGroupService', () => {
  let ctx: {
    connection: DataSource,
    vatGroups: VatGroup[],
    validVatCreateReq: VatGroupRequest,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const vatGroups = await new VatGroupSeeder().seed();

    const validVatCreateReq: VatGroupRequest = {
      name: 'Extreem hoog tarief',
      percentage: 39,
      deleted: false,
      hidden: false,
    };

    ctx = {
      connection,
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

      const vatGroup = await new VatGroupService().createVatGroup(ctx.validVatCreateReq);

      expect(vatGroup.name).to.equal(ctx.validVatCreateReq.name);
      expect(vatGroup.deleted).to.equal(ctx.validVatCreateReq.deleted);
      expect(vatGroup.hidden).to.equal(ctx.validVatCreateReq.hidden);
      expect(vatGroup.percentage).to.equal(ctx.validVatCreateReq.percentage);

      expect(await VatGroup.count()).to.equal(lengthBefore + 1);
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
      });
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

      const vatGroupNew = await new VatGroupService().updateVatGroup(id, {
        name: 'yeee',
        deleted: false,
        hidden: true,
      });

      expect(vatGroupNew).to.be.undefined;
    });
  });
});
