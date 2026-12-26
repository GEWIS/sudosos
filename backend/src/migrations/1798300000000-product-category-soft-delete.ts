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
import {
  MigrationInterface, QueryRunner, Table, TableColumn, TableIndex,
} from 'typeorm';

const NAME_UNIQUE_INDEX = 'IDX_96152d453aaea425b5afde3ae9';

/**
 * Makes product categories soft-deletable.
 *
 * Adds `deletedAt` to `product_category` and drops the unique index on `name`. A deleted
 * category keeps its row (old product revisions point at it), so the database can no longer
 * enforce unique names; `ProductCategoryService` checks uniqueness among categories that are
 * not deleted instead.
 */
export class ProductCategorySoftDelete1798300000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn('product_category', new TableColumn({
      name: 'deletedAt',
      type: 'datetime(6)',
      isNullable: true,
      default: null,
    }));

    // MariaDB stores the constraint as a unique index; SQLite (used in tests) as a unique constraint.
    const table = await queryRunner.getTable('product_category') as Table;
    const isNameOnly = (columnNames: string[]) => columnNames.length === 1 && columnNames[0] === 'name';
    const index = table.indices.find((i) => i.isUnique && isNameOnly(i.columnNames));
    if (index) {
      await queryRunner.dropIndex(table, index);
      return;
    }
    const unique = table.uniques.find((u) => isNameOnly(u.columnNames));
    if (unique) await queryRunner.dropUniqueConstraint(table, unique);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const duplicates: Array<{ name: string }> = await queryRunner.query(
      'SELECT `name` FROM `product_category` GROUP BY `name` HAVING COUNT(*) > 1',
    );
    if (duplicates.length > 0) {
      throw new Error(`Cannot restore unique product category names, duplicates: ${duplicates.map((d) => d.name).join(', ')}`);
    }

    await queryRunner.createIndex('product_category', new TableIndex({
      name: NAME_UNIQUE_INDEX,
      columnNames: ['name'],
      isUnique: true,
    }));
    await queryRunner.dropColumn('product_category', 'deletedAt');
  }
}
