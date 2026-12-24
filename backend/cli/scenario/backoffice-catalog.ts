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
import dinero from 'dinero.js';
import type { EntityManager } from 'typeorm';
import Config from '../../src/config';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import Container from '../../src/entity/container/container';
import BaseFile from '../../src/entity/file/base-file';
import Product from '../../src/entity/product/product';
import ProductCategory from '../../src/entity/product/product-category';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import ContainerService from '../../src/service/container-service';
import ProductCategoryService from '../../src/service/product-category-service';
import ProductService from '../../src/service/product-service';
import UserService from '../../src/service/user-service';
import { emitJson, findScenarioActor, parseIntOption, withBackend } from './core';

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice catalog fixtures require NODE_ENV=test');
  }
}

function organSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'organ').slice(0, 50);
}

export async function findOrCreateCatalogOrgan(
  manager: EntityManager,
  name: string,
  selfService: boolean,
  deleted: boolean,
): Promise<User> {
  let organ = await manager.findOne(User, {
    where: { firstName: name, type: UserType.ORGAN },
  });
  if (!organ) {
    const actor = await findScenarioActor(manager);
    const created = await new UserService().createUser({
      firstName: name,
      lastName: '',
      email: `${organSlug(name)}@organ.test`,
      type: UserType.ORGAN,
      ofAge: true,
      canGoIntoDebt: false,
    }, actor);
    if (!created) {
      throw new Error(`Failed to create organ "${name}".`);
    }
    organ = created;
  }
  organ.active = !deleted;
  organ.deleted = deleted;
  organ.productSelfService = selfService;
  await manager.save(User, organ);
  return organ;
}

