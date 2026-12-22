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
import { MigrationInterface, QueryRunner, TableColumn, TableForeignKey } from 'typeorm';

export class AddYearToWrapped1794863168963 implements MigrationInterface {
  private WRAPPED_TABLE = 'wrapped';

  private WRAPPED_ORGAN_MEMBER_TABLE = 'wrapped_organ_member';

  private USER_FOREIGN_KEY = 'FK_wrapped_organ_member_userId_wrapped';

  private USER_YEAR_FOREIGN_KEY = 'FK_wrapped_organ_member_userId_year_wrapped';

  private yearColumn = new TableColumn({ name: 'year', type: 'int', isNullable: false });

  private static isSqlite(queryRunner: QueryRunner): boolean {
    return queryRunner.dataSource.options.type === 'better-sqlite3';
  }

  private static async setPrimaryKey(queryRunner: QueryRunner, table: string, columnNames: string[]): Promise<void> {
    if (AddYearToWrapped1794863168963.isSqlite(queryRunner)) {
      await queryRunner.dropPrimaryKey(table);
      await queryRunner.createPrimaryKey(table, columnNames);
      return;
    }
    // One statement, because a foreign key needs the index at all times.
    await queryRunner.query(`ALTER TABLE ${table} DROP PRIMARY KEY, ADD PRIMARY KEY (${columnNames.join(', ')})`);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = AddYearToWrapped1794863168963.isSqlite(queryRunner);
    const yearOf = (date: string) => (isSqlite ? `CAST(strftime('%Y', ${date}) AS INTEGER)` : `YEAR(${date})`);

    await queryRunner.dropForeignKey(this.WRAPPED_ORGAN_MEMBER_TABLE, this.USER_FOREIGN_KEY);

    await queryRunner.addColumn(this.WRAPPED_TABLE, this.yearColumn);
    await queryRunner.query(`
      UPDATE ${this.WRAPPED_TABLE}
      SET year = COALESCE(${yearOf('syncedFrom')}, ${yearOf('CURRENT_DATE')})
    `);
    await AddYearToWrapped1794863168963.setPrimaryKey(queryRunner, this.WRAPPED_TABLE, ['userId', 'year']);

    await queryRunner.addColumn(this.WRAPPED_ORGAN_MEMBER_TABLE, this.yearColumn);
    await queryRunner.query(`
      UPDATE ${this.WRAPPED_ORGAN_MEMBER_TABLE}
      SET year = (
        SELECT ${this.WRAPPED_TABLE}.year FROM ${this.WRAPPED_TABLE}
        WHERE ${this.WRAPPED_TABLE}.userId = ${this.WRAPPED_ORGAN_MEMBER_TABLE}.userId
      )
    `);
    await AddYearToWrapped1794863168963.setPrimaryKey(queryRunner, this.WRAPPED_ORGAN_MEMBER_TABLE, ['userId', 'organId', 'year']);

    await queryRunner.createForeignKey(
      this.WRAPPED_ORGAN_MEMBER_TABLE,
      new TableForeignKey({
        columnNames: ['userId', 'year'],
        referencedTableName: this.WRAPPED_TABLE,
        referencedColumnNames: ['userId', 'year'],
        onDelete: 'CASCADE',
        onUpdate: 'NO ACTION',
        name: this.USER_YEAR_FOREIGN_KEY,
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropForeignKey(this.WRAPPED_ORGAN_MEMBER_TABLE, this.USER_YEAR_FOREIGN_KEY);

    for (const table of [this.WRAPPED_ORGAN_MEMBER_TABLE, this.WRAPPED_TABLE]) {
      await queryRunner.query(`
        DELETE FROM ${table}
        WHERE EXISTS (
          SELECT 1 FROM (
            SELECT userId, MAX(year) AS year FROM ${this.WRAPPED_TABLE} GROUP BY userId
          ) newest
          WHERE newest.userId = ${table}.userId AND newest.year > ${table}.year
        )
      `);
    }

    await AddYearToWrapped1794863168963.setPrimaryKey(queryRunner, this.WRAPPED_ORGAN_MEMBER_TABLE, ['userId', 'organId']);
    await queryRunner.dropColumn(this.WRAPPED_ORGAN_MEMBER_TABLE, 'year');
    await AddYearToWrapped1794863168963.setPrimaryKey(queryRunner, this.WRAPPED_TABLE, ['userId']);
    await queryRunner.dropColumn(this.WRAPPED_TABLE, 'year');

    await queryRunner.createForeignKey(
      this.WRAPPED_ORGAN_MEMBER_TABLE,
      new TableForeignKey({
        columnNames: ['userId'],
        referencedTableName: this.WRAPPED_TABLE,
        referencedColumnNames: ['userId'],
        onDelete: 'CASCADE',
        onUpdate: 'NO ACTION',
        name: this.USER_FOREIGN_KEY,
      }),
    );
  }
}
