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
import ProductCategory from '../../src/entity/product/product-category';
import {
  DropProductCategoryClosure1798100000000,
} from '../../src/migrations/1798100000000-drop-product-category-closure';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Drop product category closure migration', () => {
  const migration = new DropProductCategoryClosure1798100000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    await migration.up(runner);
    await runner.release();
    await finishTestDB(db);
  });

  it('recreates and backfills product_category_closure on down and drops it on up', async () => {
    const alcohol = await ProductCategory.save({ name: 'Alcohol' } as ProductCategory);
    const beer = await ProductCategory.save({ name: 'Beer', parent: alcohol } as ProductCategory);
    const darkBeers = await ProductCategory.save({
      name: 'Dark beers',
      parent: beer,
    } as ProductCategory);

    await migration.down(runner);
    expect(await runner.hasTable('product_category_closure')).to.be.true;

    const closureRows: Array<{ id_ancestor: number; id_descendant: number }> = await runner.query(
      'SELECT `id_ancestor`, `id_descendant` FROM `product_category_closure`',
    );
    expect(closureRows).to.deep.equalInAnyOrder([
      { id_ancestor: alcohol.id, id_descendant: alcohol.id },
      { id_ancestor: beer.id, id_descendant: beer.id },
      { id_ancestor: alcohol.id, id_descendant: beer.id },
      { id_ancestor: darkBeers.id, id_descendant: darkBeers.id },
      { id_ancestor: beer.id, id_descendant: darkBeers.id },
      { id_ancestor: alcohol.id, id_descendant: darkBeers.id },
    ]);

    await migration.up(runner);
    expect(await runner.hasTable('product_category_closure')).to.be.false;

    // Product categories themselves remain untouched
    const remaining = await ProductCategory.find({ relations: { parent: true } });
    expect(remaining).to.have.lengthOf(3);
  });
});
