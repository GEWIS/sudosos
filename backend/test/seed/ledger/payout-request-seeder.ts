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

import WithManager from '../../../src/database/with-manager';
import User, { PayoutRequestUserTypes, UserType } from '../../../src/entity/user/user';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import Transfer from '../../../src/entity/transactions/transfer';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import PayoutRequestStatus, { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import dinero from 'dinero.js';

export default class PayoutRequestSeeder extends WithManager {
  /**
   * Creates a single payout request for dev seeding.
   * The member requests money back to their bank account, which makes them inactive while the
   * request waits. Pass an admin to also approve the request, which settles it with a linked
   * transfer and leaves the member as they are.
   *
   * @param member - The MEMBER user who requests the payout.
   * @param amountInCents - The stored amount in cents (defaults to EUR 10.00). For an approved request
   * this is what was paid out. A pending one shows the current balance of the member instead.
   * @param approvedBy - The admin who approves the request, or undefined to leave it in the CREATED state.
   */
  public async init(member: User, amountInCents = 1000, approvedBy?: User): Promise<PayoutRequest> {
    const amount = dinero({ amount: amountInCents });
    const payoutRequest = Object.assign(new PayoutRequest(), {
      requestedBy: member,
      amount,
      bankAccountNumber: 'NL00TEST0000000000',
      bankAccountName: `${member.firstName} ${member.lastName}`,
      requesterWasActive: member.active,
    });

    const saved = await this.manager.save(PayoutRequest, payoutRequest);

    const statuses = [Object.assign(new PayoutRequestStatus(), {
      payoutRequest: saved,
      state: PayoutRequestState.CREATED,
    })];

    if (approvedBy) {
      statuses.push(Object.assign(new PayoutRequestStatus(), {
        payoutRequest: saved,
        state: PayoutRequestState.APPROVED,
      }));

      const transfer = await this.manager.save(Transfer, {
        from: member,
        to: null,
        amountInclVat: amount,
        description: 'Dev seed payout request',
      });
      saved.approvedBy = approvedBy;
      transfer.payoutRequest = saved;
      saved.transfer = transfer;
    } else {
      await this.manager.update(User, member.id, { active: false });
      member.active = false;
    }

    await this.manager.save(PayoutRequestStatus, statuses);
    await this.manager.save(PayoutRequest, saved);
    saved.payoutRequestStatus = statuses;

    return saved;
  }

  /**
   * Creates three payout requests for every user of a type that can request a payout: one without a
   * status, one that waits and one that is handled. The users stay active, like the requesters of
   * requests from before a request made them inactive.
   * @param users - The possible requesters. The local admins among them approve the requests.
   */
  public async seed(users: User[]): Promise<{
    payoutRequests: PayoutRequest[], payoutRequestTransfers: Transfer[],
  }> {
    const payoutRequests: Promise<PayoutRequest>[] = [];
    const transfers: Transfer[] = [];

    const admins = users.filter((u) => u.type === UserType.LOCAL_ADMIN);
    admins.push(undefined);

    const requesters = users.filter((u) => PayoutRequestUserTypes.includes(u.type));

    const totalNrOfStatuses = 3;
    let finalState = 0;

    for (let i = 0; i < requesters.length * totalNrOfStatuses; i += 1) {
      const requestedBy = requesters[Math.floor(i / totalNrOfStatuses)];
      const amount = DineroTransformer.Instance.from(3900);
      const newPayoutReq = Object.assign(new PayoutRequest(), {
        requestedBy,
        amount,
        bankAccountNumber: 'NL69GEWI0420042069',
        bankAccountName: `${requestedBy.firstName} ${requestedBy.lastName}`,
      });

      const option = Math.floor(finalState % 3);
      let lastOption;
      switch (option) {
        case 0: lastOption = PayoutRequestState.APPROVED; break;
        case 1: lastOption = PayoutRequestState.DENIED; break;
        default: lastOption = PayoutRequestState.CANCELLED; break;
      }
      const states = [PayoutRequestState.CREATED, lastOption].slice(0, i % totalNrOfStatuses);
      if (states.length === 2) finalState += 1;

      const statusses: PayoutRequestStatus[] = [];
      states.forEach((state, index) => {
        statusses.push(Object.assign(new PayoutRequestStatus(), {
          state,
          createdAt: new Date((new Date()).getTime() + 1000 * 60 * index),
          updatedAt: new Date((new Date()).getTime() + 1000 * 60 * index),
        }));
        if (state === PayoutRequestState.APPROVED) {
          newPayoutReq.approvedBy = admins[i % admins.length];
        }
      });

      if (i % 5 === 0) {
        const transfer = await this.manager.save(Transfer, {
          from: requestedBy,
          to: null,
          amountInclVat: amount,
          description: `Payout request for ${amount}`,
        });
        transfer.payoutRequest = newPayoutReq;
        transfers.push(transfer);
        newPayoutReq.transfer = transfer;
      }

      payoutRequests.push(this.manager.save(newPayoutReq).then(async (payoutRequest) => {
        await Promise.all(statusses.map((s) => {
          s.payoutRequest = payoutRequest;
          return this.manager.save(s);
        }));
        payoutRequest.payoutRequestStatus = statusses;
        return payoutRequest;
      }));
    }

    return {
      payoutRequests: await Promise.all(payoutRequests),
      payoutRequestTransfers: transfers,
    };
  }
}
