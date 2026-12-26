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
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import OrganSettingsStore from '../../../src/organ-settings/organ-settings-store';
import OrganSetting from '../../../src/entity/organ-setting';
import OrganSettingsDefaults from '../../../src/organ-settings/organ-settings-defaults';
import User, { UserType } from '../../../src/entity/user/user';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('OrganSettingsStore', () => {
  let ctx: {
    connection: DataSource,
    organs: User[],
  };

  const makeOrgan = (firstName: string) => User.save(Object.assign(new User(), {
    firstName,
    lastName: '',
    type: UserType.ORGAN,
    active: true,
    tosRequired: false,
  } as User));

  beforeAll(async () => {
    ctx = {
      connection: await database.initialize(),
      organs: [],
    };
    ctx.organs = [await makeOrgan('Fraternity'), await makeOrgan('Committee'), await makeOrgan('Plain')];
  });

  afterEach(async () => {
    await OrganSetting.clear();
    await AuditLogEntry.clear();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('#getAllSettings', () => {
    it('should return defaults when the organ has no settings', async () => {
      const settings = await new OrganSettingsStore().getAllSettings(ctx.organs[0].id);
      expect(settings).to.deep.equal(OrganSettingsDefaults);
      expect(settings.theme).to.be.null;
      expect(settings.themeTier).to.equal('committee');
    });

    it('should return stored settings', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy', themeTier: 'fraternity' }, ctx.organs[0]);

      const settings = await store.getAllSettings(ctx.organs[0].id);
      expect(settings).to.deep.equal({ theme: 'ivv-navy', themeTier: 'fraternity' });
    });
  });

  describe('#setSettings', () => {
    it('should update an existing setting instead of adding a row', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy' }, ctx.organs[0]);
      await store.setSettings(ctx.organs[0].id, { theme: 'boom-mango' }, ctx.organs[0]);

      expect(await OrganSetting.count({ where: { organId: ctx.organs[0].id } })).to.equal(1);
      expect((await store.getAllSettings(ctx.organs[0].id)).theme).to.equal('boom-mango');
    });

    it('should ignore undefined values', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy', themeTier: 'fraternity' }, ctx.organs[0]);
      await store.setSettings(ctx.organs[0].id, { theme: undefined, themeTier: 'committee' }, ctx.organs[0]);

      expect(await store.getAllSettings(ctx.organs[0].id)).to.deep.equal({ theme: 'ivv-navy', themeTier: 'committee' });
    });

    it('should reset a setting to its default when set to null', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy', themeTier: 'fraternity' }, ctx.organs[0]);
      await store.setSettings(ctx.organs[0].id, { theme: null, themeTier: null }, ctx.organs[0]);

      expect(await store.getAllSettings(ctx.organs[0].id)).to.deep.equal(OrganSettingsDefaults);
      expect(await OrganSetting.count({ where: { organId: ctx.organs[0].id } })).to.equal(0);
    });
  });

  describe('#getBranding', () => {
    it('should return an empty list for no organs', async () => {
      expect(await new OrganSettingsStore().getBranding([])).to.deep.equal([]);
    });

    it('should return only organs with a theme, sorted by organ id', async () => {
      const store = new OrganSettingsStore();
      const [fraternity, committee, plain] = ctx.organs;
      await store.setSettings(committee.id, { theme: 'grolsch-green' }, committee);
      await store.setSettings(fraternity.id, { theme: 'ivv-navy', themeTier: 'fraternity' }, fraternity);
      // A tier without a theme is not branding
      await store.setSettings(plain.id, { themeTier: 'fraternity' }, plain);

      const branding = await store.getBranding([plain.id, committee.id, fraternity.id]);
      expect(branding).to.deep.equal([
        { organId: fraternity.id, theme: 'ivv-navy', themeTier: 'fraternity' },
        { organId: committee.id, theme: 'grolsch-green', themeTier: 'committee' },
      ]);
    });

    it('should leave out organs that were not asked for', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy' }, ctx.organs[0]);
      await store.setSettings(ctx.organs[1].id, { theme: 'grolsch-green' }, ctx.organs[1]);

      const branding = await store.getBranding([ctx.organs[1].id]);
      expect(branding.map((b) => b.organId)).to.deep.equal([ctx.organs[1].id]);
    });
  });

  describe('#setSettings audit log', () => {
    it('should record the changed settings once', async () => {
      const store = new OrganSettingsStore();

      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy' }, ctx.organs[1]);

      const entries = await AuditLogEntry.find({
        where: {
          action: AuditAction.ORGAN_UPDATE_SETTINGS,
          entityType: AuditEntityType.USER,
          entityId: String(ctx.organs[0].id),
        },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.organs[1].id);
      expect(entries[0].changes).to.deep.equal({
        theme: { before: null, after: 'ivv-navy' },
      });
    });

    it('should not record unchanged settings', async () => {
      const store = new OrganSettingsStore();
      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy' }, ctx.organs[0]);
      const count = await AuditLogEntry.count({ where: { action: AuditAction.ORGAN_UPDATE_SETTINGS } });

      await store.setSettings(ctx.organs[0].id, { theme: 'ivv-navy' }, ctx.organs[0]);

      expect(await AuditLogEntry.count({ where: { action: AuditAction.ORGAN_UPDATE_SETTINGS } })).to.equal(count);
    });
  });
});
