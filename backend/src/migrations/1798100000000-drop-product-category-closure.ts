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
import { MigrationInterface, QueryRunner, Table, TableForeignKey } from 'typeorm';

/**
 * Drops the unused `product_category_closure` table created by TypeORM's
 * `@Tree('closure-table')` decorator. Product category hierarchy is managed
 * directly through `product_category.parentId`.
 */
export class DropProductCategoryClosure1798100000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('product_category_closure', true, true);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(new Table({
      name: 'product_category_closure',
      engine: 'InnoDB',
      columns: [
        { name: 'id_ancestor', type: 'int', isPrimary: true },
        { name: 'id_descendant', type: 'int', isPrimary: true },
      ],
    }), true);

    await queryRunner.createForeignKeys('product_category_closure', [
      new TableForeignKey({
        name: 'FK_da967ccb3697d66f43122eec2f0',
        columnNames: ['id_ancestor'],
        referencedTableName: 'product_category',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_cb4a5e74ae032bac3f614096ebd',
        columnNames: ['id_descendant'],
        referencedTableName: 'product_category',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    ]);

    const rows: Array<{ id: number; parentId: number | null }> = await queryRunner.query(
      'SELECT `id`, `parentId` FROM `product_category`',
    );
    const parentById = new Map<number, number | null>(rows.map((row) => [row.id, row.parentId]));
    for (const row of rows) {
      const visited = new Set<number>();
      let ancestorId: number | null = row.id;
      while (ancestorId !== null && !visited.has(ancestorId)) {
        visited.add(ancestorId);
        // eslint-disable-next-line no-await-in-loop
        await queryRunner.query(
          'INSERT INTO `product_category_closure` (`id_ancestor`, `id_descendant`) VALUES (?, ?)',
          [ancestorId, row.id],
        );
        ancestorId = parentById.get(ancestorId) ?? null;
      }
    }
  }
}
