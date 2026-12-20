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
 * This is the module page of the role-definitions.
 *
 * @module rbac
 */

import { UserType } from '../entity/user/user';
import { PermissionDefinition } from './role-definitions';
import Role from '../entity/rbac/role';
import Permission from '../entity/rbac/permission';
import RBACService from '../service/rbac-service';
import { DeepPartial, In, Not, Raw } from 'typeorm';
import RoleUserType from '../entity/rbac/role-user-type';
import PermissionRule from './permission-rule';
import log4js from 'log4js';
import { applyConfiguredLogLevel } from '../helpers/logging';

export const SELLER_ROLE = 'Seller';

interface DefaultRole {
  name: string;
  userTypes: UserType[],
  permissions: PermissionDefinition;
}

const star = new Set(['*']);
const admin = {
  get: { own: star, all: star },
  update: { own: star, all: star },
  create: { own: star, all: star },
  delete: { own: star, all: star },
};

/**
 * Static class defining all default roles present in SudoSOS.
 * These roles are hardcoded and cannot be changed by the user.
 * They should only contain basic functionality that is bound
 * to one or more types of users.
 */
export default class DefaultRoles {
  public static get definitions(): DefaultRole[] {
    return [{
      name: 'User',
      userTypes: [UserType.MEMBER, UserType.ORGAN, UserType.LOCAL_USER, UserType.LOCAL_ADMIN, UserType.INVOICE],
      permissions: {
        Balance: {
          get: { own: star },
        },
        User: {
          get: { own: star },
          update: { own: new Set(['settings']) },
          authenticate: {
            own: new Set(['pointOfSale']),
            organ: new Set(['pointOfSale']),
          },
        },
        Roles: {
          get: { own: star },
        },
        Authenticator: {
          get: { own: star },
        },
        Transfer: {
          get: { own: star },
        },
        Transaction: {
          get: { own: star },
        },
        VatGroup: {
          get: { all: star },
        },
        Wrapped: {
          get: { own: star },
          update: { own: star },
        },
        UserNotificationPreference: {
          get: { own: star },
          update: { own: star },
        },
        UserDataExport: {
          get: { own: star },
        },
        TermsOfService: {
          get: { own: star },
        },
        PaymentRequest: {
          get: { own: star },
          create: { own: star },
          update: { own: star },
        },
      },
    }, {
      name: 'Local User',
      userTypes: [UserType.LOCAL_USER],
      permissions: {
        Authenticator: {
          update: { own: new Set(['password']) },
        },
        User: {
          update: { own: new Set(['email']) },
        },
      },
    }, {
      /**
       * Define a Buyer role, which indicates that the user
       * is allowed to create transactions for itself.
       */
      name: 'Buyer',
      userTypes: [UserType.MEMBER, UserType.LOCAL_USER, UserType.INVOICE],
      permissions: {
        Transaction: {
          create: { own: star },
        },
        Authenticator: {
          update: { own: new Set(['pin', 'nfcCode']) },
          delete: { own: new Set(['nfcCode']) },
        },
      },
    }, {
      /**
       * Invoice users
       */
      name: 'Invoice',
      userTypes: [UserType.INVOICE],
      permissions: {
        Balance: {
          update: { own: star },
        },
        Invoice: {
          get: { own: star },
        },
      },
    }, {
      /**
       * Define an Authorized Buyer role, which indicates that the user
       * is allowed to create transactions for other people.
       */
      name: 'AuthorizedBuyer',
      userTypes: [UserType.LOCAL_USER, UserType.MEMBER],
      permissions: {
        Transaction: {
          create: { all: star },
        },
        Balance: {
          update: { own: star },
        },
        StripeDeposit: {
          create: { own: star, all: star },
        },
        User: {
          acceptToS: { own: star },
          update: { own: new Set(['extensiveDataProcessing']) },
        },
      },
    }, {
      /**
       * The POS user role, which is used by point of sales to fetch relevant data
       */
      name: 'Point of Sale',
      userTypes: [UserType.POINT_OF_SALE],
      permissions: {
        User: {
          // Explicitly list allowed attributes to exclude sensitive fields such as email.
          get: { all: new Set(['id', 'memberId', 'firstName', 'lastName', 'nickname', 'active',
            'deleted', 'type', 'tosRequired', 'extensiveDataProcessing',
            'ofAge', 'canGoIntoDebt']) },
        },
        Balance: {
          get: { all: star },
        },
        Container: {
          get: { all: star },
        },
        Product: {
          get: { all: star },
        },
        PointOfSale: {
          get: { all: star },
        },
        ProductCategory: {
          get: { all: star },
        },
        Transaction: {
          get: { own: star },
        },
        TerminalPayment: {
          create: { own: star },
          get: { own: star },
          cancel: { own: star },
        },
      },
    }, {
      name: 'Super admin',
      userTypes: [UserType.LOCAL_ADMIN],
      permissions: {
        Maintenance: {
          override: { all: star },
          update: { all: star },
        },
        AuditLog: {
          get: { all: star },
        },
        Authenticator: admin,
        Balance: admin,
        Banner: admin,
        Container: admin,
        Invoice: admin,
        Fine: {
          ...admin,
          notify: { all: star },
        },
        PayoutRequest: admin,
        PaymentRequest: admin,
        SellerPayout: admin,
        TerminalPayment: {
          ...admin,
          cancel: { all: star },
        },
        OrganSetting: admin,
        Permission: admin,
        PointOfSale: admin,
        ProductCategory: admin,
        Product: admin,
        Role: admin,
        Transaction: admin,
        Transfer: admin,
        Roles: admin,
        ServerSettings: admin,
        User: {
          ...admin,
          acceptToS: { own: star },
          authenticate: { all: star },
        },
        VatGroup: admin,
        WriteOff: admin,
        InactiveAdministrativeCost: {
          ...admin,
          notify: { all: star },
        },
        Wrapped: {
          get: { own: star },
          update: { own: star },
          override: { all: star },
        },
        UserNotificationPreference: admin,
        TermsOfService: admin,
        UserDataExport: {
          get: { all: star },
        },
      },
    }, {
      name: SELLER_ROLE,
      userTypes: [],
      permissions: {
        Product: {
          get: { own: star, organ: star, all: star },
          create: { organ: star },
          update: { organ: star },
          delete: { organ: star },
        },
        Container: {
          get: { own: star, organ: star, all: star },
          create: { organ: star },
          update: { organ: star },
          delete: { organ: star },
        },
        PointOfSale: {
          get: { own: star, organ: star, all: star },
        },
        ProductCategory: {
          get: { all: star },
        },
        Balance: {
          get: { organ: star },
        },
        Transaction: {
          get: { organ: star },
        },
        Transfer: {
          get: { organ: star },
        },
        SellerPayout: {
          get: { organ: star },
        },
        User: {
          get: { all: star, organ: star },
        },
      },
    }];
  }

