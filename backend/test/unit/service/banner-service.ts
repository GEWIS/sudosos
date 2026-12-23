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

import { DataSource, EntityManager } from 'typeorm';
import { expect } from 'chai';
import sinon from 'sinon';
import BannerService, { BannerFilterParameters } from '../../../src/service/banner-service';
import Banner from '../../../src/entity/banner';
import BannerImage from '../../../src/entity/file/banner-image';
import FileService from '../../../src/service/file-service';
import { DiskStorage } from '../../../src/files/storage';
import type { FileUpload } from '../../../src/files/storage';
import { defaultBefore, finishTestDB } from '../../helpers/test-helpers';
import BannerSeeder from '../../seed/banner-seeder';
import User, { UserType } from '../../../src/entity/user/user';
import BannerRequest from '../../../src/controller/request/banner-request';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('BannerService', () => {
  let ctx: {
    connection: DataSource,
    banners: Banner[],
    users: User[],
  };


  beforeAll(async () => {
    ctx = {
      ...(await defaultBefore()),
    } as any;
    
    // Create dummy users
    const adminUser = {
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User;

    await User.save(adminUser);

    const { banners } = await new BannerSeeder().seed([adminUser]);
    
    ctx.banners = banners;
    ctx.users = [adminUser];
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getBanners', () => {
    it('should return all banners when no filters are applied', async () => {
      const [banners, count] = await new BannerService().getBanners({});
      expect(banners.length).to.equal(ctx.banners.length);
      expect(count).to.equal(ctx.banners.length);
    });

    it('should filter by active=true', async () => {
      const filters: BannerFilterParameters = { active: true };
      const [banners, count] = await new BannerService().getBanners(filters);
      const activeBanners = ctx.banners.filter((b) => b.active);

      expect(banners.length).to.equal(activeBanners.length);
      expect(count).to.equal(activeBanners.length);
      banners.forEach((banner) => {
        const originalBanner = ctx.banners.find((b) => b.id === banner.id);
        expect(originalBanner.active).to.be.true;
      });
    });

    it('should filter by active=false', async () => {
      const filters: BannerFilterParameters = { active: false };
      const [banners, count] = await new BannerService().getBanners(filters);
      const inactiveBanners = ctx.banners.filter((b) => !b.active);

      expect(banners.length).to.equal(inactiveBanners.length);
      expect(count).to.equal(inactiveBanners.length);
      banners.forEach((banner) => {
        const originalBanner = ctx.banners.find((b) => b.id === banner.id);
        expect(originalBanner.active).to.be.false;
      });
    });

    it('should filter by expired=true', async () => {
      // Create an expired banner
      const expiredBanner = Object.assign(new Banner(), {
        name: 'Expired Banner',
        duration: 10,
        active: true,
        startDate: new Date('2000-01-01'),
        endDate: new Date('2000-01-02'),
      });
      await Banner.save(expiredBanner);

      const filters: BannerFilterParameters = { expired: true };
      const [banners] = await new BannerService().getBanners(filters);

      for (const banner of banners) {
        const dbBanner = await Banner.findOne({ where: { id: banner.id } });
        expect(dbBanner.endDate.getTime()).to.be.at.most(new Date().getTime());
      }

      // Cleanup
      await Banner.delete(expiredBanner.id);
    });

    it('should filter by expired=false', async () => {
      // Create a future banner
      const futureBanner = Object.assign(new Banner(), {
        name: 'Future Banner',
        duration: 10,
        active: true,
        startDate: new Date('3000-01-01'),
        endDate: new Date('3000-01-02'),
      });
      await Banner.save(futureBanner);

      const filters: BannerFilterParameters = { expired: false };
      const [banners] = await new BannerService().getBanners(filters);

      for (const banner of banners) {
        const dbBanner = await Banner.findOne({ where: { id: banner.id } });
        expect(dbBanner.endDate.getTime()).to.be.greaterThan(new Date().getTime());
      }

      // Cleanup
      await Banner.delete(futureBanner.id);
    });

    it('should partition expired=true and expired=false consistently at the exact boundary', async () => {
      const fixedNow = new Date('2026-06-15T12:00:00.000Z');
      const atBoundary = Object.assign(new Banner(), {
        name: 'Boundary Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-06-01T00:00:00.000Z'),
        endDate: fixedNow,
      });
      const justAfter = Object.assign(new Banner(), {
        name: 'Just After Boundary Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-06-01T00:00:00.000Z'),
        endDate: new Date(fixedNow.getTime() + 1000),
      });
      await Banner.save([atBoundary, justAfter]);

      const clock = sinon.useFakeTimers({ now: fixedNow, toFake: ['Date'] });
      try {
        const [expired, expiredCount] = await new BannerService().getBanners({ expired: true });
        const [notExpired, notExpiredCount] = await new BannerService().getBanners({ expired: false });

        const expiredIds = expired.map((b) => b.id);
        const notExpiredIds = notExpired.map((b) => b.id);

        expect(expiredIds).to.include(atBoundary.id);
        expect(expiredIds).to.not.include(justAfter.id);
        expect(notExpiredIds).to.include(justAfter.id);
        expect(notExpiredIds).to.not.include(atBoundary.id);
        expect(expiredCount + notExpiredCount).to.equal(await Banner.count());
      } finally {
        clock.restore();
        await Banner.delete([atBoundary.id, justAfter.id]);
      }
    });

    it('should order by startDate ASC', async () => {
      const filters: BannerFilterParameters = { order: 'ASC' };
      const [banners] = await new BannerService().getBanners(filters);

      for (let i = 1; i < banners.length; i += 1) {
        const prevDate = banners[i - 1].startDate.getTime();
        const currDate = banners[i].startDate.getTime();
        expect(currDate).to.be.at.least(prevDate);
      }
    });

    it('should order by startDate DESC', async () => {
      const filters: BannerFilterParameters = { order: 'DESC' };
      const [banners] = await new BannerService().getBanners(filters);

      for (let i = 1; i < banners.length; i += 1) {
        const prevDate = banners[i - 1].startDate.getTime();
        const currDate = banners[i].startDate.getTime();
        expect(currDate).to.be.at.most(prevDate);
      }
    });

    it('should default to DESC order when order is not specified', async () => {
      const [banners] = await new BannerService().getBanners({});

      for (let i = 1; i < banners.length; i += 1) {
        const prevDate = banners[i - 1].startDate.getTime();
        const currDate = banners[i].startDate.getTime();
        expect(currDate).to.be.at.most(prevDate);
      }
    });

    it('should combine active and expired filters', async () => {
      // Create an active, non-expired banner
      const activeFutureBanner = Object.assign(new Banner(), {
        name: 'Active Future Banner',
        duration: 10,
        active: true,
        startDate: new Date('3000-01-01'),
        endDate: new Date('3000-01-02'),
      });
      await Banner.save(activeFutureBanner);

      const filters: BannerFilterParameters = { active: true, expired: false };
      const [banners] = await new BannerService().getBanners(filters);

      for (const banner of banners) {
        const dbBanner = await Banner.findOne({ where: { id: banner.id } });
        expect(dbBanner.active).to.be.true;
        expect(dbBanner.endDate.getTime()).to.be.greaterThan(new Date().getTime());
      }

      // Cleanup
      await Banner.delete(activeFutureBanner.id);
    });

    it('should combine all filters with order', async () => {
      const filters: BannerFilterParameters = { active: true, order: 'ASC' };
      const [banners] = await new BannerService().getBanners(filters);

      banners.forEach((banner) => {
        const originalBanner = ctx.banners.find((b) => b.id === banner.id);
        expect(originalBanner.active).to.be.true;
      });

      for (let i = 1; i < banners.length; i += 1) {
        const prevDate = banners[i - 1].startDate.getTime();
        const currDate = banners[i].startDate.getTime();
        expect(currDate).to.be.at.least(prevDate);
      }
    });

    it('should respect pagination parameters', async () => {
      const take = 2;
      const skip = 1;
      const [banners] = await new BannerService().getBanners({}, { take, skip });

      expect(banners.length).to.be.at.most(take);
    });

    it('should filter by bannerId', async () => {
      const targetBanner = ctx.banners[0];
      const filters: BannerFilterParameters = { bannerId: targetBanner.id };
      const [banners] = await new BannerService().getBanners(filters);

      expect(banners.length).to.equal(1);
      expect(banners[0].id).to.equal(targetBanner.id);
    });
  });

  describe('createBanner', () => {
    it('should record the creation in the audit log', async () => {
      const req: BannerRequest = {
        name: 'Audited Banner',
        duration: 30,
        active: true,
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-12-31T00:00:00.000Z',
      };

      const banner = await new BannerService().createBanner(req, ctx.users[0]);
      try {
        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.BANNER_CREATE,
            entityType: AuditEntityType.BANNER,
            entityId: String(banner.id),
          },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[0].id);
        expect(entry.changes).to.deep.equal({
          name: req.name,
          startDate: req.startDate,
          endDate: req.endDate,
        });
      } finally {
        await Banner.delete(banner.id);
      }
    });
  });

  describe('updateBanner', () => {
    const createStoredBanner = async () => Banner.save(Object.assign(new Banner(), {
      name: 'Audit Update Banner',
      duration: 30,
      active: true,
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
    }));

    it('should record only the changed fields in the audit log', async () => {
      const banner = await createStoredBanner();
      try {
        const updated = await new BannerService().updateBanner(banner.id, {
          name: 'Renamed Banner',
          duration: 45,
          active: false,
          startDate: '2026-02-01T00:00:00.000Z',
          endDate: '2026-11-30T00:00:00.000Z',
        }, ctx.users[0]);
        expect(updated.name).to.equal('Renamed Banner');

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.BANNER_UPDATE,
            entityType: AuditEntityType.BANNER,
            entityId: String(banner.id),
          },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[0].id);
        expect(entry.changes).to.deep.equal({
          name: { before: 'Audit Update Banner', after: 'Renamed Banner' },
          duration: { before: 30, after: 45 },
          active: { before: true, after: false },
          startDate: { before: '2026-01-01T00:00:00.000Z', after: '2026-02-01T00:00:00.000Z' },
          endDate: { before: '2026-12-31T00:00:00.000Z', after: '2026-11-30T00:00:00.000Z' },
        });
      } finally {
        await Banner.delete(banner.id);
      }
    });

    it('should write no audit entry when nothing changed', async () => {
      const banner = await createStoredBanner();
      try {
        const where = {
          action: AuditAction.BANNER_UPDATE,
          entityType: AuditEntityType.BANNER,
          entityId: String(banner.id),
        };
        const beforeCount = await AuditLogEntry.count({ where });
        const updated = await new BannerService().updateBanner(banner.id, {
          name: banner.name,
          duration: banner.duration,
          active: banner.active,
          startDate: banner.startDate.toISOString(),
          endDate: banner.endDate.toISOString(),
        }, ctx.users[0]);
        expect(updated.name).to.equal(banner.name);
        expect(await AuditLogEntry.count({ where })).to.equal(beforeCount);
      } finally {
        await Banner.delete(banner.id);
      }
    });
  });

  describe('setBannerImage', () => {
    const fileService = new FileService('./data/banners', 'disk');

    afterEach(() => {
      sinon.restore();
    });

    it('should replace the banner image and record the change in the audit log', async () => {
      const banner = await Banner.save(Object.assign(new Banner(), {
        name: 'Image Audit Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
      }));
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('/data/banners/banner-upload.png');
      try {
        const uploaded = await new BannerService().setBannerImage(
          banner.id,
          { name: 'banner.png', data: Buffer.from('image') } as FileUpload,
          ctx.users[0],
          fileService,
        );
        expect(uploaded).to.be.true;
        expect(saveFileStub).to.have.been.calledOnce;

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.BANNER_UPDATE,
            entityType: AuditEntityType.BANNER,
            entityId: String(banner.id),
          },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[0].id);
        expect(entry.changes).to.deep.equal({
          image: { before: null, after: 'banner-upload.png' },
        });
      } finally {
        const loaded = await Banner.findOne({ where: { id: banner.id }, relations: { image: true } });
        if (loaded?.image) {
          const image = loaded.image;
          loaded.image = null;
          await loaded.save();
          await BannerImage.delete(image.id);
        }
        await Banner.delete(banner.id);
      }
    });
  });

  describe('deleteBanner', () => {
    const fileService = new FileService('./data/banners', 'disk');

    afterEach(() => {
      sinon.restore();
    });

    it('should delete banner and image rows before deleting the file from storage', async () => {
      const image = await BannerImage.save(Object.assign(new BannerImage(), {
        location: 'fake/storage/banner-atomic-delete.png',
        downloadName: 'banner-atomic-delete.png',
        createdBy: ctx.users[0],
      }));
      const banner = await Banner.save(Object.assign(new Banner(), {
        name: 'Atomic Delete Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        image,
      }));

      let bannerExistedDuringFileDelete: boolean;
      let imageExistedDuringFileDelete: boolean;
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').callsFake(async () => {
        bannerExistedDuringFileDelete = (await Banner.findOne({ where: { id: banner.id } })) !== null;
        imageExistedDuringFileDelete = (await BannerImage.findOne({ where: { id: image.id } })) !== null;
        return true;
      });

      const deleted = await new BannerService().deleteBanner(banner.id, fileService, ctx.users[0]);

      expect(deleted.id).to.equal(banner.id);
      expect(deleted.image.id).to.equal(image.id);
      expect(bannerExistedDuringFileDelete).to.be.false;
      expect(imageExistedDuringFileDelete).to.be.false;
      expect(deleteFileStub).to.have.been.calledOnce;
      expect(deleteFileStub.firstCall.args[0].location).to.equal(image.location);
    });

    it('should record the deletion in the audit log', async () => {
      const image = await BannerImage.save(Object.assign(new BannerImage(), {
        location: 'fake/storage/banner-audit-delete.png',
        downloadName: 'banner-audit-delete.png',
        createdBy: ctx.users[0],
      }));
      const banner = await Banner.save(Object.assign(new Banner(), {
        name: 'Audit Delete Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        image,
      }));
      sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);

      const deleted = await new BannerService().deleteBanner(banner.id, fileService, ctx.users[0]);

      expect(deleted.id).to.equal(banner.id);
      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.BANNER_DELETE,
          entityType: AuditEntityType.BANNER,
          entityId: String(banner.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.users[0].id);
      expect(entry.changes).to.deep.equal({
        name: 'Audit Delete Banner',
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-12-31T00:00:00.000Z',
        image: 'banner-audit-delete.png',
      });
    });

    it('should roll back the banner deletion and keep the file if deleting the image row fails', async () => {
      const image = await BannerImage.save(Object.assign(new BannerImage(), {
        location: 'fake/storage/banner-rollback.png',
        downloadName: 'banner-rollback.png',
        createdBy: ctx.users[0],
      }));
      const banner = await Banner.save(Object.assign(new Banner(), {
        name: 'Rollback Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        image,
      }));

      const originalDelete = EntityManager.prototype.delete;
      sinon.stub(EntityManager.prototype, 'delete').callsFake(function deleteStub(this: EntityManager, target, criteria) {
        if (target === BannerImage) {
          return Promise.reject(new Error('BannerImage delete failed'));
        }
        return originalDelete.call(this, target, criteria);
      });
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);

      try {
        await new BannerService().deleteBanner(banner.id, fileService, ctx.users[0]);
        expect.fail('Expected deleteBanner to throw');
      } catch (e) {
        expect(e.message).to.equal('BannerImage delete failed');
      }

      expect(deleteFileStub).to.not.have.been.called;
      const reloaded = await Banner.findOne({ where: { id: banner.id }, relations: { image: true } });
      expect(reloaded).to.not.be.null;
      expect(reloaded.image.id).to.equal(image.id);

      sinon.restore();
      await Banner.delete(banner.id);
      await BannerImage.delete(image.id);
    });

    it('should return the deleted banner when post-commit storage removal fails', async () => {
      const image = await BannerImage.save(Object.assign(new BannerImage(), {
        location: 'fake/storage/banner-orphan.png',
        downloadName: 'banner-orphan.png',
        createdBy: ctx.users[0],
      }));
      const banner = await Banner.save(Object.assign(new Banner(), {
        name: 'Orphan Cleanup Banner',
        duration: 10,
        active: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        image,
      }));

      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').rejects(new Error('Storage unavailable'));

      const deleted = await new BannerService().deleteBanner(banner.id, fileService, ctx.users[0]);

      expect(deleted.id).to.equal(banner.id);
      expect(deleteFileStub).to.have.been.calledOnce;
      expect(await Banner.findOne({ where: { id: banner.id } })).to.be.null;
      expect(await BannerImage.findOne({ where: { id: image.id } })).to.be.null;
    });
  });
});

