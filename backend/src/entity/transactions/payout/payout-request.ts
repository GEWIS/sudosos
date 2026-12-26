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
 * A `payout-request` is a user-initiated withdrawal: a member with a positive
 * {@link balance!Balance | Balance} asks for the money to be sent to a real bank account.
 * In practice this is mostly the exit hatch for members leaving the association who want
 * their leftover credit back; active members tend to just keep spending it.
 *
 * ### Always the full balance
 * Nobody chooses an amount. A request needs a balance above zero, and its `amount` is the
 * current balance for as long as it waits, also when that drops to zero or below. The moment it
 * is approved, denied or cancelled, the balance of that moment is stored and stays.
 * The stored `amount` of a waiting request is only the balance when it was made, so read
 * requests through {@link PayoutRequestService}, which replaces it with the current balance.
 *
 * ### Inactive while it waits
 * Creating a request makes the account of the requester inactive in the same transaction, and
 * nothing makes it active before the request is handled (see {@link users!User | User}). Only
 * `active` changes, so `canGoIntoDebt` and the NFC card stay as they are. `requesterWasActive`
 * stores what the account was:
 *
 * - Denying or cancelling makes the account active again if it was active before. When the
 *   membership ended or the account expired in the meantime, the nightly job makes it inactive
 *   again.
 * - Approving leaves the account inactive. A current member becomes active at the next GEWIS Web
 *   sign-in or GEWISDB sync, and a local user when an administrator does it.
 * - Deleting the account cancels the request, and the account stays inactive.
 *
 * ### Closing the account
 * Someone who does not agree with new terms of service can still get their money back. Until they
 * accept the terms they can create, list, read and cancel their own requests, and choose
 * `closeAccount`. Then approving the request also closes the account, in the same transaction and
 * with `UserService.closeUser`. Denying or cancelling closes nothing.
 *
 * While such a request waits, the requester cannot accept the terms: they cancel it first. A
 * request without `closeAccount` does not stop them.
 *
 * ### Payments on their way
 * Money that is still on its way would be left behind, so a request first cancels the unpaid
 * top-ups and payment links of the requester at Stripe, and is refused while one is processing.
 * Approving a request that closes the account does the same, after the checks that can refuse it.
 *
 * ### Two-phase commit
 * Creating a payout request does not move money. `POST /payout-requests` saves a
 * {@link PayoutRequest} with status {@link PayoutRequestState.CREATED | CREATED}; the
 * member is on the hook for nothing yet. A new request is refused while one is in this state,
 * also when a treasurer creates it for them.
 *
 * Money moves only when a treasurer approves it. `POST /payout-requests/{id}/approve` runs
 * {@link PayoutRequestService.updateStatus | updateStatus} with `APPROVED`, which creates a debit
 * {@link transfers!Transfer | Transfer} (`from = requestedBy`, `to = null` because the
 * money leaves SudoSOS) of the full balance and stamps `approvedBy`. The treasurer sends the
 * amount they saw. If the balance is different by then, the approval is refused and nothing
 * changes, so nobody approves an amount they did not see.
 *
 * ### State machine
 * Statuses live on the related {@link PayoutRequestStatus} table as an append-only history,
 * not as a single column. {@link PayoutRequestState} has four values and one start state:
 *
 * - {@link PayoutRequestState.CREATED | CREATED} is set on creation.
 * - {@link PayoutRequestState.APPROVED | APPROVED} is terminal and creates the transfer.
 *   Mutually exclusive with `DENIED` and `CANCELLED`.
 * - {@link PayoutRequestState.DENIED | DENIED} is terminal. The treasurer rejected the
 *   request, so no transfer is written.
 * - {@link PayoutRequestState.CANCELLED | CANCELLED} is terminal. The requester pulled it
 *   back, or their account was deleted while the request was still open, so no transfer is
 *   written.
 *
 * {@link PayoutRequestService.updateStatus | updateStatus} guards the transitions:
 * any of the three terminal states locks out the other two, and a state cannot be applied
 * twice. A request of a deleted user can still be denied, but not approved.
 *
 * Each status stores who set it in `changedBy`.
 *
 * The requester gets an email when their request is approved or denied, sent after the commit.
 * Creating or cancelling a request sends nothing.
 *
 * ### Bank details on the entity
 * Unlike most money movement in SudoSOS, the destination here is outside the system, so
 * `bankAccountNumber` and `bankAccountName` are columns on `PayoutRequest` itself. They
 * are captured at request time and frozen, since editing them after approval would
 * desync the printed PDF.
 *
 * ### Listing and PDFs
 * `GET /payout-requests` paginates with filters (status, requestedBy, date range) and lists
 * the request with the most recent status change first.
 * `GET /users/{id}/payout-requests` lists the requests of one user in the same order, and
 * is how requesters see their own;
 * `GET /payout-requests/{id}` returns the full status history.
 * `GET /payout-requests/{id}/pdf/download` answers the printable receipt with the bank
 * details on it from `PayoutRequestPdfService`. Only an `APPROVED` request has one; any
 * other state is refused with a `409`.
 *
 * ### Versus seller-payouts
 * Both modules share `BasePayout` (`requestedBy`, `amount`, `transfer`) and both debit a
 * single user, but they answer different questions. A payout-request is one member
 * asking for their own credit back, gated on treasurer approval. A
 * {@link seller-payouts!SellerPayout | SellerPayout} is the treasurer settling sales
 * credit to an organ for a closed time window, with no approval step and an amount
 * derived from a sales report rather than from the balance.
 *
 * @module payout-requests
 * @mergeTarget
 */

import {
  Column, Entity, JoinColumn, ManyToOne, OneToMany,
} from 'typeorm';
import User from '../../user/user';
import PayoutRequestStatus from './payout-request-status';
import PayoutRequestPdf from '../../file/payout-request-pdf';
import BasePayout from './base-payout';

@Entity()
export default class PayoutRequest extends BasePayout {

  @OneToMany(() => PayoutRequestStatus, (status) => status.payoutRequest, { cascade: true })
  public payoutRequestStatus: PayoutRequestStatus[];

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn()
  public approvedBy?: User;

  @Column()
  public bankAccountNumber: string;

  @Column()
  public bankAccountName: string;

  /**
   * Whether the request made the account of the requester inactive, so that denying or cancelling
   * it makes the account active again.
   */
  @Column({ default: false })
  public requesterWasActive: boolean;

  /**
   * Whether approving the request also closes the account of the requester, who chose this instead
   * of accepting the terms of service.
   */
  @Column({ default: false })
  public closeAccount: boolean;

  /** Every stored version of the PDF. */
  @OneToMany(() => PayoutRequestPdf, (pdf) => pdf.payoutRequest)
  public pdfs?: PayoutRequestPdf[];
}