  /**
   * Synchronize a single default role with the database. A custom role that has
   * the default role's name is never adopted: it keeps its permissions and the
   * default role is skipped, with an error in the log, until the custom role is
   * renamed.
   * @param roleDefinition
   * @returns the synchronized role, or undefined when its name is taken by a custom role.
   * @private
   */
  private static async synchronizeRole(roleDefinition: DefaultRole): Promise<Role | undefined> {
    let role = await Role.findOne({
      where: { name: Raw((alias) => `LOWER(${alias}) = :lower`, { lower: roleDefinition.name.toLowerCase() }) },
      relations: { permissions: true },
    });

    if (role && !role.systemDefault) {
      const logger = log4js.getLogger('DefaultRoles');
      applyConfiguredLogLevel(logger);
      logger.error('rbac.default_role.name_taken', { name: roleDefinition.name, roleId: role.id });
      return undefined;
    }

    if (!role) {
      role = await Role.save({
        name: roleDefinition.name,
        systemDefault: true,
      });
    }

    const permissions = role.permissions ?? [];

    // Get a list of all user types that are currently missing from the role
    const userTypesToAdd = roleDefinition.userTypes.filter((t) => !role.userTypes?.includes(t));
    // Get a list of all user types that should not be linked to this role
    const userTypesToDelete = role.userTypes?.filter((t) => !roleDefinition.userTypes.includes(t));
    // In parallel, add the new user types and remove any old user types from this role
    await Promise.all([
      RoleUserType.save(userTypesToAdd.map((userType): DeepPartial<RoleUserType> => ({ role, roleId: role.id, userType }))),
      RoleUserType.delete({ roleId: role.id, userType: In(userTypesToDelete ?? []) }),
    ]);

    // Convert the user-readable permissions object to a list of individual permissions.
    // A permission row is keyed by (entity, action, relation); attributes are not part of the key.
    const rules = RBACService.definitionToRules(roleDefinition.permissions);
    const sameKey = (a: PermissionRule, b: PermissionRule) => a.entity === b.entity
      && a.action === b.action
      && a.relation === b.relation;
    // Rules that are missing, or whose attributes changed, are saved (inserted or updated)
    const rulesToSave = rules.filter((r1) => !permissions
      .some((r2) => sameKey(r1, r2) && JSON.stringify(r1.attributes) === JSON.stringify(r2.attributes)));
    // Rows whose key is no longer in the definition are removed
    const rulesToRemove = permissions.filter((r1) => !rules.some((r2) => sameKey(r1, r2)));

    // In parallel, save the new or changed permissions and remove any old ones
    await Promise.all([
      Permission.save(rulesToSave.map((p): DeepPartial<Permission> => ({
        ...p,
        role,
        roleId: role.id,
      }))),
      Permission.remove(rulesToRemove),
    ]);

    // Return the updated role with its permissions
    return Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
  }

  /**
   * Synchronize all default roles with the database
   */
  public static async synchronize(): Promise<Role[]> {
    const roleNames = this.definitions.map((d) => d.name);
    // Delete all roles that are no longer system default
    await Role.delete({ name: Not(In(roleNames)), systemDefault: true });

    const roles = await Promise.all(this.definitions.map(async (d) => this.synchronizeRole(d)));
    return roles.filter((r) => r !== undefined);
  }
}
