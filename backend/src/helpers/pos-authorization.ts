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
 * Query clauses that decide who may ring up a sale for another user at a point of sale.
 * `TransactionService.isAuthorizedForPos` and the point of sale's associates list share
 * these so the check and the list cannot drift.
 *
 * @module helpers
 */

import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import User, { UserType } from '../entity/user/user';
import OrganMembership from '../entity/organ/organ-membership';
import AssignedRole from '../entity/rbac/assigned-role';
import RoleUserType from '../entity/rbac/role-user-type';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import { SELLER_ROLE } from '../rbac/default-roles';

/**
 * The ways a user can be authorised through the point of sale's `cashierRoles`: an assigned
 * role, a role bound to the user's type, or, when the roles include the system default
 * `Seller` role, membership of a non-deleted organ.
 * @param query - The user query the clause will be added to.
 * @param alias - The alias of the user in the query.
 * @param pos - The point of sale, with its `cashierRoles` loaded.
 * @returns The parenthesised clause and its parameters, or `undefined` without cashier roles.
 */
function cashierRoleClause(
  query: SelectQueryBuilder<User>, alias: string, pos: PointOfSale,
): { clause: string; parameters: ObjectLiteral } | undefined {
  const cashierRoles = pos.cashierRoles ?? [];
  if (cashierRoles.length === 0) return undefined;

  const parameters: ObjectLiteral = {
    posAuthCashierRoleIds: cashierRoles.map((role) => role.id),
  };
  const clauses = [
    `EXISTS ${query.subQuery().select('1').from(AssignedRole, 'assignedRole')
      .where(`assignedRole.userId = ${alias}.id`)
      .andWhere('assignedRole.roleId IN (:...posAuthCashierRoleIds)')
      .getQuery()}`,
    `EXISTS ${query.subQuery().select('1').from(RoleUserType, 'roleUserType')
      .where(`roleUserType.userType = ${alias}.type`)
      .andWhere('roleUserType.roleId IN (:...posAuthCashierRoleIds)')
      .getQuery()}`,
  ];

  if (cashierRoles.some((role) => role.systemDefault && role.name === SELLER_ROLE)) {
    parameters.posAuthOrganDeleted = false;
    parameters.posAuthOrganType = UserType.ORGAN;
    clauses.push(`EXISTS ${query.subQuery().select('1').from(OrganMembership, 'organMembership')
      .innerJoin('organMembership.organ', 'organ')
      .where(`organMembership.userId = ${alias}.id`)
      .andWhere('organ.deleted = :posAuthOrganDeleted')
      .andWhere('organ.type = :posAuthOrganType')
      .getQuery()}`);
  }

  return { clause: `(${clauses.join(' OR ')})`, parameters };
}

/**
 * Restricts a user query to users authorised through the point of sale's `cashierRoles`.
 * Matches nothing when the point of sale has no cashier roles.
 * @param query - The query selecting candidate users.
 * @param alias - The alias of the user in the query.
 * @param pos - The point of sale, with its `cashierRoles` loaded.
 */
export function applyCashierRoleAuthorization(
  query: SelectQueryBuilder<User>, alias: string, pos: PointOfSale,
): SelectQueryBuilder<User> {
  const cashier = cashierRoleClause(query, alias, pos);
  if (!cashier) return query.andWhere('1 = 0');
  return query.andWhere(cashier.clause, cashier.parameters);
}

/**
 * Restricts a user query to users who may ring up a sale for another user at the point of
 * sale: its owner, its dedicated account, members of the owning organ, or users authorised
 * through its `cashierRoles`.
 * @param query - The query selecting candidate users.
 * @param alias - The alias of the user in the query.
 * @param pos - The point of sale, with its `owner`, `user` and `cashierRoles` loaded.
 */
export function applyPosAuthorization(
  query: SelectQueryBuilder<User>, alias: string, pos: PointOfSale,
): SelectQueryBuilder<User> {
  const clauses = [
    `${alias}.id = :posAuthOwnerId`,
    `EXISTS ${query.subQuery().select('1').from(OrganMembership, 'ownerMembership')
      .where(`ownerMembership.userId = ${alias}.id`)
      .andWhere('ownerMembership.organId = :posAuthOwnerId')
      .getQuery()}`,
  ];
  const parameters: ObjectLiteral = { posAuthOwnerId: pos.owner.id };

  if (pos.user) {
    parameters.posAuthPosUserId = pos.user.id;
    clauses.push(`${alias}.id = :posAuthPosUserId`);
  }

  const cashier = cashierRoleClause(query, alias, pos);
  if (cashier) {
    clauses.push(cashier.clause);
    Object.assign(parameters, cashier.parameters);
  }

  return query.andWhere(`(${clauses.join(' OR ')})`, parameters);
}
