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

import { expect } from 'chai';
import { DataSource, QueryRunner } from 'typeorm';
import Database from '../../src/database/database';
import {
  FineReferenceBalance1797900000000,
  parseFineDescriptionBalance,
} from '../../src/migrations/1797900000000-fine-reference-balance';
import User, { UserType } from '../../src/entity/user/user';
import Fine from '../../src/entity/fine/fine';
import { FineSeeder } from '../seed';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Fine reference balance migration', () => {
  describe('parseFineDescriptionBalance', () => {
    it('reads the en-US format', () => {
      expect(parseFineDescriptionBalance('Fine for balance of -€12.34 on 1/30/2021.')).to.equal(-1234);
      expect(parseFineDescriptionBalance('Fine for balance of -€1,234.56 on 1/30/2021.')).to.equal(-123456);
    });
    it('reads the nl-NL format', () => {
      expect(parseFineDescriptionBalance('Fine for balance of €\u00a0-12,34 on 30-1-2021.')).to.equal(-1234);
      expect(parseFineDescriptionBalance('Fine for balance of €\u00a0-1.234,56 on 30-1-2021.')).to.equal(-123456);
    });
    it('reads positive balances and the Unicode minus sign', () => {
      expect(parseFineDescriptionBalance('Fine for balance of €4.50 on 1/30/2021.')).to.equal(450);
      expect(parseFineDescriptionBalance('Fine for balance of €\u00a0\u221212,34 on 30-1-2021.')).to.equal(-1234);
    });
    it('normalizes negative zero to zero', () => {
      expect(Object.is(parseFineDescriptionBalance('Fine for balance of -€0.00 on 1/30/2021.'), 0)).to.be.true;
      expect(Object.is(parseFineDescriptionBalance('Fine for balance of €\u00a0-0,00 on 30-1-2021.'), 0)).to.be.true;
    });
    it('returns null for other descriptions', () => {
      expect(parseFineDescriptionBalance(null)).to.be.null;
      expect(parseFineDescriptionBalance('Seeded fine')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of a lot on 1/30/2021.')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of €12 on 1/30/2021.')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of -€-12.34 on 1/30/2021.')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of 2021-01-01 €12.34 on 1/30/2021.')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of €12.34.56 on 1/30/2021.')).to.be.null;
      expect(parseFineDescriptionBalance('Fine for balance of -€99,999,999.99 on 1/30/2021.')).to.be.null;
    });
  });

  describe('up and down', () => {
    const migration = new FineReferenceBalance1797900000000();
    let db: DataSource;
    let runner: QueryRunner;

    beforeAll(async () => {
      db = await Database.initialize();
      await truncateAllTables(db);
      runner = db.createQueryRunner();
      await runner.connect();
    });

    afterAll(async () => {
      if (!await runner.hasColumn('fine', 'referenceBalance')) {
        await migration.up(runner);
      }
      await runner.release();
      await finishTestDB(db);
    });

    it('backfills referenceBalance from the transfer description without touching updatedAt', async () => {
      const user = await User.save({
        firstName: 'Fined', lastName: 'User', type: UserType.MEMBER, active: true,
      } as User);
      const seeder = new FineSeeder();
      const { fine: parsable, fineTransfer } = await seeder.init(user, user);
      const { fine: unparsable } = await seeder.init(user, user);
      const originalUpdatedAt = new Date('2021-01-30T12:00:00.000Z');
      await Fine.createQueryBuilder()
        .update()
        .set({ updatedAt: originalUpdatedAt })
        .where('id = :id', { id: parsable.id })
        .execute();
      await runner.query(
        'UPDATE `transfer` SET `description` = ? WHERE `id` = ?',
        ['Fine for balance of €\u00a0-27,50 on 30-1-2021.', fineTransfer.id],
      );

      await migration.down(runner);
      expect((await runner.getTable('fine')).findColumnByName('referenceBalance')).to.be.undefined;

      await migration.up(runner);
      const reloaded = await Fine.find({ where: [{ id: parsable.id }, { id: unparsable.id }] });
      const byId = new Map(reloaded.map((f) => [f.id, f]));
      expect(byId.get(parsable.id).referenceBalance.getAmount()).to.equal(-2750);
      expect(byId.get(parsable.id).updatedAt.getTime()).to.equal(originalUpdatedAt.getTime());
      expect(byId.get(unparsable.id).referenceBalance).to.be.null;
    });
  });
});
