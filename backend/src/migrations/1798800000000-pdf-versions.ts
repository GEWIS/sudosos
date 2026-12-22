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
  MigrationInterface, QueryRunner, TableColumn, TableForeignKey, TableIndex,
} from 'typeorm';

const DOCUMENTS = [
  { pdfTable: 'invoice_pdf', pdfColumn: 'invoiceId', documentTable: 'invoice', onDelete: 'RESTRICT' },
  { pdfTable: 'seller_payout_pdf', pdfColumn: 'sellerPayoutId', documentTable: 'seller_payout', onDelete: 'SET NULL' },
  { pdfTable: 'payout_request_pdf', pdfColumn: 'payoutRequestId', documentTable: 'payout_request', onDelete: 'RESTRICT' },
  { pdfTable: 'write_off_pdf', pdfColumn: 'writeOffId', documentTable: 'write_off', onDelete: 'RESTRICT' },
] as const;

/**
 * Keeps every stored version of a document as its own PDF row linked to the document.
 * Documents keep a list of PDFs instead of one link, so issuing or changing a document
 * adds a version and keeps earlier PDFs.
 */
export class PdfVersions1798800000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const { pdfTable, pdfColumn, documentTable, onDelete } of DOCUMENTS) {
      if (!(await queryRunner.hasColumn(pdfTable, pdfColumn))) {
        await queryRunner.addColumn(pdfTable, new TableColumn({
          name: pdfColumn,
          type: 'int',
          isNullable: true,
        }));
      }
      if (!(await queryRunner.hasColumn(pdfTable, 'documentVersion'))) {
        await queryRunner.addColumn(pdfTable, new TableColumn({
          name: 'documentVersion',
          type: 'int',
          isNullable: false,
          default: 0,
        }));
      }

      if (await queryRunner.hasColumn(documentTable, 'pdfId')) {
        await queryRunner.query(
          `UPDATE \`${pdfTable}\` SET `
          + `\`${pdfColumn}\` = (`
          + `SELECT \`document\`.\`id\` FROM \`${documentTable}\` \`document\` `
          + `WHERE \`document\`.\`pdfId\` = \`${pdfTable}\`.\`id\`), `
          + '`documentVersion` = COALESCE(('
          + `SELECT CASE WHEN \`${pdfTable}\`.\`hash\` = '' THEN 0 ELSE \`document\`.\`version\` END `
          + `FROM \`${documentTable}\` \`document\` `
          + `WHERE \`document\`.\`pdfId\` = \`${pdfTable}\`.\`id\`), 0)`,
        );
      }

      const pdf = await queryRunner.getTable(pdfTable);
      const hasForeignKey = pdf?.foreignKeys.some(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === pdfColumn,
      );
      if (!hasForeignKey) {
        await queryRunner.createForeignKey(pdfTable, new TableForeignKey({
          name: `FK_${pdfTable}_${pdfColumn}`,
          columnNames: [pdfColumn],
          referencedTableName: documentTable,
          referencedColumnNames: ['id'],
          onDelete,
          onUpdate: 'NO ACTION',
        }));
      }

      if (await queryRunner.hasColumn(documentTable, 'pdfId')) {
        const document = await queryRunner.getTable(documentTable);
        const foreignKey = document?.foreignKeys.find(
          (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'pdfId',
        );
        if (foreignKey) await queryRunner.dropForeignKey(documentTable, foreignKey);

        const withoutForeignKey = await queryRunner.getTable(documentTable);
        const column = withoutForeignKey?.findColumnByName('pdfId');
        if (withoutForeignKey && column) {
          for (const index of withoutForeignKey.findColumnIndices(column)) {
            if (index.columnNames.length === 1) await queryRunner.dropIndex(documentTable, index);
          }
          for (const unique of withoutForeignKey.findColumnUniques(column)) {
            await queryRunner.dropUniqueConstraint(documentTable, unique);
          }
        }
        await queryRunner.dropColumn(documentTable, 'pdfId');
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { pdfTable, pdfColumn, documentTable } of DOCUMENTS) {
      if (!(await queryRunner.hasColumn(documentTable, 'pdfId'))) {
        await queryRunner.addColumn(documentTable, new TableColumn({
          name: 'pdfId',
          type: 'int',
          isNullable: true,
        }));
        await queryRunner.createIndex(documentTable, new TableIndex({
          name: `IDX_${documentTable}_pdfId`,
          columnNames: ['pdfId'],
          isUnique: true,
        }));
        await queryRunner.createForeignKey(documentTable, new TableForeignKey({
          name: `FK_${documentTable}_pdfId`,
          columnNames: ['pdfId'],
          referencedTableName: pdfTable,
          referencedColumnNames: ['id'],
          onDelete: 'RESTRICT',
          onUpdate: 'NO ACTION',
        }));
      }

      const hasDocumentLink = await queryRunner.hasColumn(pdfTable, pdfColumn);
      const hasDocumentVersion = await queryRunner.hasColumn(pdfTable, 'documentVersion');
      if (hasDocumentLink && hasDocumentVersion) {
        await queryRunner.query(
          `UPDATE \`${documentTable}\` SET \`pdfId\` = (`
          + `SELECT \`pdf\`.\`id\` FROM \`${pdfTable}\` \`pdf\` `
          + `WHERE \`pdf\`.\`${pdfColumn}\` = \`${documentTable}\`.\`id\` `
          + 'ORDER BY `pdf`.`documentVersion` DESC, `pdf`.`id` DESC LIMIT 1) '
          + `WHERE EXISTS (SELECT 1 FROM \`${pdfTable}\` \`pdf\` `
          + `WHERE \`pdf\`.\`${pdfColumn}\` = \`${documentTable}\`.\`id\`)`,
        );
        await queryRunner.query(
          `UPDATE \`${pdfTable}\` SET \`hash\` = '' `
          + `WHERE EXISTS (SELECT 1 FROM \`${documentTable}\` \`document\` `
          + `WHERE \`document\`.\`pdfId\` = \`${pdfTable}\`.\`id\` `
          + `AND \`${pdfTable}\`.\`documentVersion\` < \`document\`.\`version\`)`,
        );
      }

      if (hasDocumentLink) {
        const pdf = await queryRunner.getTable(pdfTable);
        const foreignKey = pdf?.foreignKeys.find(
          (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === pdfColumn,
        );
        if (foreignKey) await queryRunner.dropForeignKey(pdfTable, foreignKey);
        if (await queryRunner.hasColumn(pdfTable, pdfColumn)) {
          await queryRunner.dropColumn(pdfTable, pdfColumn);
        }
      }
      if (await queryRunner.hasColumn(pdfTable, 'documentVersion')) {
        await queryRunner.dropColumn(pdfTable, 'documentVersion');
      }
    }
  }
}
