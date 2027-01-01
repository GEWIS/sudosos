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
 * A `point of sale` (POS) is the surface on which SudoSOS transactions are created. Typical
 * examples are the bar terminal during a drink, a committee's order form, or an app instance
 * on an event laptop. A POS is not an organ — it is the *place where* people buy things.
 *
 * ### Owner, cashiers, and user
 * A POS has three user roles tied to it:
 * - `owner` — the user that runs the POS. A new POS must be owned by an organ. The owner can
 *   always open, edit, and create transactions on it.
 * - `user` — the dedicated "POS user" that the POS authenticates *as*. Tokens issued to the
 *   POS carry this user, so buyers charged through this POS show up under it.
 * - `cashierRoles` — any user that holds at least one of these roles can create transactions
 *   on this POS (but cannot open/edit/close it). Useful for shared bar shifts where many people
 *   need to ring up purchases but only the organ board manages the POS itself.
 *
 * ### Containers and products
 * A POS exposes its products indirectly: it holds a set of
 * {@link catalogue/containers!ContainerRevision | ContainerRevisions}, each of which groups the
 * products of one seller. This is how a single purchase through one POS can split across multiple
 * organs via {@link transactions/sub-transactions!SubTransaction | SubTransactions}. Display order
 * within a POS is controlled by {@link ProductOrdering}.
 *
 * ### Revisions
 * `PointOfSale` is paired with {@link PointOfSaleRevision}. Each edit (name, container list,
 * authentication flag) produces a new revision; `currentRevision` points at the live one. Past
 * transactions keep referencing the revision that was current at the time, so history stays
 * intact. {@link PointOfSaleRevision} is immutable — attempting to update one throws.
 *
 * POSs are soft-deleted via `deletedAt`; the rows remain so that historical
 * {@link transactions/sub-transactions!SubTransaction | SubTransaction} references stay valid.
 * Deleting a POS also soft-deletes its `user`, removes that user's API key and closes its
 * approved till pairing sessions, so tokens of the POS stop working at once. Unpairing a POS keeps
 * it, but increments `tokenVersion`, removes the API key of its `user`, cancels pending QR
 * sessions and closes approved till pairing sessions. Tokens of the POS and lesser tokens
 * scoped to it carry the version they were signed with, so they stop working at once.
 *
 * ### Theme
 * `themeOverride` is the key of the theme the POS shows, whatever its checkout mode. Without one, a
 * staffed POS shows the theme of its owner organ and a self-service POS shows the default theme.
 * The theme does not matter for past transactions, so it is not part of the revision. That also
 * keeps it when a container update creates a new revision.
 *
 * ### Checkout policy
 * `useAuthentication` selects the balance checkout mode:
 * - `true` — self-service. The buyer authenticates at the POS (PIN, NFC, EAN or QR) and charges
 *   their own balance. Recording a purchase for another buyer requires a token scoped to this POS
 *   (`posId`) with the caller as `createdBy`, or the POS's own `POINT_OF_SALE` account.
 * - `false` — staffed (borrel mode). An authorised cashier rings up a purchase for a selected
 *   buyer without the buyer authenticating. The owner, the POS's dedicated `user`, members of
 *   the owning organ and holders of a configured `cashierRoles` role are authorised. That includes
 *   an integration with an {@link api-keys!ApiKey | ApiKey}, which only sells in its own name.
 *
 * The guest card-reader exception uses no buyer balance: the transaction is booked on the POS's
 * own `POINT_OF_SALE` account as both `from` and `createdBy`, and the successful Stripe
 * terminal payment credits that account for the same amount. See the Key Workflows
 * documentation for the full matrix and current enforcement.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/pointofsales).
 *
 * @module catalogue/point-of-sale
 * @mergeTarget
 */

import {
  Column, DeleteDateColumn,
  Entity, JoinColumn, JoinTable, ManyToMany,
  ManyToOne, OneToOne,
} from 'typeorm';
import BaseEntity from '../base-entity';
import User from '../user/user';
import Role from '../rbac/role';

/**
 * TypeORM entity for the `point_of_sales` table.
 * @typedef {BaseEntity} PointOfSale
 * @property {integer} currentRevision - The current revision of the pointOfSale.
 * Can be null if no revision exists.
 * @property {User.model} owner.required - The owner of the pointOfSale.
 * @property {string} themeOverride - Key of the theme picked for this POS, or null for none.
 */
@Entity()
export default class PointOfSale extends BaseEntity {
  @Column({
    nullable: true,
  })
  public currentRevision: number;

  @DeleteDateColumn()
  public readonly deletedAt: Date | null;

  @ManyToOne(() => User, { nullable: false, eager: true })
  public owner: User;

  /**
   * Incremented on unpair to revoke tokens signed for this point of sale or scoped to it.
   * Not selected (`select: false`) so a point of sale loaded before an unpair and saved
   * afterwards leaves the column out instead of writing a stale version back and reviving
   * revoked tokens.
   */
  @Column({ type: 'integer', default: 0, nullable: false, select: false })
  public tokenVersion: number;

  @Column({ type: 'varchar', length: 32, nullable: true })
  public themeOverride: string | null;

  @OneToOne(() => User, { nullable: false })
  @JoinColumn()
  public user: User;

  /**
   * Users holding at least one of these roles can ring up purchases for other
   * buyers on a staffed POS (`useAuthentication: false`). Cashiers cannot open
   * or edit the POS. The owner, members of the owning organ and the POS's own
   * user always pass the cashier authorisation check; see
   * `TransactionService.isAuthorizedForPos`.
   */
  @ManyToMany(() => Role)
  @JoinTable()
  public cashierRoles: Role[];
}
