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

/**
 * Binds every QR authentication session to the point of sale that started it.
 *
 * Existing sessions are deleted: they have no point of sale and expire within minutes.
 */
export class QrAuthenticatorPointOfSale1796883099000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM qr_authenticator');
    await queryRunner.addColumn('qr_authenticator', new TableColumn({
      name: 'pointOfSaleId',
      type: 'integer',
      isNullable: false,
    }));
    await queryRunner.createForeignKey('qr_authenticator', new TableForeignKey({
      columnNames: ['pointOfSaleId'],
      referencedColumnNames: ['id'],
      referencedTableName: 'point_of_sale',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('qr_authenticator');
    const foreignKey = table?.foreignKeys.find((fk) => fk.columnNames.includes('pointOfSaleId'));
    if (foreignKey) await queryRunner.dropForeignKey('qr_authenticator', foreignKey);
    await queryRunner.dropColumn('qr_authenticator', 'pointOfSaleId');
  }
}
