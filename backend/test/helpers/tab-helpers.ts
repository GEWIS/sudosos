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

import TabService from '../../src/service/tab-service';
import TransactionService from '../../src/service/transaction-service';
import Tab, { TabStatus } from '../../src/entity/tab/tab';
import User from '../../src/entity/user/user';
import Transaction from '../../src/entity/transactions/transaction';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import { TransactionRequest } from '../../src/controller/request/transaction-request';

/**
 * Open a tab, like the point of sale does.
 */
export async function createTab(createdBy: User): Promise<Tab> {
  return new TabService().createTab({
    name: 'Borrel group', contactName: 'Contact Person', contactEmail: 'contact@example.com', ofAge: true,
  }, createdBy);
}

/**
 * Put the tab in the given status by setting its status column directly,
 * without a card payment. A paid or cancelled tab gets a closed user, like
 * the real flow does.
 */
export async function setTabStatus(tab: Tab, status: TabStatus): Promise<Tab> {
  const now = new Date();
  const columns: Partial<Record<TabStatus, Partial<Tab>>> = {
    [TabStatus.LOCKED]: { lockedAt: now },
    [TabStatus.PAID]: { paidAt: now },
    [TabStatus.CANCELLED]: { cancelledAt: now },
  };
  await Tab.update(tab.id, columns[status] ?? {});
  if (status === TabStatus.PAID || status === TabStatus.CANCELLED) {
    await User.update(tab.user.id, { active: false, canGoIntoDebt: false });
  }
  return (await new TabService().getTab(tab.id))!;
}

/**
 * Run the callback while the revision of the point of sale in the request is
 * its current one and in borrel mode, where tabs can be sold to.
 */
export async function inBorrelMode<T>(pointOfSale: TransactionRequest['pointOfSale'], fn: () => Promise<T>): Promise<T> {
  const where = { pointOfSaleId: pointOfSale.id, revision: pointOfSale.revision };
  const { useAuthentication } = await PointOfSaleRevision.findOneOrFail({ where });
  const { currentRevision } = await PointOfSale.findOneOrFail({ where: { id: pointOfSale.id } });
  await PointOfSaleRevision.update(where, { useAuthentication: false });
  await PointOfSale.update(pointOfSale.id, { currentRevision: pointOfSale.revision });
  try {
    return await fn();
  } finally {
    await PointOfSaleRevision.update(where, { useAuthentication });
    await PointOfSale.update(pointOfSale.id, { currentRevision });
  }
}

/**
 * Sell on the tab with the given request, with the buyer set to the tab.
 */
export async function sellOnTab(tab: Tab, req: TransactionRequest): Promise<Transaction> {
  const tabReq = { ...req, from: tab.user.id };
  return inBorrelMode(req.pointOfSale, async () => {
    const service = new TransactionService();
    const { valid, context } = await service.verifyTransaction(tabReq);
    if (!valid || !context) throw new Error('Invalid sale on tab in test');
    return service.createTransaction(tabReq, context);
  });
}
