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
import Sharp from 'sharp';
import Config from '../../src/config';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import { BANNER_IMAGE_LOCATION } from '../../src/files/storage';
import BannerService from '../../src/service/banner-service';
import FileService from '../../src/service/file-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import { emitJson, findScenarioActor, parseIntOption, withBackend } from './core';

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Till unlock fixtures require NODE_ENV=test');
  }
}

async function solidBannerPng(r: number, g: number, b: number): Promise<Buffer> {
  return Sharp({
    create: { width: 1024, height: 128, channels: 4, background: { r, g, b, alpha: 1 } },
  }).png().toBuffer();
}

/** `pos/operator-unlock`: unpairing a till, inspecting pair audit entries, and rotating POS banners. */
export function register(program: Command): void {
  program
    .command('unpair-pos')
    .description('Unpair all devices of a point of sale via PointOfSaleService, as the API does')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .action(async (opts: { posId: string }) => {
      requireTest();
      const posId = parseIntOption(opts.posId, '--pos-id');
      emitJson(await withBackend(async ({ manager }) => {
        await new PointOfSaleService(manager).unpairPointOfSale(posId, await findScenarioActor(manager));
        return { ok: true, posId };
      }));
    });

  program
    .command('inspect-till-pair-audit')
    .description('Inspect point_of_sale.pair audit entries for a point of sale')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .action(async (opts: { posId: string }) => {
      requireTest();
      const posId = parseIntOption(opts.posId, '--pos-id');
      emitJson(await withBackend(async ({ manager }) => {
        const rows = await manager.find(AuditLogEntry, {
          where: {
            action: AuditAction.POINT_OF_SALE_PAIR,
            entityType: AuditEntityType.POINT_OF_SALE,
            entityId: String(posId),
          },
          relations: { actor: true },
          order: { id: 'ASC' },
        });
        return {
          ok: true,
          posId,
          entries: rows.map((row) => ({
            id: row.id,
            actorId: row.actor?.id ?? null,
            changes: row.changes,
          })),
        };
      }));
    });

  program
    .command('arrange-pos-banners')
    .description('Arrange rotating active banners plus ineligible banners for POS unlock tests')
    .option('--prefix <prefix>', 'Name prefix for scenario banners', 'POS Banner ')
    .action(async (opts: { prefix: string }) => {
      requireTest();
      const now = Date.now();
      const day = 24 * 60 * 60 * 1000;
      const redPng = await solidBannerPng(200, 30, 45);
      const bluePng = await solidBannerPng(30, 90, 200);
      const greyPng = await solidBannerPng(120, 120, 120);

      emitJson(await withBackend(async ({ manager }) => {
        const actor = await findScenarioActor(manager);
        const bannerService = new BannerService(manager);
        const fileService = new FileService(BANNER_IMAGE_LOCATION);

        const defs = [
          {
            name: `${opts.prefix}first`,
            duration: 5,
            active: true,
            startDate: new Date(now - day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            image: redPng,
          },
          {
            name: `${opts.prefix}second`,
            duration: 8,
            active: true,
            startDate: new Date(now - day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            image: bluePng,
          },
          {
            name: `${opts.prefix}inactive`,
            duration: 5,
            active: false,
            startDate: new Date(now - day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            image: greyPng,
          },
          {
            name: `${opts.prefix}expired`,
            duration: 5,
            active: true,
            startDate: new Date(now - 5 * day).toISOString(),
            endDate: new Date(now - day).toISOString(),
            image: greyPng,
          },
          {
            name: `${opts.prefix}future`,
            duration: 5,
            active: true,
            startDate: new Date(now + day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            image: greyPng,
          },
          {
            name: `${opts.prefix}no-image`,
            duration: 5,
            active: true,
            startDate: new Date(now - day).toISOString(),
            endDate: new Date(now + 7 * day).toISOString(),
            image: null,
          },
        ];

        const created = [];
        for (const def of defs) {
          const banner = await bannerService.createBanner({
            name: def.name,
            duration: def.duration,
            active: def.active,
            startDate: def.startDate,
            endDate: def.endDate,
          }, actor);
          if (def.image) {
            const upload: UploadedFile = {
              name: `${def.name}.png`,
              data: def.image,
              size: def.image.length,
              encoding: '7bit',
              tempFilePath: '',
              truncated: false,
              mimetype: 'image/png',
              md5: '',
              mv: async () => undefined,
            };
            await bannerService.setBannerImage(banner.id, upload, actor, fileService);
          }
          const loaded = await bannerService.getSingleBanner(banner.id);
          if (loaded) created.push(BannerService.asBannerResponse(loaded));
        }

        return { ok: true, banners: created };
      }));
    });
}
