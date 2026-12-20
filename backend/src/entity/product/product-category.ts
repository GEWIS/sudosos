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
 * `Product categories` classify products taxonomically, e.g. "Beer", "Soda", "Snacks".
 * Every {@link catalogue/products!ProductRevision | ProductRevision} belongs to exactly one
 * category, so a product's category is part of its revision history and can change when the
 * product is edited.
 *
 * ### Hierarchy
 * Categories form a parent-pointer tree: each category may reference a `parent` via `parentId`,
 * and root categories have `parent: null`. This lets a broad category like "Drinks" contain
 * narrower children like "Beer" and "Non-Alcoholic".
 *
 * ### Usage
 * - Reports group revenue and purchases by category, so categorisation drives financial
 *   breakdowns (see {@link internal/reports!ReportService | ReportService}).
 * - Category `name` is capped at 64 characters and unique among categories that are not
 *   deleted. {@link catalogue/product-categories!ProductCategoryService | ProductCategoryService}
 *   enforces this, not the database, so a deleted category's name can be used again.
 *
 * Unlike containers and points of sale, `ProductCategory` is **not revisioned**; the category
 * table itself is mutable. Historical transactions reference the category indirectly, via the
 * {@link catalogue/products!ProductRevision | ProductRevision} that was in effect at the time.
 *
 * ### Deletion
 * Categories are soft-deleted through `deletedAt`, so old product revisions, reports and
 * wrapped statistics keep their category. A category can only be deleted when no category
 * that is not deleted has it as parent, and no product that is not deleted uses it in its
 * current revision. Queries that read history must use `withDeleted`, or rows in deleted
 * categories drop out.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/productCategories).
 *
 * @module catalogue/product-categories
 * @mergeTarget
 */

import {
  Entity, Column, DeleteDateColumn, ManyToOne, OneToMany, JoinColumn,
} from 'typeorm';
import BaseEntity from '../base-entity';

/**
 * TypeORM entity for the `product_category` table.
 * Categories form a parent-pointer tree via `parentId`, so each row may reference a parent
 * category and root categories have `parent: null`.
 * @typedef {BaseEntity} ProductCategory
 * @property {string} name.required - The name of the productCategory, unique among categories that are not deleted.
 */
@Entity()
export default class ProductCategory extends BaseEntity {
  @Column({
    length: 64,
    nullable: false,
  })
  public name: string;

  @DeleteDateColumn()
  public readonly deletedAt: Date | null;

  @OneToMany(() => ProductCategory, (category) => category.parent)
  public children: ProductCategory[];

  @ManyToOne(() => ProductCategory, (category) => category.children, { nullable: true })
  @JoinColumn({ name: 'parentId' })
  public parent: ProductCategory | null;
}
