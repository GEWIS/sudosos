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
  ProductCategorySoftDelete1798300000000,
} from '../../src/migrations/1798300000000-product-category-soft-delete';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Product category soft delete migration', () => {
  const migration = new ProductCategorySoftDelete1798300000000();
  let db: DataSource;
  let runner: QueryRunner;

  const insert = (name: string) => runner.query(
    'INSERT INTO `product_category` (`name`, `version`) VALUES (?, 1)', [name],
  );
  const countByName = async (name: string) => {
    const rows = await runner.query('SELECT `id` FROM `product_category` WHERE `name` = ?', [name]);
    return rows.length;
  };

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('product_category', 'deletedAt'))) {
      await migration.up(runner);
    }
    await runner.query('DELETE FROM `product_category`');
    await runner.release();
    await finishTestDB(db);
  });

  it('restores unique names on down and allows duplicates with deletedAt on up', async () => {
    await insert('Soft drinks');

    await migration.down(runner);
    expect(await runner.hasColumn('product_category', 'deletedAt')).to.be.false;
    const duplicate = await insert('Soft drinks').then((): unknown => null, (e: unknown) => e);
    expect(duplicate).to.be.instanceOf(Error);

    await migration.up(runner);
    expect(await runner.hasColumn('product_category', 'deletedAt')).to.be.true;
    const rows = await runner.query('SELECT `deletedAt` FROM `product_category` WHERE `name` = ?', ['Soft drinks']);
    expect(rows).to.deep.equal([{ deletedAt: null }]);

    await insert('Soft drinks');
    expect(await countByName('Soft drinks')).to.equal(2);
  });

  it('refuses to go down while two categories share a name', async () => {
    expect(await countByName('Soft drinks')).to.equal(2);

    const error = await migration.down(runner).then((): Error | null => null, (e: Error) => e);
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.contain('Soft drinks');
    expect(await runner.hasColumn('product_category', 'deletedAt')).to.be.true;
  });
});