function collectList(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** `backoffice/catalog`: organ, VAT group, category, product, and container fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-catalog-organ')
    .description('Create or update an ORGAN account with explicit productSelfService flag')
    .requiredOption('--name <name>', 'Organ display name')
    .option('--self-service', 'Enable productSelfService on this organ', false)
    .option('--deleted', 'Mark this organ soft-deleted', false)
    .action(async (opts: { name: string; selfService?: boolean; deleted?: boolean }) => {
      requireTest();
      const result = await withBackend(async ({ manager }) => {
        const organ = await findOrCreateCatalogOrgan(
          manager,
          opts.name,
          Boolean(opts.selfService),
          Boolean(opts.deleted),
        );
        return {
          ok: true,
          organ: {
            id: organ.id,
            firstName: organ.firstName,
            active: organ.active,
            deleted: organ.deleted,
            productSelfService: organ.productSelfService,
          },
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-vat-group')
    .description('Create or update a VAT group for catalog tests')
    .requiredOption('--name <name>', 'VAT group name')
    .requiredOption('--percentage <pct>', 'VAT percentage (e.g. 21 or 9)')
    .option('--hidden', 'Mark VAT group hidden', false)
    .option('--deleted', 'Mark VAT group deleted', false)
    .action(async (opts: {
      name: string;
      percentage: string;
      hidden?: boolean;
      deleted?: boolean;
    }) => {
      requireTest();
      const percentage = Number.parseFloat(opts.percentage);
      if (!Number.isFinite(percentage) || percentage < 0) {
        throw new Error(`--percentage must be a non-negative number (received "${opts.percentage}").`);
      }
      const result = await withBackend(async ({ manager }) => {
        let group = await manager.findOne(VatGroup, { where: { name: opts.name } });
        if (!group) {
          group = manager.create(VatGroup, {
            name: opts.name,
            percentage,
            hidden: Boolean(opts.hidden),
            deleted: Boolean(opts.deleted),
          });
        } else {
          group.hidden = Boolean(opts.hidden);
          group.deleted = Boolean(opts.deleted);
        }
        await manager.save(VatGroup, group);
        return {
          ok: true,
          vatGroup: {
            id: group.id,
            name: group.name,
            percentage: group.percentage,
            hidden: group.hidden,
            deleted: group.deleted,
          },
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-product-category')
    .description('Create or find a ProductCategory (root or nested under parent)')
    .requiredOption('--name <name>', 'Category name')
    .option('--parent-name <name>', 'Optional parent category name')
    .action(async (opts: { name: string; parentName?: string }) => {
      requireTest();
      const result = await withBackend(async ({ manager }) => {
        let parent: ProductCategory | null = null;
        if (opts.parentName) {
          parent = await manager.findOne(ProductCategory, { where: { name: opts.parentName } });
          if (!parent) {
            throw new Error(`Parent category "${opts.parentName}" not found.`);
          }
        }
        let category = await manager.findOne(ProductCategory, {
          where: { name: opts.name },
          relations: { parent: true },
        });
        if (!category) {
          const actor = (await manager.findOne(User, {
            where: { email: 'admin@sudosos.nl', deleted: false },
          })) ?? (await manager.findOne(User, {
            where: { type: UserType.LOCAL_ADMIN, deleted: false },
          }));
          category = await new ProductCategoryService().postProductCategory({
            name: opts.name,
            parentCategoryId: parent?.id,
          }, actor ?? undefined);
        }
        return {
          ok: true,
          category: {
            id: category.id,
            name: category.name,
            parentId: category.parent?.id ?? null,
          },
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-product')
    .description('Create a Product via ProductService')
    .requiredOption('--name <name>', 'Product name')
    .requiredOption('--organ-name <name>', 'Owning organ name')
    .requiredOption('--price-cents <cents>', 'Price incl. VAT in integer cents')
    .requiredOption('--vat-name <name>', 'VAT group name')
    .requiredOption('--category-name <name>', 'Category name')
    .option('--alcohol <pct>', 'Alcohol percentage (default 0)', '0')
    .option('--featured', 'Mark product featured', false)
    .option('--preferred', 'Mark product preferred', false)
    .option('--price-list', 'Mark product on price list', false)
    .action(async (opts: {
      name: string;
      organName: string;
      priceCents: string;
      vatName: string;
      categoryName: string;
      alcohol?: string;
      featured?: boolean;
      preferred?: boolean;
      priceList?: boolean;
    }) => {
      requireTest();
      const priceCents = parseIntOption(opts.priceCents, '--price-cents');
      const alcoholPercentage = Number.parseFloat(opts.alcohol ?? '0');
      const result = await withBackend(async ({ manager }) => {
        const organ = await manager.findOne(User, {
          where: { firstName: opts.organName, type: UserType.ORGAN, deleted: false },
        });
        if (!organ) throw new Error(`Organ "${opts.organName}" not found.`);
        const vat = await manager.findOne(VatGroup, { where: { name: opts.vatName } });
        if (!vat) throw new Error(`VAT group "${opts.vatName}" not found.`);
        const category = await manager.findOne(ProductCategory, {
          where: { name: opts.categoryName },
        });
        if (!category) throw new Error(`Category "${opts.categoryName}" not found.`);

        const revision = await new ProductService().createProduct({
          ownerId: organ.id,
          name: opts.name,
          priceInclVat: dinero({ amount: priceCents, currency: 'EUR', precision: 2 }).toObject(),
          vat: vat.id,
          category: category.id,
          alcoholPercentage,
          featured: Boolean(opts.featured),
          preferred: Boolean(opts.preferred),
          priceList: Boolean(opts.priceList),
        }, organ);
        if (!revision) {
          throw new Error(`Failed to create product "${opts.name}".`);
        }
        return {
          ok: true,
          product: ProductService.asProductResponse(revision),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-container')
    .description('Create a Container via ContainerService')
    .requiredOption('--name <name>', 'Container name')
    .requiredOption('--organ-name <name>', 'Owning seller organ name')
    .option('--public', 'Mark container public', false)
    .option('--product-id <id>', 'Repeatable product ID to include', collectList, [])
    .action(async (opts: {
      name: string;
      organName: string;
      public?: boolean;
      productId: string[];
    }) => {
      requireTest();
      const productIds = opts.productId.map((value) => parseIntOption(value, '--product-id'));
      const result = await withBackend(async ({ manager }) => {
        const organ = await manager.findOne(User, {
          where: { firstName: opts.organName, type: UserType.ORGAN, deleted: false },
        });
        if (!organ) throw new Error(`Organ "${opts.organName}" not found.`);
        const revision = await new ContainerService().createContainer({
          ownerId: organ.id,
          name: opts.name,
          public: Boolean(opts.public),
          products: productIds,
        }, organ);
        if (!revision) {
          throw new Error(`Failed to create container "${opts.name}".`);
        }
        return {
          ok: true,
          container: ContainerService.asContainerResponse(revision),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-catalog')
    .description('Inspect Product, Container, or ProductCategory DB state and audit trail')
    .option('--product-id <id>', 'Product ID to inspect')
    .option('--container-id <id>', 'Container ID to inspect')
    .option('--category-id <id>', 'ProductCategory ID to inspect')
    .action(async (opts: {
      productId?: string;
      containerId?: string;
      categoryId?: string;
    }) => {
      requireTest();
      const productId = opts.productId ? parseIntOption(opts.productId, '--product-id') : undefined;
      const containerId = opts.containerId
        ? parseIntOption(opts.containerId, '--container-id')
        : undefined;
      const categoryId = opts.categoryId
        ? parseIntOption(opts.categoryId, '--category-id')
        : undefined;

      const result = await withBackend(async ({ manager }) => {
        const baseFileCount = await manager.count(BaseFile);
        const out: Record<string, unknown> = { ok: true, baseFileCount };

        if (productId !== undefined) {
          const product = await manager.findOne(Product, {
            where: { id: productId },
            withDeleted: true,
            relations: { owner: true, image: true },
          });
          const [revisions] = await new ProductService().getProducts({
            productId,
            allowDeleted: true,
          });
          const latestRevision = revisions[0] ?? null;
          const audits = await manager.find(AuditLogEntry, {
            where: { entityType: AuditEntityType.PRODUCT, entityId: String(productId) },
            order: { id: 'ASC' },
          });
          out.product = product
            ? {
                id: product.id,
                currentRevision: product.currentRevision,
                deletedAt: product.deletedAt?.toISOString() ?? null,
                ownerId: product.owner.id,
                image: product.image?.downloadName ?? null,
                response: latestRevision ? ProductService.asProductResponse(latestRevision) : null,
                auditActions: audits.map((entry) => entry.action),
              }
            : null;
        }

        if (containerId !== undefined) {
          const container = await manager.findOne(Container, {
            where: { id: containerId },
            withDeleted: true,
            relations: { owner: true },
          });
          const latestRevision = container && !container.deletedAt
            ? await new ContainerService().getSingleContainer({
                containerId,
                returnProducts: true,
              })
            : null;
          const containerAudits = await manager.find(AuditLogEntry, {
            where: { entityType: AuditEntityType.CONTAINER, entityId: String(containerId) },
            order: { id: 'ASC' },
          });
          out.container = container
            ? {
                id: container.id,
                currentRevision: container.currentRevision,
                deletedAt: container.deletedAt?.toISOString() ?? null,
                public: container.public,
                ownerId: container.owner.id,
                productIds: latestRevision?.products?.map((p) => p.productId) ?? [],
                productRevisions:
                  latestRevision?.products?.map((p) => ({
                    id: p.productId,
                    revision: p.revision,
                    amount: p.priceInclVat.getAmount(),
                  })) ?? [],
                auditActions: containerAudits.map((entry) => entry.action),
              }
            : null;
        }

        if (categoryId !== undefined) {
          const category = await manager.findOne(ProductCategory, {
            where: { id: categoryId },
            relations: { parent: true },
          });
          out.category = category
            ? {
                id: category.id,
                name: category.name,
                parentId: category.parent?.id ?? null,
              }
            : null;
        }

        return out;
      });
      emitJson(result);
    });
}
