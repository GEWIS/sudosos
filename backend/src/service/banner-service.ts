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
 * @module banners
 */

import { FindManyOptions, LessThanOrEqual, MoreThan } from 'typeorm';
import { getConfiguredLogger } from '../helpers/logging';
import BannerRequest from '../controller/request/banner-request';
import { BannerResponse } from '../controller/response/banner-response';
import Banner from '../entity/banner';
import BannerImage from '../entity/file/banner-image';
import WithManager, { runInTransaction } from '../database/with-manager';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import FileService from './file-service';
import { PaginationParameters } from '../helpers/pagination';
import User from '../entity/user/user';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import type { FileUpload } from '../files/storage';


/**
 * Filter parameters for the `banner` entity.
 */
export interface BannerFilterParameters {
  bannerId?: number,
  active?: boolean,
  /**
   * Filter banners by whether their endDate has passed.
   * true: returns banners where endDate <= now
   * false: returns banners where endDate > now
   */
  expired?: boolean,
  /**
   * Sort order for banners by startDate.
   * 'ASC': ascending order (oldest first)
   * 'DESC': descending order (newest first, default)
   */
  order?: 'ASC' | 'DESC',
}

/**
 * Service class for the `banner` entity,
 */
export default class BannerService extends WithManager {
  /**
   * Creates a banner from a banner request
   * @param {BannerRequest.model} bannerReq - banner request
   * @returns {Banner.model} - a banner entity created with the banner request
   */
  public static asBanner(bannerReq: BannerRequest): Banner {
    if (!bannerReq) {
      return undefined;
    }
    return {
      ...bannerReq,
      startDate: new Date(bannerReq.startDate),
      endDate: new Date(bannerReq.endDate),
    } as Banner;
  }

  /**
   * Creates a banner response from a banner
   * @param {Banner.model} banner - banner
   * @returns {BannerResponse.model} - a banner response created with the banner
   */
  public static asBannerResponse(banner: Banner): BannerResponse {
    if (!banner) {
      return undefined;
    }

    let image;
    if (!banner.image) {
      image = null;
    } else {
      image = banner.image.downloadName;
    }

    return {
      id: banner.id,
      name: banner.name,
      image,
      duration: banner.duration,
      active: banner.active,
      createdAt: banner.createdAt.toISOString(),
      updatedAt: banner.updatedAt.toISOString(),
      startDate: banner.startDate.toISOString(),
      endDate: banner.endDate.toISOString(),
    };
  }

  /**
   * Returns all banners with options.
   * @param filters - The filtering parameters.
   * @param pagination - The pagination options.
   * @returns {[Banner[], number]} - tuple of banners and total count
   */
  public async getBanners(
    filters: BannerFilterParameters, pagination: PaginationParameters = {},
  ): Promise<[Banner[], number]> {
    const { take, skip } = pagination;

    const mapping: FilterMapping = {
      bannerId: 'id',
      active: 'active',
    };

    let whereClause = QueryFilter.createFilterWhereClause(mapping, filters);

    // Handle expired filter
    if (filters.expired !== undefined) {
      const now = new Date();
      whereClause = {
        ...whereClause,
        endDate: filters.expired ? LessThanOrEqual(now) : MoreThan(now),
      };
    }

    const orderDirection = filters.order || 'DESC';
    const options: FindManyOptions = {
      where: whereClause,
      relations: { image: true },
      order: { startDate: orderDirection },
    };

    const banners = await this.manager.find(Banner, {
      ...options,
      take,
      skip,
    });
    const count = await this.manager.count(Banner, options);

    return [banners, count];
  }

  /**
   * Returns a single banner with its image.
   * @param id - The banner to return.
   */
  public async getSingleBanner(id: number): Promise<Banner | undefined> {
    return this.manager.findOne(Banner, { where: { id }, relations: { image: true } });
  }

  /**
   * The fields of a banner recorded in the audit log.
   */
  private static auditedFields(banner: Banner): Record<string, unknown> {
    return {
      name: banner.name,
      duration: banner.duration,
      active: banner.active,
      startDate: banner.startDate.toISOString(),
      endDate: banner.endDate.toISOString(),
    };
  }

