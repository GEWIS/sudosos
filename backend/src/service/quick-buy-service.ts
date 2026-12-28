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
 * @module catalogue/point-of-sale
 */

import { IsNull, SelectQueryBuilder } from 'typeorm';
import WithManager from '../database/with-manager';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import QuickBuySpot from '../entity/point-of-sale/quick-buy-spot';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import User, { UserType } from '../entity/user/user';
import { QuickBuyResponse } from '../controller/response/quick-buy-response';
import { lockRows, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { DailyPurchases, placeProducts, scoreProducts } from '../helpers/quick-buy';
import { toMySQLString } from '../helpers/timestamps';
import UserService from './user-service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** After two years a purchase counts for less than 0.004. */
const OWN_HISTORY_DAYS = 2 * 365;
const SALES_HISTORY_DAYS = 90;

/** The containers that hold each product of a point of sale, lowest id first. */
type Assortment = Map<number, number[]>;

/** The day of a stored timestamp. It is a string on every database, unlike the result of `DATE()`. */
const PURCHASE_DAY = 'SUBSTR(sale.createdAt, 1, 10)';

/**
 * The quick-buy dock of a self-service point of sale: the products someone usually buys, each in a fixed spot.
 *
 * Own purchases are only read for people who allow extensive data processing. Everyone else gets the popular
 * products of the point of sale, on a dock they share.
 */
export default class QuickBuyService extends WithManager {
  /**
   * Returns the dock of a user at a point of sale. Reading it saves nothing.
   * @param userId - The user in front of the point of sale.
   * @param pointOfSaleId - Where they signed in.
   * @returns The dock, or undefined when the user is deleted or inactive.
   */
  public async getQuickBuy(userId: number, pointOfSaleId: number): Promise<QuickBuyResponse | undefined> {
    const user = await this.getActiveUser(userId);
    if (!user) return undefined;

    const personal = QuickBuyService.hasPersonalDock(user);
    const assortment = await this.getAssortment(pointOfSaleId);
    const { personal: personalScores, shared: sharedScores } = await this.getScores(
      assortment, pointOfSaleId, personal ? userId : null,
    );
    const scores = personal ? personalScores! : sharedScores;
    const placed = placeProducts(scores, await this.getSpots(pointOfSaleId, personal ? userId : null));
    const lastContainers = personal ? await this.getLastContainers(userId, placed) : new Map<number, number>();

    return {
      personal,
      spots: placed.flatMap((productId, spot) => {
        if (productId === null) return [];
        const containers = assortment.get(productId)!;
        const last = lastContainers.get(productId);
        const containerId = last !== undefined && containers.includes(last) ? last : containers[0];
        return [{ spot, containerId, productId }];
      }),
    };
  }

  /**
   * Saves the docks as they were just before a purchase: the one of the buyer, if they have one, and the
   * shared one of the point of sale.
   *
   * Consent can be withdrawn after the purchase, so the buyer is locked and checked again before their dock
   * is saved. Otherwise it could bring back spots that were just deleted.
   * @param userId - The user who bought something for themselves.
   * @param pointOfSaleId - The self-service point of sale they bought it at.
   * @param transactionId - The purchase, which must not count yet.
   */
  public async saveAfterPurchase(userId: number, pointOfSaleId: number, transactionId: number): Promise<void> {
    const user = await this.getActiveUser(userId);
    const assortment = await this.getAssortment(pointOfSaleId);
    const wantPersonal = user !== undefined && QuickBuyService.hasPersonalDock(user);
    const { personal: personalScores, shared: sharedScores } = await this.getScores(
      assortment, pointOfSaleId, wantPersonal ? userId : null, transactionId,
    );

    await runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      await lockRows(manager, PointOfSale, [pointOfSaleId]);
      if (!await manager.existsBy(PointOfSale, { id: pointOfSaleId })) return;

      const service = new QuickBuyService(manager);
      const lockedUser = await service.getActiveUser(userId);
      if (personalScores && lockedUser && QuickBuyService.hasPersonalDock(lockedUser)) {
        await service.saveSpots(pointOfSaleId, userId, personalScores);
      }
      await service.saveSpots(pointOfSaleId, null, sharedScores);
    });
  }

  /**
   * Forgets the personal docks of a user at every point of sale.
   */
  public async deleteSpotsOfUser(userId: number): Promise<void> {
    await this.manager.delete(QuickBuySpot, { userId });
  }

  /**
   * Forgets every dock of a point of sale.
   */
  public async deleteSpotsOfPointOfSale(pointOfSaleId: number): Promise<void> {
    await this.manager.delete(QuickBuySpot, { pointOfSaleId });
  }

  /** Several people can use an invoice account, and it cannot give consent itself. */
  private static hasPersonalDock(user: User): boolean {
    return user.extensiveDataProcessing && user.type !== UserType.INVOICE;
  }

  private async getActiveUser(userId: number): Promise<User | undefined> {
    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId }));
    return user?.active ? user : undefined;
  }

  private async getSpots(pointOfSaleId: number, userId: number | null): Promise<QuickBuySpot[]> {
    return this.manager.findBy(QuickBuySpot, { pointOfSaleId, userId: userId ?? IsNull() });
  }

  /**
   * Updates the stored spots of one dock. Callers must hold a lock on the point of sale (and user, when
   * personal), because SQL unique indexes allow duplicate rows with a null `userId`.
   */
  private async saveSpots(
    pointOfSaleId: number, userId: number | null, scores: Map<number, number>,
  ): Promise<void> {
    const rows = new Map((await this.getSpots(pointOfSaleId, userId)).map((row) => [row.productId, row]));
    const placed = placeProducts(scores, [...rows.values()]);

    const changed = [...rows.values()].filter((row) => row.onDock && !placed.includes(row.productId));
    for (const row of changed) row.onDock = false;
    placed.forEach((productId, spot) => {
      if (productId === null) return;
      const row = rows.get(productId);
      if (row?.onDock && row.spot === spot) return;
      changed.push(Object.assign(row ?? new QuickBuySpot(), {
        pointOfSaleId, userId, productId, spot, onDock: true,
      }));
    });
    if (changed.length > 0) await this.manager.save(QuickBuySpot, changed);
  }

  private async getAssortment(pointOfSaleId: number): Promise<Assortment> {
    const rows = await this.manager.createQueryBuilder(PointOfSaleRevision, 'revision')
      .innerJoin(
        'revision.pointOfSale', 'pointOfSale',
        'pointOfSale.currentRevision = revision.revision AND pointOfSale.deletedAt IS NULL',
      )
      .innerJoin('revision.containers', 'containerRevision')
      .innerJoin('containerRevision.container', 'container', 'container.deletedAt IS NULL')
      .innerJoin('containerRevision.products', 'productRevision')
      .innerJoin('productRevision.product', 'product', 'product.deletedAt IS NULL')
      .where('revision.pointOfSaleId = :pointOfSaleId', { pointOfSaleId })
      .select('product.id', 'productId')
      .addSelect('container.id', 'containerId')
      .orderBy('container.id', 'ASC')
      .getRawMany<{ productId: number, containerId: number }>();

    const assortment: Assortment = new Map();
    for (const { productId, containerId } of rows) {
      assortment.set(productId, [...(assortment.get(productId) ?? []), containerId]);
    }
    return assortment;
  }

  /**
   * Scores the products of a point of sale for both the shared popular dock and, when a user is given,
   * their personal dock, sharing the point-of-sale queries between both.
   * @param assortment - The products to score.
   * @param pointOfSaleId - The point of sale whose recent sales count.
   * @param userId - Whose own purchases count, or null for only the shared popular scores.
   * @param excludedTransactionId - A purchase to leave out.
   */
  private async getScores(
    assortment: Assortment, pointOfSaleId: number, userId: number | null, excludedTransactionId?: number,
  ): Promise<{ personal?: Map<number, number>, shared: Map<number, number> }> {
    if (assortment.size === 0) {
      return { personal: userId === null ? undefined : new Map(), shared: new Map() };
    }

    const now = new Date();
    const own = userId === null ? [] : await QuickBuyService.getDailyPurchases(
      this.selfPurchases(now, OWN_HISTORY_DAYS, excludedTransactionId)
        .andWhere('sale.fromId = :userId', { userId }),
      now,
    );
    const sales = this.selfPurchases(now, SALES_HISTORY_DAYS, excludedTransactionId)
      .innerJoin('sale.from', 'buyer', 'buyer.type != :posType', { posType: UserType.POINT_OF_SALE })
      .andWhere('sale.pointOfSalePointOfSaleId = :pointOfSaleId', { pointOfSaleId });
    const buyers = await sales.clone()
      .select('item.productProductId', 'productId')
      .addSelect('COUNT(DISTINCT sale.fromId)', 'buyers')
      .groupBy('item.productProductId')
      .getRawMany<{ productId: number, buyers: string | number }>();

    const onSale = ({ productId }: DailyPurchases) => assortment.has(productId);
    const recentSales = (await QuickBuyService.getDailyPurchases(sales, now)).filter(onSale);
    const buyerCounts = new Map(buyers.map((row) => [row.productId, Number(row.buyers)]));
    return {
      personal: userId === null ? undefined : scoreProducts(own.filter(onSale), recentSales, buyerCounts),
      shared: scoreProducts([], recentSales, buyerCounts),
    };
  }

  /**
   * Purchases people made for themselves. What a cashier rings up says who sold it, and a round on someone
   * else's account says little about that person.
   */
  private selfPurchases(
    now: Date, days: number, excludedTransactionId?: number,
  ): SelectQueryBuilder<SubTransactionRow> {
    const query = this.manager.createQueryBuilder(SubTransactionRow, 'item')
      .innerJoin('item.subTransaction', 'part')
      .innerJoin('part.transaction', 'sale')
      .where('sale.fromId = sale.createdById')
      .andWhere('sale.createdAt >= :since', { since: toMySQLString(new Date(now.getTime() - days * DAY_MS)) });
    if (excludedTransactionId !== undefined) {
      query.andWhere('sale.id != :excludedTransactionId', { excludedTransactionId });
    }
    return query;
  }

  private static async getDailyPurchases(
    purchases: SelectQueryBuilder<SubTransactionRow>, now: Date,
  ): Promise<DailyPurchases[]> {
    const rows = await purchases.clone()
      .select('item.productProductId', 'productId')
      .addSelect(PURCHASE_DAY, 'day')
      .addSelect('COUNT(DISTINCT sale.id)', 'purchases')
      .groupBy('item.productProductId')
      .addGroupBy(PURCHASE_DAY)
      .getRawMany<{ productId: number, day: string, purchases: string | number }>();
    const today = Date.parse(toMySQLString(now).slice(0, 10));
    return rows.map((row) => ({
      productId: row.productId,
      daysAgo: Math.max(0, (today - Date.parse(row.day)) / DAY_MS),
      purchases: Number(row.purchases),
    }));
  }

  /** The container each product on the dock was last bought from. */
  private async getLastContainers(userId: number, placed: (number | null)[]): Promise<Map<number, number>> {
    const productIds = placed.filter((productId) => productId !== null);
    if (productIds.length === 0) return new Map();

    const rows = await this.selfPurchases(new Date(), OWN_HISTORY_DAYS)
      .andWhere('sale.fromId = :userId', { userId })
      .andWhere('item.productProductId IN (:...productIds)', { productIds })
      .select('item.productProductId', 'productId')
      .addSelect('part.containerContainerId', 'containerId')
      .addSelect('MAX(sale.id)', 'lastId')
      .groupBy('item.productProductId')
      .addGroupBy('part.containerContainerId')
      .orderBy('lastId', 'ASC')
      // Lower container id comes last so it wins in `new Map(...)`, matching the grid fallback.
      .addOrderBy('part.containerContainerId', 'DESC')
      .getRawMany<{ productId: number, containerId: number }>();
    return new Map(rows.map((row) => [row.productId, row.containerId]));
  }
}
