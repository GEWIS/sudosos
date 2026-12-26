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
  CloseDeletedPointOfSaleUsers1798700000000,
} from '../../src/migrations/1798700000000-close-deleted-point-of-sale-users';
import KeyAuthenticator from '../../src/entity/authenticator/key-authenticator';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import User, { UserType } from '../../src/entity/user/user';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Close deleted point of sale users migration', () => {
  const migration = new CloseDeletedPointOfSaleUsers1798700000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    await runner.release();
    await finishTestDB(db);
  });

  const createPointOfSaleUser = async (owner: User, deletedAt?: Date): Promise<User> => {
    const user = await User.save({
      firstName: 'Point of Sale', type: UserType.POINT_OF_SALE, active: true, canGoIntoDebt: true, tosRequired: false,
    } as User);
    await PointOfSale.save({ owner, user, deletedAt } as PointOfSale);
    await KeyAuthenticator.save({ userId: user.id, hash: 'hash' } as KeyAuthenticator);
    return user;
  };

  it('closes the users of deleted points of sale only', async () => {
    const owner = await User.save({ firstName: 'Organ', type: UserType.ORGAN, active: true } as User);
    const deletedPosUser = await createPointOfSaleUser(owner, new Date());
    const livePosUser = await createPointOfSaleUser(owner);

    await migration.up(runner);

    const closed = await User.findOneBy({ id: deletedPosUser.id });
    expect(closed).to.include({ deleted: true, active: false, canGoIntoDebt: false });
    expect(await KeyAuthenticator.existsBy({ userId: deletedPosUser.id })).to.be.false;

    const live = await User.findOneBy({ id: livePosUser.id });
    expect(live).to.include({ deleted: false, active: true, canGoIntoDebt: true });
    expect(await KeyAuthenticator.existsBy({ userId: livePosUser.id })).to.be.true;

    const reloadedOwner = await User.findOneBy({ id: owner.id });
    expect(reloadedOwner).to.include({ deleted: false, active: true });
  });
});