  /**
   * Saves a banner to the database, together with the audit entry for it.
   * @param bannerReq
   * @param actor - The user creating the banner, recorded in the audit log.
   * @returns {Banner.model} - saved banner
   */
  public async createBanner(bannerReq: BannerRequest, actor: User): Promise<Banner> {
    return runInTransaction(this.manager, async (manager) => {
      const banner = BannerService.asBanner(bannerReq);
      await manager.save(Banner, banner);
      await new AuditService(manager).log(actor, {
        action: AuditAction.BANNER_CREATE,
        entityType: AuditEntityType.BANNER,
        entityId: banner.id,
        changes: {
          name: banner.name,
          startDate: banner.startDate.toISOString(),
          endDate: banner.endDate.toISOString(),
        },
      });
      return banner;
    });
  }

  /**
   * Updates and returns banner with given id, together with the audit entry for it.
   * @param id - requested banner id
   * @param bannerReq
   * @param actor - The user updating the banner, recorded in the audit log.
   * @returns {Banner.model} - updated banner
   */
  public async updateBanner(id: number, bannerReq: BannerRequest, actor: User): Promise<Banner> {
    return runInTransaction(this.manager, async (manager) => {
      // check if banner in database
      const bannerFound = await manager.findOne(Banner, { where: { id } });

      // return undefined if banner not found
      if (!bannerFound) {
        return undefined;
      }

      const before = BannerService.auditedFields(bannerFound);

      // patch banner if found
      const banner = BannerService.asBanner(bannerReq);
      await manager.update(Banner, id, banner);
      const updated = await manager.findOne(Banner, { where: { id }, relations: {
        image: true,
      } });

      const changes = AuditService.diff(before, BannerService.auditedFields(updated));
      if (changes) {
        await new AuditService(manager).log(actor, {
          action: AuditAction.BANNER_UPDATE,
          entityType: AuditEntityType.BANNER,
          entityId: id,
          changes,
        });
      }
      return updated;
    });
  }

  /**
   * Deletes the requested banner from the database.
   * Removes the banner and image rows in a transaction before deleting the storage file,
   * so a database failure cannot leave a dangling row pointing to a missing file.
   * @param id - requested banner id
   * @param fileService
   * @param actor - The user deleting the banner, recorded in the audit log.
   * @returns {Banner.model} - deleted banner
   */
  public async deleteBanner(id: number, fileService: FileService, actor: User): Promise<Banner> {
    const banner = await runInTransaction(this.manager, async (manager) => {
      const existing = await manager.findOne(Banner, {
        where: { id },
        relations: { image: true },
      });

      if (!existing) {
        return undefined;
      }

      const bannerImage = existing.image;
      // Delete the banner first to satisfy the ON DELETE RESTRICT foreign key on banner_image.
      await manager.delete(Banner, id);
      if (bannerImage) {
        await manager.delete(BannerImage, bannerImage.id);
      }

      await new AuditService(manager).log(actor, {
        action: AuditAction.BANNER_DELETE,
        entityType: AuditEntityType.BANNER,
        entityId: id,
        changes: {
          name: existing.name,
          startDate: existing.startDate.toISOString(),
          endDate: existing.endDate.toISOString(),
          image: bannerImage ? bannerImage.downloadName : null,
        },
      });

      // Restore the banner image so the response will be correct.
      existing.image = bannerImage;
      return existing;
    });

    if (!banner) {
      return undefined;
    }

    if (banner.image) {
      try {
        await fileService.removeFile(banner.image);
      } catch (cleanupError) {
        getConfiguredLogger('BannerService').warn('banner.delete.remove_image_failed', {
          bannerId: id,
          location: banner.image.location,
        }, cleanupError);
      }
    }

    return banner;
  }

  /**
   * Replace the image of a banner, together with the audit entry for it.
   * @param id - The banner whose image to replace.
   * @param file - The validated image.
   * @param actor - The user uploading the image, recorded in the audit log.
   * @param fileService - The file service that stores banner images.
   * @returns whether the banner exists.
   */
  public async setBannerImage(
    id: number, file: FileUpload, actor: User, fileService: FileService,
  ): Promise<boolean> {
    return runInTransaction(this.manager, async (manager) => {
      const banner = await manager.findOne(Banner, { where: { id }, relations: { image: true } });
      if (!banner) return false;
      const previousImage = banner.image?.downloadName ?? null;
      const uploaded = await fileService.uploadEntityImage(banner, file, actor, manager);
      await new AuditService(manager).log(actor, {
        action: AuditAction.BANNER_UPDATE,
        entityType: AuditEntityType.BANNER,
        entityId: id,
        changes: AuditService.diff({ image: previousImage }, { image: uploaded.downloadName }),
      });
      return true;
    });
  }
}
