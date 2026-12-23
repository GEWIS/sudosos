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

import type { Command } from 'commander';
import type { UploadedFile } from 'express-fileupload';
import type { EntityManager } from 'typeorm';
import * as fs from 'node:fs';
import path from 'node:path';
import Sharp from 'sharp';
import User, { UserType } from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import { emitJson, findScenarioActor, findUserByEmail, withBackend } from './core';
import Banner from '../../src/entity/banner';
import { BANNER_IMAGE_LOCATION } from '../../src/files/storage';
import BannerService from '../../src/service/banner-service';
import FileService from '../../src/service/file-service';

const DEFAULT_PREFIX = 'Scenario ';

function parsePrefix(value: string | undefined): string {
  return value && value.length > 0 ? value : DEFAULT_PREFIX;
}

async function findOrCreateAdmin(manager: EntityManager, email: string): Promise<User> {
  const existing = await findUserByEmail(manager, email);
  if (existing) return existing;
  const actor = await findScenarioActor(manager);
  const created = await new UserService().createUser({
    firstName: 'Scenario',
    lastName: 'Admin',
    email,
    type: UserType.LOCAL_ADMIN,
    ofAge: true,
    canGoIntoDebt: true,
  }, actor);
  if (!created) throw new Error(`Failed to create scenario admin "${email}".`);
  return new UserService().updateUser(created.id, { active: true }, actor) ?? created;
}

function toBannerSummary(banner: Banner) {
  const response = BannerService.asBannerResponse(banner);
  return {
    ...response,
    imageExists: response.image
      ? fs.existsSync(path.resolve(BANNER_IMAGE_LOCATION, response.image))
      : false,
  };
}

async function deleteBannerByName(name: string, fileService: FileService, actor: User): Promise<number[]> {
  const [all] = await new BannerService().getBanners({}, {});
  const deleted: number[] = [];
  for (const banner of all.filter((candidate) => candidate.name === name)) {
    await new BannerService().deleteBanner(banner.id, fileService, actor);
    deleted.push(banner.id);
  }
  return deleted;
}

export function register(program: Command): void {
  program
    .command('arrange-banners')
    .description('Arrange scenario banners (current with image, future inactive, expired active) through services')
    .option('--prefix <prefix>', 'Name prefix for scenario banners', DEFAULT_PREFIX)
    .option('--admin-email <email>', 'Admin used as image creator', 'admin@sudosos.nl')
    .option('--extra <count>', 'Add extra banners to exercise pagination', '0')
    .action(async (opts: { prefix?: string; adminEmail: string; extra: string }) => {
      const extra = Number(opts.extra);
      if (!Number.isInteger(extra) || extra < 0) throw new Error('--extra must be a non-negative integer');
      const prefix = parsePrefix(opts.prefix);
      const now = Date.now();
      const day = 24 * 60 * 60 * 1000;
      const imageData = await Sharp({
        create: {
          width: 1024,
          height: 128,
          channels: 4,
          background: { r: 210, g: 35, b: 55, alpha: 1 },
        },
      }).png().toBuffer();

      const result = await withBackend(async (connection) => {
        const creator = await findOrCreateAdmin(connection.manager, opts.adminEmail);
        const fileService = new FileService(BANNER_IMAGE_LOCATION);
        const created: Banner[] = [];

        const definitions = [
          {
            name: `${prefix}current`,
            duration: 10,
            active: true,
            startDate: new Date(now - day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            withImage: true,
          },
          {
            name: `${prefix}future`,
            duration: 15,
            active: false,
            startDate: new Date(now + day).toISOString(),
            endDate: new Date(now + 3 * day).toISOString(),
            withImage: false,
          },
          {
            name: `${prefix}expired`,
            duration: 20,
            active: true,
            startDate: new Date(now - 10 * day).toISOString(),
            endDate: new Date(now - day).toISOString(),
            withImage: false,
          },
        ];

        for (const definition of definitions) {
          await deleteBannerByName(definition.name, fileService, creator);
          const createdBanner = await new BannerService().createBanner({
            name: definition.name,
            duration: definition.duration,
            active: definition.active,
            startDate: definition.startDate,
            endDate: definition.endDate,
          }, creator);
          let banner = await Banner.findOneOrFail({ where: { id: createdBanner.id }, relations: { image: true } });
          if (definition.withImage) {
            await fileService.uploadEntityImage(
              banner,
              { name: 'banner.png', data: imageData } as UploadedFile,
              creator,
            );
            banner = await Banner.findOneOrFail({ where: { id: banner.id }, relations: { image: true } });
          }
          created.push(banner);
        }

        for (let index = 0; index < extra; index += 1) {
          const name = `${prefix}extra ${String(index + 1).padStart(2, '0')}`;
          await deleteBannerByName(name, fileService, creator);
          const createdBanner = await new BannerService().createBanner({
            name,
            duration: 30,
            active: index % 2 === 0,
            startDate: new Date(now - (11 + index) * day).toISOString(),
            endDate: new Date(now - (10 + index) * day).toISOString(),
          }, creator);
          created.push(await Banner.findOneOrFail({ where: { id: createdBanner.id }, relations: { image: true } }));
        }

        return {
          ok: true,
          prefix,
          banners: created.map(toBannerSummary),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-banners')
    .description('Inspect banners through BannerService')
    .option('--name <name>', 'Exact banner name filter')
    .option('--prefix <prefix>', 'Name prefix filter')
    .action(async (opts: { name?: string; prefix?: string }) => {
      const result = await withBackend(async () => {
        const [banners] = await new BannerService().getBanners({}, {});
        const filtered = banners.filter((banner) => {
          if (opts.name !== undefined) return banner.name === opts.name;
          if (opts.prefix !== undefined) return banner.name.startsWith(opts.prefix);
          return true;
        });
        return {
          ok: true,
          banners: filtered.map(toBannerSummary),
          imageCount: filtered.filter((banner) => banner.image).length,
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-banner-file')
    .description('Check whether a stored banner image file exists on disk')
    .requiredOption('--filename <filename>', 'Banner image download name')
    .action(async (opts: { filename: string }) => {
      const exists = fs.existsSync(path.resolve(BANNER_IMAGE_LOCATION, opts.filename));
      emitJson({ ok: true, filename: opts.filename, exists });
    });

  program
    .command('cleanup-banners')
    .description('Delete banners whose name starts with the prefix, including stored images')
    .option('--prefix <prefix>', 'Name prefix to delete', DEFAULT_PREFIX)
    .action(async (opts: { prefix?: string }) => {
      const prefix = parsePrefix(opts.prefix);
      const result = await withBackend(async ({ manager }) => {
        const actor = await findScenarioActor(manager);
        const fileService = new FileService(BANNER_IMAGE_LOCATION);
        const [banners] = await new BannerService().getBanners({}, {});
        const deleted: Array<{ id: number; name: string }> = [];
        for (const banner of banners.filter((candidate) => candidate.name.startsWith(prefix))) {
          await new BannerService().deleteBanner(banner.id, fileService, actor);
          deleted.push({ id: banner.id, name: banner.name });
        }
        return { ok: true, prefix, deleted };
      });
      emitJson(result);
    });
}
