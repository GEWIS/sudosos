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
import { And, EntityManager, EntityTarget, In, Not, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import WrappedResponse from '../controller/response/wrapped-response';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import Wrapped, { WrappedProduct } from '../entity/wrapped';
import User, { UserType } from '../entity/user/user';
import Transaction from '../entity/transactions/transaction';
import SubTransaction from '../entity/transactions/sub-transaction';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import Transfer from '../entity/transactions/transfer';
import Product from '../entity/product/product';
import ProductRevision from '../entity/product/product-revision';
import ProductCategory from '../entity/product/product-category';
import ProductImage from '../entity/file/product-image';
import WrappedOrganMember from '../entity/wrapped/wrapped-organ-member';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import StripeDeposit from '../entity/stripe/stripe-deposit';
import Fine from '../entity/fine/fine';
import UserFineGroup from '../entity/fine/userFineGroup';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import Config from '../config';
import { utcToDate } from '../helpers/timestamps';
import UserService from './user-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

export interface UpdateWrappedParameters {
  ids?: number[],
  year?: number,
}

const DAY_MS = 24 * 60 * 60 * 1000;
const INSERT_CHUNK_SIZE = 250;
const TOP_PRODUCT_COUNT = 5;

/**
 * A Wrapped day runs from 06:00 to 06:00, so a night out counts as a single day.
 */
export const DAY_START_HOUR = 6;

/**
 * Daytime ends at 16:30, in minutes after midnight. It starts with the Wrapped day, at 06:00.
 */
const DAYTIME_END_MINUTE = 16 * 60 + 30;

interface Period {
  year: number;
  start: Date;
  end: Date;
  days: number;
}

interface Purchase {
  userId: number;
  createdAt: Date;
  selfService: boolean;
  items: number;
  total: number;
}

interface ProductPurchase {
  userId: number;
  productId: number;
  categoryId: number;
  count: number;
  alcoholicCount: number;
  total: number;
}

interface Round {
  items: number;
  total: number;
  date: Date;
}

interface Statistics {
  transactionCount: number;
  totalSpent: number;
  borrelSpent: number;
  heatmap: number[];
  hours: number[];
  daytimeCount: number;
  biggestRound: Round | null;
  itemCount: number;
  alcoholicItemCount: number;
  products: Map<number, { count: number, total: number }>;
  categories: Map<number, number>;
}

interface ComputedWrapped {
  rows: Wrapped[];
  organMembers: WrappedOrganMember[];
}

interface CountAndTotal {
  count: number;
  total: number;
}

/**
 * Sales of one seller at the points of sale of one organ.
 */
interface Seller {
  organId: number;
  sellerId: number;
  transactionCount: number;
  customerCount: number;
  turnover: number;
}

const isEligible = (alias: string) => `${alias}.deleted = 0 AND ${alias}.active = 1 AND ${alias}.extensiveDataProcessing = 1`;

const toDinero = (amount: number) => DineroTransformer.Instance.from(amount);

/**
 * Computes the yearly "Wrapped" statistics of users.
 */
export default class WrappedService extends WithManager {
  /**
   * Wrapped is about the current year, except in January, when it is about the year that just ended.
   */
  public static currentYear(now = new Date()): number {
    return Config.get().wrapped.year ?? (now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
  }

  /**
   * Get the Wrapped of a user for the given year, or their most recent one.
   */
  public async getWrappedForUser(userId: number, year?: number): Promise<Wrapped | undefined> {
    const wrapped = await this.manager.findOne(Wrapped, {
      where: { userId, year },
      order: { year: 'DESC' },
      relations: { organs: { organ: true } },
    });
    return wrapped ?? undefined;
  }

  /**
   * Get the current Wrapped of a user, computing it when it does not exist yet.
   * Returns undefined for users that cannot have a Wrapped.
   * @param userId - The user whose Wrapped to get.
   * @param actor - The user requesting the Wrapped, recorded in the audit log.
   */
  public async ensureWrappedForUser(userId: number, actor: User): Promise<Wrapped | undefined> {
    const year = WrappedService.currentYear();
    const existing = await this.getWrappedForUser(userId, year);
    if (existing) return existing;

    // Computing reads everyone's purchases, so refuse first.
    if ((await this.getEligibleUserIds([userId])).length === 0) return undefined;

    const { rows, organMembers } = await this.compute(WrappedService.getPeriod(year), [userId]);
    if (rows.length === 0) return undefined;

    return runInSerialTransaction(this.manager, async (manager) => {
      const service = new WrappedService(manager);
      // An exclusive lock, so the second of two simultaneous requests finds the row of the first.
      const eligibleIds = await service.getEligibleUserIds([userId], 'pessimistic_write');
      if (eligibleIds.length === 0) return undefined;
      const madeMeanwhile = await service.getWrappedForUser(userId, year);
      if (madeMeanwhile) return madeMeanwhile;

      await WrappedService.insertRows(manager, Wrapped, rows);
      await WrappedService.insertRows(manager, WrappedOrganMember, organMembers);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_COMPUTE_WRAPPED,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: { year },
      });
      return service.getWrappedForUser(userId, year);
    });
  }

  /**
   * Remove the Wrapped and the organ rankings of a user, of all years.
   */
  public async deleteWrappedForUser(userId: number): Promise<void> {
    await this.manager.delete(WrappedOrganMember, { userId });
    await this.manager.delete(Wrapped, { userId });
  }

  public static asWrappedResponse(data: Wrapped): WrappedResponse {
    return {
      userId: data.userId,
      year: data.year,
      transactions: {
        transactionCount: data.transactionCount,
        previousTransactionCount: data.previousTransactionCount,
        transactionPercentile: data.transactionPercentile,
        transactionMaxDate: data.transactionMaxDate?.toISOString(),
        transactionMaxAmount: data.transactionMaxAmount,
        transactionHeatmap: data.transactionHeatmap,
        hourHistogram: data.hourHistogram,
        daytimeTransactionCount: data.daytimeTransactionCount,
      },
      totalSpent: data.totalSpent.toObject(),
      previousTotalSpent: data.previousTotalSpent.toObject(),
      borrelSpent: data.borrelSpent.toObject(),
      spentPercentile: data.spentPercentile,
      itemCount: data.itemCount,
      alcoholicItemCount: data.alcoholicItemCount,
      distinctProducts: data.distinctProducts,
      topProducts: data.topProducts.map((product) => ({
        ...product,
        totalInclVat: toDinero(product.totalInclVat).toObject(),
      })),
      categories: data.categories.map((category) => ({
        ...category,
        totalInclVat: toDinero(category.totalInclVat).toObject(),
      })),
      biggestRound: data.biggestRoundDate ? {
        items: data.biggestRoundItems,
        totalInclVat: data.biggestRoundSpent.toObject(),
        date: data.biggestRoundDate.toISOString(),
      } : undefined,
      topUps: { count: data.topUpCount, total: data.topUpTotal.toObject() },
      fines: { count: data.fineCount, total: data.fineTotal.toObject() },
      syncedFrom: data.syncedFrom.toISOString(),
      syncedTo: data.syncedTo.toISOString(),
      organs: (data.organs ?? []).map((member) => ({
        organId: member.organId,
        organ: UserService.asBaseUserResponse(member.organ, false),
        ordinalTransactionCreated: member.ordinalTransactionCreated,
        ordinalTurnoverCreated: member.ordinalTurnoverCreated,
        transactionsCreated: member.transactionsCreated,
        turnoverCreated: member.turnoverCreated.toObject(),
        customersServed: member.customersServed,
        sellerCount: member.sellerCount,
      })),
    };
  }

  /**
   * Recompute the Wrapped of all eligible users, or only of the users in `params.ids`.
   * Percentiles and seller rankings are always relative to all eligible users.
   *
   * Users can withdraw their consent while this computes, so it checks again who is eligible when
   * it saves. Call it outside a transaction: inside one, MariaDB may refuse that check because a
   * user changed since the transaction's first read.
   */
  public async updateWrapped(params: UpdateWrappedParameters = {}): Promise<void> {
    const ids = params.ids?.length ? params.ids : undefined;
    const period = WrappedService.getPeriod(params.year ?? WrappedService.currentYear());
    const { rows, organMembers } = await this.compute(period, ids);

    await runInSerialTransaction(this.manager, async (manager) => {
      // A shared lock blocks changes to the users, but not purchases that only refer to them.
      const eligibleIds = new Set(await new WrappedService(manager).getEligibleUserIds(ids, 'pessimistic_read'));
      const computedIds = new Set(rows.map((row) => row.userId));
      // Users who became eligible after the computation may have requested their Wrapped already.
      const newlyEligible = [...eligibleIds].filter((id) => !computedIds.has(id));
      const scope = { year: period.year, userId: And(Not(In(newlyEligible)), ...(ids ? [In(ids)] : [])) };

      await manager.delete(WrappedOrganMember, scope);
      await manager.delete(Wrapped, scope);
      await WrappedService.insertRows(manager, Wrapped, rows.filter((row) => eligibleIds.has(row.userId)));
      await WrappedService.insertRows(
        manager, WrappedOrganMember, organMembers.filter((member) => eligibleIds.has(member.userId)),
      );
    });
  }

  /**
   * Compute without saving. The transaction makes all queries see the same data and locks no users.
   */
  private compute(period: Period, ids?: number[]): Promise<ComputedWrapped> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const service = new WrappedService(manager);
      return {
        rows: await service.computeWrapped(period, ids),
        organMembers: await service.computeOrganMembers(period, ids),
      };
    });
  }

  /**
   * Add up the purchases of each of the given users.
   */
  private static collectStatistics(
    period: Period, userIds: number[], purchases: Purchase[], productPurchases: ProductPurchase[],
  ): Map<number, Statistics> {
    const statistics = new Map<number, Statistics>();
    for (const userId of userIds) {
      statistics.set(userId, {
        transactionCount: 0,
        totalSpent: 0,
        borrelSpent: 0,
        heatmap: new Array(period.days).fill(0),
        hours: new Array(24).fill(0),
        daytimeCount: 0,
        biggestRound: null,
        itemCount: 0,
        alcoholicItemCount: 0,
        products: new Map(),
        categories: new Map(),
      });
    }

    for (const purchase of purchases) {
      const stats = statistics.get(purchase.userId);
      const { createdAt, items, total } = purchase;
      stats.transactionCount += 1;
      stats.totalSpent += total;
      if (!purchase.selfService) stats.borrelSpent += total;
      stats.heatmap[WrappedService.dayOf(createdAt, period)] += 1;
      stats.hours[createdAt.getHours()] += 1;
      const minute = createdAt.getHours() * 60 + createdAt.getMinutes();
      if (minute >= DAY_START_HOUR * 60 && minute < DAYTIME_END_MINUTE) stats.daytimeCount += 1;
      const biggest = stats.biggestRound;
      if (!biggest || items > biggest.items || (items === biggest.items && total > biggest.total)) {
        stats.biggestRound = { items, total, date: createdAt };
      }
    }

    for (const purchase of productPurchases) {
      const stats = statistics.get(purchase.userId);
      const product = stats.products.get(purchase.productId) ?? { count: 0, total: 0 };
      stats.products.set(purchase.productId, {
        count: product.count + purchase.count,
        total: product.total + purchase.total,
      });
      stats.categories.set(purchase.categoryId, (stats.categories.get(purchase.categoryId) ?? 0) + purchase.total);
      stats.itemCount += purchase.count;
      stats.alcoholicItemCount += purchase.alcoholicCount;
    }

    return statistics;
  }

  private async computeWrapped(period: Period, ids?: number[]): Promise<Wrapped[]> {
    const userIds = await this.getEligibleUserIds(ids);
    const purchases = await this.getPurchases(period, ids);
    const productPurchases = await this.getProductPurchases(period, ids);
    const statistics = WrappedService.collectStatistics(period, userIds, purchases, productPurchases);

    const totals = ids
      ? await this.getTotals(period)
      : [...statistics].map(([userId, stats]) => ({ userId, ...stats })).filter((p) => p.transactionCount > 0);
    const transactionPercentiles = WrappedService.computePercentiles(
      new Map(totals.map((p) => [p.userId, p.transactionCount])),
    );
    const spentPercentiles = WrappedService.computePercentiles(
      new Map(totals.map((p) => [p.userId, p.totalSpent])),
    );
    const previousTotals = new Map(
      (await this.getTotals(WrappedService.getPeriod(period.year - 1), ids)).map((p) => [p.userId, p]),
    );

    const topProducts = await this.computeTopProducts(period, statistics, productPurchases, ids);
    const categoryNames = await this.getCategoryNames();
    const topUps = await this.getTopUps(period, ids);
    const fines = await this.getFines(period, ids);

    const syncedTo = new Date();
    const none: CountAndTotal = { count: 0, total: 0 };
    return [...statistics].map(([userId, stats]) => {
      const transactionMaxAmount = Math.max(...stats.heatmap);
      const topUp = topUps.get(userId) ?? none;
      const fine = fines.get(userId) ?? none;
      return Object.assign(new Wrapped(), {
        userId,
        year: period.year,
        transactionCount: stats.transactionCount,
        previousTransactionCount: previousTotals.get(userId)?.transactionCount ?? 0,
        transactionPercentile: transactionPercentiles.get(userId) ?? 100,
        transactionMaxDate: transactionMaxAmount > 0
          ? new Date(period.year, 0, 1 + stats.heatmap.indexOf(transactionMaxAmount))
          : null,
        transactionMaxAmount,
        transactionHeatmap: stats.heatmap,
        hourHistogram: stats.hours,
        daytimeTransactionCount: stats.daytimeCount,
        totalSpent: toDinero(stats.totalSpent),
        previousTotalSpent: toDinero(previousTotals.get(userId)?.totalSpent ?? 0),
        borrelSpent: toDinero(stats.borrelSpent),
        spentPercentile: spentPercentiles.get(userId) ?? 100,
        itemCount: stats.itemCount,
        alcoholicItemCount: stats.alcoholicItemCount,
        distinctProducts: stats.products.size,
        topProducts: topProducts.get(userId),
        categories: [...stats.categories]
          .map(([id, totalInclVat]) => ({ id, name: categoryNames.get(id), totalInclVat }))
          .sort((a, b) => b.totalInclVat - a.totalInclVat),
        biggestRoundItems: stats.biggestRound?.items ?? 0,
        biggestRoundSpent: toDinero(stats.biggestRound?.total ?? 0),
        biggestRoundDate: stats.biggestRound?.date ?? null,
        topUpCount: topUp.count,
        topUpTotal: toDinero(topUp.total),
        fineCount: fine.count,
        fineTotal: toDinero(fine.total),
        syncedFrom: period.start,
        syncedTo,
      });
    });
  }

  /**
   * The most bought products of each user, each ranked among all eligible buyers of that product.
   */
  private async computeTopProducts(
    period: Period, statistics: Map<number, Statistics>, productPurchases: ProductPurchase[], ids?: number[],
  ): Promise<Map<number, WrappedProduct[]>> {
    const favourites = new Map([...statistics].map(([userId, stats]) => [
      userId,
      [...stats.products]
        .sort(([aId, a], [bId, b]) => b.count - a.count || b.total - a.total || aId - bId)
        .slice(0, TOP_PRODUCT_COUNT),
    ]));
    const productIds = [...new Set([...favourites.values()].flatMap((products) => products.map(([id]) => id)))];
    const products = await this.getProducts(productIds);

    const buyerCounts = new Map<number, Map<number, number>>();
    for (const purchase of ids ? await this.getProductPurchases(period) : productPurchases) {
      const counts = buyerCounts.get(purchase.productId) ?? new Map<number, number>();
      counts.set(purchase.userId, (counts.get(purchase.userId) ?? 0) + purchase.count);
      buyerCounts.set(purchase.productId, counts);
    }

    return new Map([...favourites].map(([userId, favouriteProducts]) => [
      userId,
      favouriteProducts.map(([id, { count, total }]) => ({
        id,
        ...products.get(id),
        count,
        totalInclVat: total,
        rank: 1 + [...buyerCounts.get(id).values()].filter((other) => other > count).length,
      })),
    ]));
  }

  private static getPeriod(year: number): Period {
    return {
      year,
      start: new Date(year, 0, 1, DAY_START_HOUR),
      end: new Date(year + 1, 0, 1, DAY_START_HOUR),
      days: (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS,
    };
  }

  /**
   * Zero-based day of the Wrapped year a moment belongs to. Decided by local clock time, because a
   * day on which the clock changes does not have 24 hours.
   */
  private static dayOf(date: Date, period: Period): number {
    const day = date.getHours() < DAY_START_HOUR ? date.getDate() - 1 : date.getDate();
    return (Date.UTC(date.getFullYear(), date.getMonth(), day) - Date.UTC(period.year, 0, 1)) / DAY_MS;
  }

  /**
   * The top percentage each value falls in: 10 means only 10% of the values are at least as high.
   */
  private static computePercentiles(values: Map<number, number>): Map<number, number> {
    const sorted = [...values.values()].sort((a, b) => a - b);
    const lowerCount = new Map<number, number>();
    sorted.forEach((value, index) => {
      if (!lowerCount.has(value)) lowerCount.set(value, index);
    });

    return new Map([...values].map(([id, value]) => (
      [id, Number((100 * (1 - lowerCount.get(value) / sorted.length)).toFixed(2))]
    )));
  }

  /**
   * The eligible users, in ascending id order.
   * @param ids - Only return users with one of these ids.
   * @param lock - Lock the users for the rest of the open transaction, in the same order as
   * `lockRows`. Lock before any other read in that transaction, for the reason given there.
   */
  private async getEligibleUserIds(
    ids?: number[], lock?: 'pessimistic_read' | 'pessimistic_write',
  ): Promise<number[]> {
    const query = this.manager.createQueryBuilder(User, 'user')
      .select('user.id', 'id')
      .where(isEligible('user'))
      .orderBy('user.id', 'ASC');
    if (ids) query.andWhere('user.id IN (:...ids)', { ids });
    if (lock && !Config.get().database.isSqlite) query.setLock(lock);

    return (await query.getRawMany<{ id: number }>()).map((user) => user.id);
  }

  /**
   * Query over the product rows eligible users bought within the period.
   */
  private purchaseRows(period: Period, userIds?: number[]): SelectQueryBuilder<Transaction> {
    const query = this.manager.createQueryBuilder(Transaction, 't')
      .innerJoin(User, 'buyer', `buyer.id = t.fromId AND ${isEligible('buyer')}`)
      .innerJoin(SubTransaction, 'st', 'st.transactionId = t.id')
      .innerJoin(SubTransactionRow, 'str', 'str.subTransactionId = st.id')
      .innerJoin(ProductRevision, 'pr', 'pr.productId = str.productProductId AND pr.revision = str.productRevision')
      .where('t.createdAt >= :start AND t.createdAt < :end', { start: period.start, end: period.end });
    if (userIds) query.andWhere('t.fromId IN (:...userIds)', { userIds });

    return query;
  }

  private async getPurchases(period: Period, userIds?: number[]): Promise<Purchase[]> {
    const purchases = await this.purchaseRows(period, userIds)
      .innerJoin(
        PointOfSaleRevision, 'posr',
        'posr.pointOfSaleId = t.pointOfSalePointOfSaleId AND posr.revision = t.pointOfSaleRevision',
      )
      .select('t.fromId', 'userId')
      .addSelect('t.createdAt', 'createdAt')
      .addSelect('posr.useAuthentication', 'selfService')
      .addSelect('SUM(str.amount)', 'items')
      .addSelect('SUM(str.amount * pr.priceInclVat)', 'total')
      .groupBy('t.id')
      .addGroupBy('t.fromId')
      .addGroupBy('t.createdAt')
      .addGroupBy('posr.useAuthentication')
      .getRawMany<{ userId: number, createdAt: string | Date, selfService: number, items: string, total: string }>();

    return purchases.map((purchase) => ({
      userId: purchase.userId,
      createdAt: utcToDate(purchase.createdAt),
      selfService: Boolean(purchase.selfService),
      items: Number(purchase.items),
      total: Number(purchase.total),
    }));
  }

  private async getTotals(period: Period, userIds?: number[]) {
    const totals = await this.purchaseRows(period, userIds)
      .select('t.fromId', 'userId')
      .addSelect('COUNT(DISTINCT t.id)', 'transactionCount')
      .addSelect('SUM(str.amount * pr.priceInclVat)', 'totalSpent')
      .groupBy('t.fromId')
      .getRawMany<{ userId: number, transactionCount: string, totalSpent: string }>();

    return totals.map((user) => ({
      userId: user.userId,
      transactionCount: Number(user.transactionCount),
      totalSpent: Number(user.totalSpent),
    }));
  }

  private async getProductPurchases(period: Period, userIds?: number[]): Promise<ProductPurchase[]> {
    const query = this.purchaseRows(period, userIds)
      .select('t.fromId', 'userId')
      .addSelect('str.productProductId', 'productId')
      .addSelect('pr.categoryId', 'categoryId')
      .addSelect('SUM(str.amount)', 'count')
      .addSelect('SUM(CASE WHEN pr.alcoholPercentage > 0 THEN str.amount ELSE 0 END)', 'alcoholicCount')
      .addSelect('SUM(str.amount * pr.priceInclVat)', 'total')
      .groupBy('t.fromId')
      .addGroupBy('str.productProductId')
      .addGroupBy('pr.categoryId');

    const purchases = await query.getRawMany<
    Pick<ProductPurchase, 'userId' | 'productId' | 'categoryId'> & { count: string, alcoholicCount: string, total: string }
    >();
    return purchases.map((purchase) => ({
      ...purchase,
      count: Number(purchase.count),
      alcoholicCount: Number(purchase.alcoholicCount),
      total: Number(purchase.total),
    }));
  }

  private async getProducts(ids: number[]) {
    if (ids.length === 0) return new Map<number, Pick<WrappedProduct, 'name' | 'image'>>();

    const products = await this.manager.createQueryBuilder(ProductRevision, 'pr')
      .withDeleted()
      .innerJoin(Product, 'product', 'product.id = pr.productId AND product.currentRevision = pr.revision')
      .leftJoin(ProductImage, 'image', 'image.id = product.imageId')
      .select('pr.productId', 'id')
      .addSelect('pr.name', 'name')
      .addSelect('image.downloadName', 'image')
      .where('pr.productId IN (:...ids)', { ids })
      .getRawMany<{ id: number, name: string, image: string | null }>();

    return new Map(products.map(({ id, name, image }) => [id, { name, image: image ?? undefined }]));
  }

  private async getCategoryNames(): Promise<Map<number, string>> {
    // withDeleted: purchases from before a category was deleted still need its name.
    const categories = await this.manager.createQueryBuilder(ProductCategory, 'category')
      .withDeleted()
      .select('category.id', 'id')
      .addSelect('category.name', 'name')
      .getRawMany<{ id: number, name: string }>();

    return new Map(categories.map(({ id, name }) => [id, name]));
  }

  private getTopUps(period: Period, userIds?: number[]): Promise<Map<number, CountAndTotal>> {
    const query = this.manager.createQueryBuilder(StripeDeposit, 'deposit')
      .innerJoin(Transfer, 'transfer', 'transfer.id = deposit.transferId');

    return WrappedService.countAndTotalPerUser(
      query, { userId: 'transfer.toId', amount: 'transfer.amountInclVat', createdAt: 'transfer.createdAt' }, period, userIds,
    );
  }

  private getFines(period: Period, userIds?: number[]): Promise<Map<number, CountAndTotal>> {
    const query = this.manager.createQueryBuilder(Fine, 'fine')
      .innerJoin(UserFineGroup, 'fineGroup', 'fineGroup.id = fine.userFineGroupId');

    return WrappedService.countAndTotalPerUser(
      query, { userId: 'fineGroup.userId', amount: 'fine.amount', createdAt: 'fine.createdAt' }, period, userIds,
    );
  }

  private static async countAndTotalPerUser(
    query: SelectQueryBuilder<ObjectLiteral>,
    columns: { userId: string, amount: string, createdAt: string },
    period: Period,
    userIds?: number[],
  ): Promise<Map<number, CountAndTotal>> {
    query
      .innerJoin(User, 'user', `user.id = ${columns.userId} AND ${isEligible('user')}`)
      .select(columns.userId, 'userId')
      .addSelect('COUNT(*)', 'count')
      .addSelect(`SUM(${columns.amount})`, 'total')
      .where(`${columns.createdAt} >= :start AND ${columns.createdAt} < :end`, { start: period.start, end: period.end })
      .groupBy(columns.userId);
    if (userIds) query.andWhere(`${columns.userId} IN (:...userIds)`, { userIds });

    const rows = await query.getRawMany<{ userId: number, count: string, total: string }>();
    return new Map(rows.map((row) => [row.userId, { count: Number(row.count), total: Number(row.total) }]));
  }

  /**
   * Everyone who rang up transactions for others at the cashier points of sale of an organ, those without
   * authentication. Self-service points of sale and one's own purchases do not count as helping the organ.
   * Memberships play no part, so members who left during the year keep what they contributed.
   */
  private async getSellers(period: Period): Promise<Seller[]> {
    const sellers = await this.manager.createQueryBuilder(Transaction, 't')
      .select('pos.ownerId', 'organId')
      .addSelect('t.createdById', 'sellerId')
      .addSelect('COUNT(DISTINCT t.id)', 'transactionCount')
      .addSelect('COUNT(DISTINCT t.fromId)', 'customerCount')
      .addSelect('SUM(str.amount * pr.priceInclVat)', 'turnover')
      .innerJoin(PointOfSale, 'pos', 'pos.id = t.pointOfSalePointOfSaleId')
      .innerJoin(
        PointOfSaleRevision, 'posr',
        'posr.pointOfSaleId = t.pointOfSalePointOfSaleId AND posr.revision = t.pointOfSaleRevision '
        + 'AND posr.useAuthentication = 0',
      )
      .innerJoin(User, 'organ', 'organ.id = pos.ownerId AND organ.active = 1 AND organ.type = :organType', {
        organType: UserType.ORGAN,
      })
      .innerJoin(User, 'seller', `seller.id = t.createdById AND ${isEligible('seller')}`)
      .innerJoin(SubTransaction, 'st', 'st.transactionId = t.id')
      .innerJoin(SubTransactionRow, 'str', 'str.subTransactionId = st.id')
      .innerJoin(ProductRevision, 'pr', 'pr.productId = str.productProductId AND pr.revision = str.productRevision')
      .where('t.createdAt >= :start AND t.createdAt < :end', { start: period.start, end: period.end })
      .andWhere('t.fromId <> t.createdById')
      .groupBy('pos.ownerId')
      .addGroupBy('t.createdById')
      .getRawMany<{
      organId: number, sellerId: number, transactionCount: string, customerCount: string, turnover: string,
    }>();

    return sellers.map((seller) => ({
      organId: seller.organId,
      sellerId: seller.sellerId,
      transactionCount: Number(seller.transactionCount),
      customerCount: Number(seller.customerCount),
      turnover: Number(seller.turnover),
    }));
  }

  /**
   * The number of strictly higher values for each distinct value, so equal values share a zero-based rank.
   */
  private static computeRanks(values: number[]): Map<number, number> {
    const ranks = new Map<number, number>();
    values.toSorted((a, b) => b - a).forEach((value, index) => {
      if (!ranks.has(value)) ranks.set(value, index);
    });
    return ranks;
  }

  /**
   * Rank the sellers of each organ, by transactions and by turnover. The rank is the number of sellers with a
   * strictly higher value, so equal sellers share a rank and the next one skips places: 0, 0, 2.
   */
  private async computeOrganMembers(period: Period, ids?: number[]): Promise<WrappedOrganMember[]> {
    const sellersByOrgan = new Map<number, Seller[]>();
    for (const seller of await this.getSellers(period)) {
      const sellers = sellersByOrgan.get(seller.organId) ?? [];
      sellers.push(seller);
      sellersByOrgan.set(seller.organId, sellers);
    }

    return [...sellersByOrgan].flatMap(([organId, sellers]) => {
      const transactionRanks = WrappedService.computeRanks(sellers.map((seller) => seller.transactionCount));
      const turnoverRanks = WrappedService.computeRanks(sellers.map((seller) => seller.turnover));

      return sellers
        .filter((seller) => !ids || ids.includes(seller.sellerId))
        .map((seller) => Object.assign(new WrappedOrganMember(), {
          userId: seller.sellerId,
          year: period.year,
          organId,
          ordinalTransactionCreated: transactionRanks.get(seller.transactionCount),
          ordinalTurnoverCreated: turnoverRanks.get(seller.turnover),
          transactionsCreated: seller.transactionCount,
          turnoverCreated: toDinero(seller.turnover),
          customersServed: seller.customerCount,
          sellerCount: sellers.length,
        }));
    });
  }

  private static async insertRows<T extends ObjectLiteral>(manager: EntityManager, entity: EntityTarget<T>, rows: T[]) {
    for (let i = 0; i < rows.length; i += INSERT_CHUNK_SIZE) {
      await manager.insert(entity, rows.slice(i, i + INSERT_CHUNK_SIZE));
    }
  }
}
