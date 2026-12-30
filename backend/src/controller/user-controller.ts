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
 * @module users
 */

import { Response } from 'express';
import validator from 'validator';
import Notifier, { ChangedPinOptions } from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import User, { DataExportUserTypes, LocalUserTypes, UserType } from '../entity/user/user';
import {
  AddRoleRequest,
  CreateUserRequest,
  PatchUserTypeRequest,
  UpdateUserRequest,
} from './request/user-request';
import {
  parseRequestPagination, toCursorResponse, toResponse,
} from '../helpers/pagination';
import { decodeFinancialMutationCursor } from '../helpers/financial-mutation-cursor';
import { getConfiguredLogger } from '../helpers/logging';
import ProductService from '../service/product-service';
import PointOfSaleService from '../service/point-of-sale-service';
import TransactionService from '../service/transaction-service';
import ContainerService from '../service/container-service';
import TransferService from '../service/transfer-service';
import PaymentRequestService from '../service/payment-request-service';
import PayoutRequestService from '../service/payout-request-service';
import AuthenticationService from '../service/authentication-service';
import RBACService from '../service/rbac-service';
import { updatePinRequestSpecFactory } from './request/validators/update-pin-request-spec';
import UpdatePinRequest from './request/update-pin-request';
import UserService, { AcceptTosResult } from '../service/user-service';
import UserSearchService from '../service/user-search-service';
import { getPointOfSaleRelation } from '../service/websocket/pos-relation-helper';
import { parseGetContainerFilters } from './request/filters/container-filters';
import { parseGetPaymentRequestsFilters } from './request/filters/payment-request-filters';
import { parsePayoutRequestStatuses } from './request/filters/payout-request-filters';
import { parseGetProductFilters } from './request/filters/product-filters';
import { parseGetTransactionsFilters } from './request/filters/transaction-filters';
import { parseGetTransferFilters } from './request/filters/transfer-filters';
import {
  parseGetFinancialMutationsFilters, parseGetUsersFilters, parseUserSearchFilters, parseUserSearchPagination,
} from './request/filters/user-filters';
import { asFromAndTillDate, asNumber, asReturnFileType, asStrictBoolean } from '../helpers/validators';
import { createUserRequestSpecFactory } from './request/validators/user-request-spec';
import userTokenInOrgan from '../helpers/token-helper';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { AcceptTosRequest } from './request/accept-tos-request';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import UpdateLocalRequest from './request/update-local-request';
import { updateLocalRequestSpecFactory } from './request/validators/update-local-request-spec';
import StripeService from '../service/stripe-service';
import { updateNfcRequestSpecFactory } from './request/validators/update-nfc-request-spec';
import UpdateNfcRequest from './request/update-nfc-request';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import Transaction from '../entity/transactions/transaction';
import UpdateKeyResponse from './response/update-key-response';
import { UserResponse } from './response/user-response';
import { FinancialMutationResponse } from './response/financial-mutation-response';
import {
  AcceptTosErrorResponse,
  InternalServerErrorResponse,
  OpenDepositsErrorResponse,
  UpdateLocalErrorResponse,
  UserErrorResponse,
  rbacErrorStatus,
  sendError,
} from './response/error-response';
import { randomBytes } from 'crypto';
import DebtorService, { WaiveFinesParams } from '../service/debtor-service';
import ReportService, { BuyerReportService, SalesReportService } from '../service/report-service';
import { reportPDFhelper } from '../helpers/express-pdf';
import { getRequestBody } from '../helpers/request-body';
import {
  ApiKeyAccountNameError, ConflictError, InvalidInputError, InvalidStateTransitionError, isRbacAssignmentError, NotFoundError,
  OpenDepositsError, OpenPayoutRequestError, PdfError, ReportedRecordError, UnknownFinancialMutationCursorError,
} from '../errors';
import { WaiveFinesRequest } from './request/debtor-request';
import Dinero from 'dinero.js';
import WrappedService from '../service/wrapped-service';
import QuickBuyService from '../service/quick-buy-service';
import UserDataExportService from '../service/user-data-export-service';
import UserSettingsStore from '../user-settings/user-settings-store';
import { PatchUserSettingsRequest } from './request/user-request';
import OrganSettingsStore from '../organ-settings/organ-settings-store';
import { PatchOrganSettingsRequest } from './request/organ-settings-request';
import { THEME_KEY_MAX_LENGTH, THEME_KEY_PATTERN } from '../entity/organ-setting';
import TermsOfServiceService from '../service/terms-of-service-service';

/** Why the changes to a user are not valid, or undefined when they are. */
function findInvalidField(body: UpdateUserRequest): string | undefined {
  const nullField = (['firstName', 'lastName', 'email'] as const).find((field) => body[field] === null);
  if (nullField) return `The ${nullField} field cannot be null.`;
  if (body.firstName?.length === 0) return 'The firstName field cannot be empty.';

  const longField = (['firstName', 'lastName', 'email'] as const).find((field) => body[field]?.length > 64);
  if (longField) return `The ${longField} field is too long.`;
  if (body.email !== undefined && !validator.isEmail(body.email)) return 'Invalid email.';
  if (body.nickname?.length > 64) return 'The nickname field is too long.';
  return undefined;
}

/** Why an account cannot expire on the given date, or undefined when it can. */
function findExpiryDateProblem(expiryDate: Date): string | undefined {
  if (isNaN(expiryDate.getTime())) return 'The expiryDate field is not a valid date.';
  const cap = new Date();
  cap.setMonth(cap.getMonth() + 18);
  if (expiryDate > cap) return 'The expiryDate field cannot be more than 18 months in the future.';
  return undefined;
}

export default class UserController extends BaseController {
  private logger = getConfiguredLogger('UserController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    globalAsyncValidatorRegistry.register('CreateUserRequest', createUserRequestSpecFactory);
    globalAsyncValidatorRegistry.register('UpdatePinRequest', updatePinRequestSpecFactory);
    globalAsyncValidatorRegistry.register('UpdateNfcRequest', updateNfcRequestSpecFactory);
    globalAsyncValidatorRegistry.register('UpdateLocalRequest', updateLocalRequestSpecFactory);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName'],
          ),
          handler: this.getAllUsers.bind(this),
        },
        POST: {
          body: { modelName: 'CreateUserRequest' },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', 'all', 'User', ['*'],
          ),
          handler: this.createUser.bind(this),
        },
      },
      '/user-type/:userType': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName'],
          ),
          handler: this.getAllUsersOfUserType.bind(this),
        },
      },
      '/accept-tos': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'acceptToS', 'own', 'User', ['*'],
          ),
          handler: this.acceptToS.bind(this),
          body: { modelName: 'AcceptTosRequest' },
          restrictions: { acceptedTOS: false },
        },
      },
      '/nfc/:nfcCode': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName'],
          ),
          handler: this.findUserNfc.bind(this),
        },
      },
      '/search': {
        GET: {
          policy: this.canSearchUsers.bind(this),
          handler: this.searchUsers.bind(this),
          // The till searches with its own full token, also when someone who signed in there
          // charges another person. The lesser token of that person is never needed.
          restrictions: { lesser: false },
        },
      },
      '/recently-charged': {
        GET: {
          // Everyone who may charge others sees whom they charged themselves, so this does not
          // need access to all users.
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', 'all', 'Transaction', ['*'],
          ),
          handler: this.getRecentlyChargedUsers.bind(this),
          // The POS shows recently charged users, fetched with the buyer's
          // lesser (posId) token.
          restrictions: { lesser: true },
        },
      },
      '/:id(\\d+)/authenticators': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Authenticator', ['*'],
          ),
          handler: this.getUserAuthenticatorStatus.bind(this),
        },
      },
      '/:id(\\d+)/authenticators/pin': {
        PUT: {
          body: { modelName: 'UpdatePinRequest' },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['pin'],
          ),
          handler: this.updateUserPin.bind(this),
        },
      },
      '/:id(\\d+)/authenticators/nfc': {
        PUT: {
          body: { modelName: 'UpdateNfcRequest' },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['nfcCode'],
          ),
          handler: this.updateUserNfc.bind(this),
          // Members can link their NFC card at the POS, where they only hold a
          // lesser (posId) token for their own account.
          restrictions: { lesser: true, own: true },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'delete', UserController.getRelation(req), 'Authenticator', ['nfcCode'],
          ),
          handler: this.deleteUserNfc.bind(this),
          restrictions: { lesser: true, own: true },
        },
      },

      '/:id(\\d+)/authenticators/key': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['key'],
          ),
          handler: this.updateUserKey.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['key'],
          ),
          handler: this.deleteUserKey.bind(this),
        },
      },
      '/:id(\\d+)/authenticators/local': {
        PUT: {
          body: { modelName: 'UpdateLocalRequest' },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['password'],
          ),
          handler: this.updateUserLocalPassword.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'User', ['id', 'firstName', 'lastName'],
          ),
          handler: this.getIndividualUser.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'delete', UserController.getRelation(req), 'User', ['*'],
          ),
          handler: this.deleteUser.bind(this),
        },
        PATCH: {
          body: { modelName: 'UpdateUserRequest' },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'User', UserController.getAttributes(req),
          ),
          handler: this.updateUser.bind(this),
        },
      },
      '/:id(\\d+)/reopen': {
        POST: {
          // Always `all`: a token issued before an organ was closed still lists that organ.
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'User', ['*']),
          handler: this.reopenUser.bind(this),
        },
      },
      '/:id(\\d+)/export': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'UserDataExport', ['*'],
          ),
          handler: this.getUserDataExport.bind(this),
        },
      },
      '/:id(\\d+)/members': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'User', ['id', 'firstName', 'lastName'],
          ),
          handler: this.getOrganMembers.bind(this),
        },
      },
      '/:id(\\d+)/tos': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'User', ['*'],
          ),
          handler: this.getUserTos.bind(this),
          restrictions: { acceptedTOS: false },
        },
      },
      '/:id(\\d+)/products': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Product', ['*'],
          ),
          handler: this.getUsersProducts.bind(this),
        },
      },
      '/:id(\\d+)/roles': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Roles', ['*'],
          ),
          handler: this.getUserRoles.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', UserController.getRelation(req), 'Roles', ['*'],
          ),
          handler: this.addUserRole.bind(this),
          body: { modelName: 'AddRoleRequest' },
        },
      },
      '/:id(\\d+)/roles/:roleId(\\d+)': {
        DELETE: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'delete', UserController.getRelation(req), 'Roles', ['*'],
          ),
          handler: this.deleteUserRole.bind(this),
        },
      },
      '/:id(\\d+)/containers': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Container', ['*'],
          ),
          handler: this.getUsersContainers.bind(this),
        },
      },
      '/:id(\\d+)/points-of-sale': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'PointOfSale', ['*'],
          ),
          handler: this.getUsersPointsOfSale.bind(this),
          // The till switcher lists the signed-in operator's points of sale.
          restrictions: { lesser: true, own: true },
        },
      },
      '/:id(\\d+)/transactions': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*'],
          ),
          handler: this.getUsersTransactions.bind(this),
          // The POS shows the logged-in buyer's recent purchases, fetched with
          // that buyer's lesser (posId) token for their own account.
          restrictions: { lesser: true, own: true },
        },
      },
      '/:id(\\d+)/transactions/sales/report': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*'],
          ),
          handler: this.getUsersSalesReport.bind(this),
        },
      },
      '/:id(\\d+)/transactions/sales/report/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*'],
          ),
          handler: this.getUsersSalesReportPdf.bind(this),
        },
      },
      '/:id(\\d+)/transactions/purchases/report': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*'],
          ),
          handler: this.getUsersPurchasesReport.bind(this),
        },
      },
      '/:id(\\d+)/transactions/purchases/report/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*'],
          ),
          handler: this.getUsersPurchaseReportPdf.bind(this),
        },
      },
      '/:id(\\d+)/transfers': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transfer', ['*'],
          ),
          handler: this.getUsersTransfers.bind(this),
        },
      },
      '/:id(\\d+)/payment-requests': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'PaymentRequest', ['*'],
          ),
          handler: this.getUsersPaymentRequests.bind(this),
        },
      },
      '/:id(\\d+)/payout-requests': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'PayoutRequest', ['*'],
          ),
          handler: this.getUsersPayoutRequests.bind(this),
          restrictions: { ownBeforeTOS: UserController.getRelation },
        },
      },
      '/:id(\\d+)/financial-mutations': {
        GET: {
          policy: async (req) => {
            const relation = UserController.getRelation(req);
            const [canGetTransfers, canGetTransactions] = await Promise.all([
              this.roleManager.can(req.token.roles, 'get', relation, 'Transfer', ['*']),
              this.roleManager.can(req.token.roles, 'get', relation, 'Transaction', ['*']),
            ]);
            return canGetTransfers && canGetTransactions;
          },
          handler: this.getUsersFinancialMutations.bind(this),
        },
      },
      '/:id(\\d+)/deposits': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', UserController.getRelation(req), 'Transfer', ['*'],
          ),
          handler: this.getUsersProcessingDeposits.bind(this),
        },
      },
      '/:id(\\d+)/fines/waive': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Fine', ['*']),
          handler: this.waiveUserFines.bind(this),
          body: { modelName: 'WaiveFinesRequest', allowBlankTarget: true },
        },
      },
      '/:id(\\d+)/wrapped': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', UserController.getRelation(req), 'Wrapped', ['*']),
          handler: this.getUserWrapped.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', UserController.getRelation(req), 'Wrapped', ['*']),
          handler: this.computedWrapped.bind(this),
        },
      },
      '/:id(\\d+)/quick-buy': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', UserController.getRelation(req), 'Transaction', ['*']),
          handler: this.getQuickBuy.bind(this),
          restrictions: { lesser: true, own: true },
        },
      },
      '/:id(\\d+)/settings': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', UserController.getRelation(req), 'User', ['settings']),
          handler: this.getUserSettings.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', UserController.getRelation(req), 'User', ['settings']),
          handler: this.patchUserSettings.bind(this),
          body: { modelName: 'PatchUserSettingsRequest' },
        },
      },
      '/:id(\\d+)/organ-settings': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'OrganSetting', ['*']),
          handler: this.getOrganSettings.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'OrganSetting', ['*']),
          handler: this.patchOrganSettings.bind(this),
          body: { modelName: 'PatchOrganSettingsRequest' },
        },
      },
      '/:id(\\d+)/user-type': {
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', UserController.getRelation(req), 'User', ['type']),
          handler: this.patchUserType.bind(this),
          body: { modelName: 'PatchUserTypeRequest' },
        },
      },
    };
  }

  /**
   * Determines the caller's relation to the user in the path: `'organ'` when the user is an
   * organ in the caller's token, `'own'` when the caller is that user, and `'all'` otherwise.
   * @param req - Request with the user id as param.
   * @returns The relation to the user: `'organ'`, `'own'` or `'all'`.
   */
  static getRelation(req: RequestWithToken): string {
    if (userTokenInOrgan(req, asNumber(req.params.id))) return 'organ';
    return req.params.id === req.token.user.id.toString() ? 'own' : 'all';
  }

  static getAttributes(req: RequestWithToken): string[] {
    // The current password proves who is asking. It is not a field that a role can grant.
    return Object.keys(getRequestBody<UpdateUserRequest>(req)).filter((key) => key !== 'currentPassword');
  }

  /**
   * Checks that users who change how they sign in know their current password, so a stolen session
   * alone cannot take over the account. Admins changing another user are not asked for it, and
   * neither is a user without a password. Sends the error response when the check fails.
   * @param req - The request that makes the change.
   * @param res - Receives the 403 when the check fails.
   * @param userId - The user that is changed.
   * @param currentPassword - The password sent along with the change.
   * @param subject - What is changed, for the error message.
   * @returns Whether the change may continue.
   */
  private async confirmCurrentPassword(
    req: RequestWithToken, res: Response, userId: number, currentPassword: string | undefined, subject: string,
  ): Promise<boolean> {
    if (req.token.user.id !== userId) return true;
    const authService = new AuthenticationService();
    const existing = await authService.getLocalAuthenticator(userId);
    if (!existing) return true;

    if (!currentPassword) {
      sendError<UpdateLocalErrorResponse>(
        res, 403, 'CURRENT_PASSWORD_REQUIRED', `The current password is required to change your ${subject}.`,
      );
      return false;
    }
    if (!(await authService.compareHash(currentPassword, existing.hash))) {
      sendError<UpdateLocalErrorResponse>(
        res, 403, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.',
      );
      return false;
    }
    return true;
  }

  /**
   * Removes the email from the users, unless the token in the request is allowed to see
   * the email field of a User with the given relation (own/organ/all).
   */
  private async hideForbiddenEmails(req: RequestWithToken, relation: string, users: UserResponse[]): Promise<void> {
    if (await this.roleManager.can(req.token.roles, 'get', relation, 'User', ['email'])) return;
    users.forEach((user) => { user.email = undefined; });
  }

  /**
   * Parse query parameters, or send the error response when they are invalid.
   * @param res - The response to send errors on
   * @param parse - Parses the parameters, and throws when one is invalid
   * @returns The parsed parameters, or undefined if a response was sent
   */
  private parseQueryOrRespond<T>(res: Response, parse: () => T): T | undefined {
    try {
      return parse();
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return undefined;
    }
  }

  /**
   * Find the user with the given id, or send the error response.
   * @param id - The id of the user
   * @param res - The response to send errors on
   * @param options - Which users to include, see {@link UserService.getSingleUser}
   * @returns The user, or undefined if a response was sent
   */
  private async findUserOrRespond(
    id: number, res: Response, options?: { allowDeleted?: boolean, allowPos?: boolean },
  ): Promise<User | undefined> {
    const user = await new UserService().getSingleUser(id, options);
    if (!user) sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
    return user;
  }

  /**
   * GET /users
   * @summary Get a list of all users
   * @operationId getAllUsers
   * @tags users - Operations of the user controller
   * @security JWT
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @param {string} search.query - Filter based on first name, last name, nickname, email & GEWIS member ID
   * @param {boolean} active.query - Filter based if the user is active
   * @param {boolean} ofAge.query - Filter based if the user is 18+
   * @param {boolean} deleted.query - Filter based on whether the user is soft-deleted (defaults to false)
   * @param {integer} id.query - Filter based on user ID
   * @param {integer} organ.query - Filter based on organ membership ID
   * @param {Array<integer>} assignedRoleIds.query - Filter based on assigned role IDs
   * @param {string} type.query - enum:MEMBER,ORGAN,LOCAL_USER,LOCAL_ADMIN,INVOICE,POINT_OF_SALE,INTEGRATION - Filter based on user type.
   * @return {PaginatedUserResponse} 200 - A list of all users
   * @return {UserErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllUsers(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('user.list');
    await this.sendUsers(req, res);
  }

  /**
   * Sends the users that match the query filters of the request.
   * @param req - The request to read the pagination and filters from
   * @param res - The response to send the users with
   * @param type - Only send users of this type, instead of the type in the query
   */
  private async sendUsers(req: RequestWithToken, res: Response, type?: UserType): Promise<void> {
    const query = this.parseQueryOrRespond(res, () => ({
      pagination: parseRequestPagination(req),
      filters: parseGetUsersFilters(req, type),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      const [users, count] = await new UserService().getUsers(filters, pagination);
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(users);
      const records = users.map((u) => UserService.asUserResponse(u, true, tosStatuses.get(u.id)));
      await this.hideForbiddenEmails(req, 'all', records);
      res.status(200).json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/user-type/{userType}
   * @summary Get all users of user type
   * @operationId getAllUsersOfUserType
   * @tags users - Operations of the user controller
   * @param {string} userType.path.required - The userType of the requested users
   * @security JWT
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @return {PaginatedUserResponse} 200 - A list of all users
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Nonexistent usertype
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllUsersOfUserType(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.list_by_type', { userType: parameters.userType });
    const userType = req.params.userType.toUpperCase();

    const type = UserType[userType as keyof typeof UserType];
    if (!type || Number(userType)) {
      sendError<UserErrorResponse>(res, 404, 'UNKNOWN_USER_TYPE', 'Unknown userType.');
      return;
    }

    try {
      await this.sendUsers(req, res, type);
    } catch (error) {
      this.logger.error('user.list_by_type.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/authenticators
   * @summary Get which authentication methods are configured for a user
   * @operationId getUserAuthenticatorStatus
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {AuthenticatorStatusResponse} 200 - Configured authenticator flags
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUserAuthenticatorStatus(req: RequestWithToken, res: Response): Promise<void> {
    const id = parseInt(req.params.id, 10);
    this.logger.trace('user.get_authenticator_status', { id });

    try {
      // Include deleted and POS users so admins can audit closed accounts, inspect stale
      // authenticators and manage till API keys.
      const exists = await new UserService().userExists(id, { allowDeleted: true, allowPos: true });
      if (!exists) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      res.status(200).json(await new UserService().getAuthenticatorStatus(id));
    } catch (error) {
      this.logger.error('user.get_authenticator_status.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /users/{id}/authenticators/pin
   * @summary Put an users pin code
   * @operationId updateUserPin
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {UpdatePinRequest} request.body.required -
   *    The PIN code to update to
   * @security JWT
   * @return 204 - Update success
   * @return {ValidationResponse} 400 - Validation Error
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateUserPin(req: RequestWithToken, res: Response): Promise<void> {
    const { params } = req;
    const updatePinRequest = req.body as UpdatePinRequest;
    this.logger.trace('user.update_pin', { id: params.id });

    try {
      const user = await this.findUserOrRespond(parseInt(params.id, 10), res);
      if (!user) return;

      await new AuthenticationService().setUserAuthenticationHash(user,
        updatePinRequest.pin.toString(), PinAuthenticator, req.token.user);
      await Notifier.getInstance().notify({
        type: NotificationTypes.ChangedPin,
        userId: user.id,
        params: new ChangedPinOptions(),
      });
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.update_pin.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /users/{id}/authenticators/nfc
   * @summary Put a users NFC code. Setting the code the user already has succeeds without a change.
   * @operationId updateUserNfc
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {UpdateNfcRequest} request.body.required -
   *    The NFC code to update to
   * @security JWT
   * @return 204 - Update success
   * @return {ValidationResponse} 400 - Validation Error
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {UserErrorResponse} 409 - The card is linked to another user (`NFC_ALREADY_IN_USE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateUserNfc(req: RequestWithToken, res: Response): Promise<void> {
    const { params } = req;
    const updateNfcRequest = req.body as UpdateNfcRequest;
    this.logger.trace('user.update_nfc', { id: params.id });

    try {
      const user = await this.findUserOrRespond(parseInt(params.id, 10), res);
      if (!user) return;

      await new AuthenticationService().setUserAuthenticationNfc(user,
        updateNfcRequest.nfcCode.toString(), NfcAuthenticator, req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<UserErrorResponse>(res, 409, 'NFC_ALREADY_IN_USE', 'NFC card is already linked to another user.');
        return;
      }
      if (error instanceof NotFoundError) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      this.logger.error('user.update_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /users/{id}/authenticators/nfc
   * @summary Delete a nfc code
   * @operationId deleteUserNfc
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return 204 - Delete nfc success
   * @return {UserErrorResponse} 403 - Nonexistent user nfc
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteUserNfc(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.delete_nfc', { id: parameters.id });

    try {
      // Include deleted users so admins can unlink stale NFC cards.
      const user = await this.findUserOrRespond(parseInt(parameters.id, 10), res, { allowDeleted: true });
      if (!user) return;

      const authService = new AuthenticationService();
      if (!await authService.hasNfcAuthenticator(parseInt(parameters.id, 10))) {
        sendError<UserErrorResponse>(res, 403, 'NO_SAVED_NFC', 'No saved NFC.');
        return;
      }

      await authService.deleteNfcAuthenticator(parseInt(parameters.id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.delete_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/{id}/authenticators/key
   * @summary POST an users update to new key code
   * @operationId updateUserKey
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {UpdateKeyResponse} 201 - The new key
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateUserKey(req: RequestWithToken, res: Response): Promise<void> {
    const { params } = req;
    this.logger.trace('user.update_key', { id: params.id });

    try {
      const userId = parseInt(params.id, 10);
      // Include POS users so till API keys can be updated.
      const user = await new UserService().getSingleUser(userId, { allowPos: true });
      // A POS user without a pointOfSale has a soft-deleted point of sale, so treat it as missing.
      if (user == null || (user.type === UserType.POINT_OF_SALE && !user.pointOfSale)) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const generatedKey = randomBytes(128).toString('hex');
      await new AuthenticationService().setUserAuthenticationHash(user,
        generatedKey, KeyAuthenticator, req.token.user);
      const response = { key: generatedKey } as UpdateKeyResponse;
      res.status(201).json(response);
    } catch (error) {
      this.logger.error('user.update_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Delete /users/{id}/authenticators/key
   * @summary Delete a users key code
   * @operationId deleteUserKey
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return 204 - Deletion successful
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteUserKey(req: RequestWithToken, res: Response): Promise<void> {
    const { params } = req;
    this.logger.trace('user.delete_key', { id: params.id });

    try {
      // Include deleted users and POS users so admins can revoke stale keys.
      const user = await this.findUserOrRespond(parseInt(params.id, 10), res, {
        allowDeleted: true,
        allowPos: true,
      });
      if (!user) return;

      await new AuthenticationService().deleteKeyAuthenticator(parseInt(params.id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.delete_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /users/{id}/authenticators/local
   * @summary Put a user's local password
   * @operationId updateUserLocalPassword
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {UpdateLocalRequest} request.body.required -
   *    The password update
   * @security JWT
   * @return 204 - Update success
   * @return {UserErrorResponse} 400 - Validation Error
   * @return {UpdateLocalErrorResponse} 403 - Own password change without the current password (`CURRENT_PASSWORD_REQUIRED`) or with a wrong one (`INVALID_CURRENT_PASSWORD`)
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateUserLocalPassword(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    const updateLocalRequest = req.body as UpdateLocalRequest;
    this.logger.trace('user.update_local_password', { id: parameters.id });

    try {
      const id = Number.parseInt(parameters.id, 10);
      const user = await this.findUserOrRespond(id, res);
      if (!user) return;

      if (!LocalUserTypes.includes(user.type)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'Local password can only be set for local user accounts.');
        return;
      }

      if (!await this.confirmCurrentPassword(req, res, id, updateLocalRequest.currentPassword, 'password')) return;

      await new AuthenticationService().setUserAuthenticationHash(user,
        updateLocalRequest.password, LocalAuthenticator, req.token.user);
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.update_local_password.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/members
   * @summary Get an organs members
   * @operationId getOrganMembers
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} take.query - How many members the endpoint should return
   * @param {integer} skip.query - How many members should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedUserResponse} 200 - All members of the organ
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {UserErrorResponse} 400 - User is not an organ or invalid filter
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getOrganMembers(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_organ_members', { id: parameters.id });

    const pagination = this.parseQueryOrRespond(res, () => parseRequestPagination(req));
    if (!pagination) return;

    try {
      const organId = asNumber(parameters.id);
      const user = await this.findUserOrRespond(organId, res, { allowDeleted: true });
      if (!user) return;

      if (user.type !== UserType.ORGAN) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'User is not of type ORGAN.');
        return;
      }

      const [members, count] = await new UserService().getUsers({ organId }, pagination);
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(members);
      const records = members.map((u) => UserService.asUserResponse(u, true, tosStatuses.get(u.id)));
      await this.hideForbiddenEmails(req, UserController.getRelation(req), records);
      res.status(200).json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_organ_members.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}
   * @summary Get an individual user
   * @operationId getIndividualUser
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - userID
   * @security JWT
   * @return {UserResponse} 200 - Individual user
   * @return {UserErrorResponse} 404 - Nonexistent user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getIndividualUser(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get', { id: parameters.id });

    try {
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(asNumber(parameters.id), res, { allowDeleted: true });
      if (!user) return;

      const response = UserService.asUserResponse(user, true, await new TermsOfServiceService().getUserTosStatus(user));
      await this.hideForbiddenEmails(req, UserController.getRelation(req), [response]);
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('user.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users
   * @summary Create a new user
   * @operationId createUser
   * @tags users - Operations of the user controller
   * @param {CreateUserRequest} request.body.required -
   * The user which should be created
   * @security JWT
   * @return {UserResponse} 201 - New user
   * @return {ValidationResponse} 400 - Bad request
   * @return {UserErrorResponse} 409 - Email already in use by another local account
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createUser(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateUserRequest;
    this.logger.trace('user.create', { type: body.type });

    try {
      if (LocalUserTypes.includes(body.type) && await new UserService().isLocalEmailTaken(body.email)) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', 'Email address is already in use by another local account.');
        return;
      }
      const user = await new UserService().createUser(body, req.token.user);
      const response = UserService.asUserResponse(user, true);
      await this.hideForbiddenEmails(req, 'all', [response]);
      res.status(201).json(response);
    } catch (error) {
      this.logger.error('user.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /users/{id}
   * @summary Update a user. A local account whose email address changes gets a mail about it on the old address.
   * @operationId updateUser
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {UpdateUserRequest} request.body.required - The user which should be updated
   * @security JWT
   * @return {UserResponse} 200 - New user
   * @return {UserErrorResponse} 400 - Bad request
   * @return {UpdateLocalErrorResponse} 403 - Own email change of a local account without the current password (`CURRENT_PASSWORD_REQUIRED`) or with a wrong one (`INVALID_CURRENT_PASSWORD`)
   * @return {UserErrorResponse} 404 - User not found
   * @return {UserErrorResponse} 409 - Email already in use by another local account (`EMAIL_ALREADY_IN_USE`), `active: true` while a payout request of the user waits for a decision (`PAYOUT_REQUEST_OPEN`), or a new name for an integration with an API key, which is renamed through its key (`API_KEY_ACCOUNT_NAME`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateUser(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateUserRequest;
    const parameters = req.params;
    this.logger.trace('user.update', { id: parameters.id });

    if (body.deleted === true) {
      sendError<UserErrorResponse>(res, 400, 'DELETE_VIA_PATCH_FORBIDDEN', 'Cannot delete a user via PATCH; use DELETE /users/:id.');
      return;
    }
    const invalidField = findInvalidField(body);
    if (invalidField) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', invalidField);
      return;
    }
    if (body.nickname === '') body.nickname = null;

    // Null clears the expiry date, and undefined leaves it as it is.
    const newExpiryDate = body.expiryDate == null ? body.expiryDate as null | undefined : new Date(body.expiryDate);
    const expiryDateProblem = newExpiryDate ? findExpiryDateProblem(newExpiryDate) : undefined;
    if (expiryDateProblem) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_EXPIRY_DATE', expiryDateProblem);
      return;
    }

    try {
      const id = parseInt(parameters.id, 10);
      const user = await this.findUserOrRespond(id, res);
      if (!user) return;

      const isLocalUser = LocalUserTypes.includes(user.type);
      if (newExpiryDate !== undefined && !isLocalUser) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'The expiryDate field can only be set for local user accounts.');
        return;
      }
      if (body.productSelfService !== undefined && user.type !== UserType.ORGAN) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'The productSelfService field can only be set for organ accounts.');
        return;
      }
      const { expiryDate, currentPassword, ...fields } = body;
      // Clients send the email along with other changes, so only a different one is checked.
      if (
        isLocalUser
        && body.email !== undefined
        && !UserService.isSameEmail(body.email, user.email)
        && !await this.confirmCurrentPassword(req, res, id, currentPassword, 'email address')
      ) return;
      if (
        isLocalUser
        && body.email !== undefined
        && await new UserService().isLocalEmailTaken(body.email, id)
      ) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', 'Email address is already in use by another local account.');
        return;
      }

      const changes = expiryDate === undefined ? fields : {
        ...fields, expiryDate: newExpiryDate, expiryNotificationSent: false,
      };
      await new UserService().patchUser(id, changes, req.token.user);
      const updatedUser = await new UserService().getSingleUser(id);
      const response = UserService.asUserResponse(updatedUser, true);
      await this.hideForbiddenEmails(req, UserController.getRelation(req), [response]);
      res.status(200).json(response);
    } catch (error) {
      if (error instanceof OpenPayoutRequestError) {
        sendError<UserErrorResponse>(res, 409, 'PAYOUT_REQUEST_OPEN', 'Cannot make a user active while their payout request is open.');
        return;
      }
      if (error instanceof ApiKeyAccountNameError) {
        sendError<UserErrorResponse>(res, 409, 'API_KEY_ACCOUNT_NAME', 'This account has the name of its API key. Change the name of the key instead.');
        return;
      }
      this.logger.error('user.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /users/{id}
   * @summary Delete a single user
   * @operationId deleteUser
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return 204 - User successfully deleted
   * @return {UserErrorResponse} 400 - Cannot delete yourself (`CANNOT_DELETE_SELF`)
   * @return {UserErrorResponse} 404 - User not found
   * @return {OpenDepositsErrorResponse|UserErrorResponse} 409 - Open Stripe deposit or payment link (`DEPOSIT_PENDING`) or non-zero balance (`NON_ZERO_BALANCE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteUser(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.delete', { id: parameters.id });

    if (req.token.user.id === parseInt(parameters.id, 10)) {
      sendError<UserErrorResponse>(res, 400, 'CANNOT_DELETE_SELF', 'Cannot delete yourself.');
      return;
    }

    try {
      await new UserService().deleteUser(parseInt(parameters.id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<UserErrorResponse>(res, 409, 'NON_ZERO_BALANCE', 'Cannot delete user with non-zero balance.');
        return;
      }
      if (error instanceof OpenDepositsError) {
        sendError<OpenDepositsErrorResponse>(res, 409, 'DEPOSIT_PENDING', error.message);
        return;
      }
      this.logger.error('user.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/{id}/reopen
   * @summary Reopen a deleted user. The account comes back inactive and cannot go into debt, and its old payment links are cancelled.
   * @operationId reopenUser
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {UserResponse} 200 - The reopened user
   * @return {UserErrorResponse} 400 - The user belongs to a point of sale (`INVALID_USER_TYPE`)
   * @return {UserErrorResponse} 404 - User not found (`USER_NOT_FOUND`)
   * @return {UserErrorResponse} 409 - The user is not deleted (`USER_NOT_DELETED`), or another local account uses the email address (`EMAIL_ALREADY_IN_USE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async reopenUser(req: RequestWithToken, res: Response): Promise<void> {
    const id = parseInt(req.params.id, 10);
    this.logger.trace('user.reopen', { id });

    try {
      const user = await new UserService().reopenUser(id, req.token.user);
      const response = UserService.asUserResponse(user, true, await new TermsOfServiceService().getUserTosStatus(user));
      await this.hideForbiddenEmails(req, 'all', [response]);
      res.status(200).json(response);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      if (error instanceof InvalidInputError) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', error.message);
        return;
      }
      if (error instanceof InvalidStateTransitionError) {
        sendError<UserErrorResponse>(res, 409, 'USER_NOT_DELETED', 'The user is not deleted.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', error.message);
        return;
      }
      this.logger.error('user.reopen.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/nfc/{nfcCode}
   * @summary Get a user using the nfc code
   * @operationId findUserNfc
   * @tags users - Operations of the user controller
   * @security JWT
   * @param {string} nfcCode.path.required - The nfc code of the user
   * @return {UserResponse} 200 - The requested user
   * @return {UserErrorResponse} 404 - The user with the given nfc code does not exist
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async findUserNfc(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.find_by_nfc');

    try {
      const nfcCode = String(parameters.nfcCode);
      const nfc = await new AuthenticationService().getNfcAuthenticator(nfcCode);

      if (!nfc) {
        sendError<UserErrorResponse>(res, 404, 'NFC_NOT_FOUND', 'Unknown NFC code.');
        return;
      }

      const tosStatus = await new TermsOfServiceService().getUserTosStatus(nfc.user);
      const userResponse = UserService.asUserResponse(nfc.user, false, tosStatus);
      await this.hideForbiddenEmails(req, 'all', [userResponse]);
      res.status(200).json(userResponse);
    } catch (error) {
      this.logger.error('user.find_by_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/accept-tos
   * @summary Accept the current Terms of Service version
   * @operationId acceptTos
   * @tags users - Operations of the user controller
   * @param {AcceptTosRequest} request.body.required - "Tosrequest body"
   * @security JWT
   * @return 204 - ToS accepted
   * @return {AcceptTosErrorResponse} 409 - Given version is not the current TOS version (`NOT_CURRENT_VERSION`), this version was already accepted (`ALREADY_ACCEPTED`), or a payout request of the user that closes their account waits for a decision (`PAYOUT_REQUEST_OPEN`)
   * @return {UserErrorResponse} 404 - User not found (`USER_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async acceptToS(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('user.accept_tos');

    const { id } = req.token.user;
    const body = req.body as AcceptTosRequest;

    try {
      const result = await new UserService().acceptToS(id, body);
      switch (result) {
        case AcceptTosResult.USER_NOT_FOUND:
          sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
          return;
        case AcceptTosResult.NOT_CURRENT_VERSION:
          sendError<AcceptTosErrorResponse>(
            res,
            409,
            'NOT_CURRENT_VERSION',
            'Given version is not the current Terms of Service version.',
          );
          return;
        case AcceptTosResult.ALREADY_ACCEPTED:
          sendError<AcceptTosErrorResponse>(
            res,
            409,
            'ALREADY_ACCEPTED',
            'User already accepted this ToS version.',
          );
          return;
        case AcceptTosResult.SUCCESS:
          res.status(204).send();
          return;
      }
    } catch (error) {
      if (error instanceof OpenPayoutRequestError) {
        sendError<AcceptTosErrorResponse>(res, 409, 'PAYOUT_REQUEST_OPEN', 'Cancel the payout request that closes your account first.');
        return;
      }
      this.logger.error('user.accept_tos.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/export
   * @summary Export all personal data of a user (GDPR access request)
   * @operationId getUserDataExport
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {UserDataExportResponse} 200 - All personal data of the user
   * @return {UserErrorResponse} 400 - Data export is only available for members and local users
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUserDataExport(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_data_export', { id: parameters.id, by: req.token.user.id });

    try {
      const id = parseInt(parameters.id, 10);
      const user = await new UserService().getSingleUser(id, { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }
      if (!DataExportUserTypes.includes(user.type)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', `Data export is not available for users of type ${user.type}.`);
        return;
      }

      const roles = await this.roleManager.getRoles(user);
      const response = await new UserDataExportService().getUserDataExport(user, roles);
      this.logger.info('user.data_exported', { id, by: req.token.user.id });
      res.json(response);
    } catch (error) {
      this.logger.error('user.get_data_export.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/tos
   * @summary Get a user's terms of service status and acceptance history
   * @operationId getUserTos
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {UserTosResponse} 200 - The user's TOS status and acceptance history
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUserTos(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_tos', { id: parameters.id });

    try {
      const id = parseInt(parameters.id, 10);
      // Include deleted users so admins can open closed accounts
      const user = await new UserService().getSingleUser(id, { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      res.json(await new TermsOfServiceService().getUserTosResponse(user));
    } catch (error) {
      this.logger.error('user.get_tos.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/products
   * @summary Get an user's products
   * @operationId getUsersProducts
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} take.query - How many products the endpoint should return
   * @param {integer} skip.query - How many products should be skipped (for pagination)
   * @param {integer} productId.query - Filter by product ID
   * @param {integer} productRevision.query - Filter by product revision (requires productId)
   * @param {integer} categoryId.query - Filter by product category ID
   * @param {string} categoryName.query - Filter by product category name
   * @param {integer} vatGroupId.query - Filter by VAT group ID
   * @param {string} productName.query - Filter by partial match on product name
   * @param {integer} priceInclVat.query - Filter by exact price including VAT in minor units
   * @param {number} alcoholPercentage.query - Filter by alcohol percentage
   * @param {boolean} alcoholic.query - Filter by whether the product contains alcohol (alcoholPercentage > 0)
   * @param {boolean} featured.query - Filter by featured status
   * @param {boolean} preferred.query - Filter by preferred status
   * @param {boolean} priceList.query - Filter by narrowcasting price list visibility
   * @security JWT
   * @return {PaginatedProductResponse} 200 - List of products.
   * @return {UserErrorResponse} 400 - Invalid filter or pagination parameter
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersProducts(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_products', { id: parameters.id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseGetProductFilters(req, { includeOwnerId: false }),
      pagination: parseRequestPagination(req),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      const id = parseInt(parameters.id, 10);
      const owner = await this.findUserOrRespond(id, res);
      if (!owner) return;

      const [revisions, count] = await new ProductService().getProducts(filters, pagination, owner);
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_products.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/containers
   * @summary Returns the user's containers
   * @operationId getUsersContainers
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @param {integer} take.query - How many containers the endpoint should return
   * @param {integer} skip.query - How many containers should be skipped (for pagination)
   * @param {string} containerName.query - Filter by partial match on container name
   * @param {boolean} public.query - Filter by public visibility
   * @return {PaginatedContainerResponse} 200 - All users updated containers
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersContainers(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_containers', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseGetContainerFilters(req, { includeOwnerId: false }),
      pagination: parseRequestPagination(req),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res);
      if (!user) return;

      const [revisions, count] = await new ContainerService()
        .getContainers(filters, pagination, user);
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_containers.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/points-of-sale
   * @summary Returns the user's Points of Sale
   * @operationId getUsersPointsOfSale
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} take.query - How many points of sale the endpoint should return
   * @param {integer} skip.query - How many points of sale should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedPointOfSaleResponse} 200 - All users updated point of sales
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersPointsOfSale(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_points_of_sale', { id });

    const pagination = this.parseQueryOrRespond(res, () => parseRequestPagination(req));
    if (!pagination) return;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res);
      if (!user) return;

      const service = new PointOfSaleService();
      const [revisions, count] = await service.getPointsOfSale({}, pagination, user);
      const details = await service.getDetails(revisions);
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r, details.get(r)));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_points_of_sale.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transactions
   * @summary Get transactions from a user.
   * @operationId getUsersTransactions
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user that should be involved
   * in all returned transactions
   * @param {integer} fromId.query - From-user for selected transactions
   * @param {integer} createdById.query - User that created selected transaction
   * @param {integer} toId.query - To-user for selected transactions
   * transactions. Requires ContainerId
   * @param {integer} productId.query - Product ID for selected transactions
   * @param {integer} productRevision.query - Product Revision for selected
   * transactions. Requires ProductID
   * @param {string} fromDate.query - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @param {integer | Array<integer>} transactionId.query - Transaction ID(s) for selected transactions
   * @param {boolean} includeProducts.query - Include products, containers and sellers for each transaction (defaults to false)
   * @security JWT
   * @return {PaginatedBaseTransactionResponse} 200 - List of transactions.
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersTransactions(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_transactions', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseGetTransactionsFilters(req),
      pagination: parseRequestPagination(req),
      includeProducts: asStrictBoolean(req.query.includeProducts, 'includeProducts') ?? false,
    }));
    if (!query) return;
    const { filters, pagination, includeProducts } = query;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;
      const [transactions, count] = await new TransactionService().getTransactions(
        filters, pagination, user, undefined, { includeProducts },
      );
      const records = transactions.map((t) => TransactionService.asBaseTransactionResponse(t));

      res.status(200).json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_transactions.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transactions/sales/report
   * @summary Get sales report for the given user
   * @operationId getUsersSalesReport
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the sales report for
   * @security JWT
   * @param {string} fromDate.query.required - Start date for selected sales (inclusive)
   * @param {string} tillDate.query.required - End date for selected sales (exclusive)
   * @return {ReportResponse} 200 - The sales report of the user
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersSalesReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_sales_report', { id });

    const filters = this.parseQueryOrRespond(res, () => asFromAndTillDate(req.query.fromDate, req.query.tillDate));
    if (!filters) return;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;

      const report = await (new SalesReportService()).getReport({ ...filters, forId: user.id });
      res.status(200).json(ReportService.asReportResponse(report));
    } catch (error) {
      this.logger.error('user.get_sales_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transactions/sales/report/pdf
   * @summary Get sales report for the given user
   * @operationId getUsersSalesReportPdf
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the sales report for
   * @security JWT
   * @param {string} fromDate.query.required - Start date for selected sales (inclusive)
   * @param {string} tillDate.query.required - End date for selected sales (exclusive)
   * @param {string} description.query - Description of the report
   * @param {string} fileType.query - enum:PDF,HTML - The file type of the report (default PDF)
   * @return {UserErrorResponse} 404 - User not found error.
   * @returns {string} 200 - The requested report - application/pdf
   * @return {UserErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {UserErrorResponse} 502 - PDF generation failed
   */
  public async getUsersSalesReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_sales_report_pdf', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: asFromAndTillDate(req.query.fromDate, req.query.tillDate),
      description: req.query.description ? String(req.query.description) : undefined,
      fileType: asReturnFileType(req.query.fileType),
    }));
    if (!query) return;
    const { filters, description, fileType } = query;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;
      const service = new SalesReportService();
      await reportPDFhelper(res)(service, filters, description, user.id, fileType);
    } catch (error) {
      this.logger.error('user.get_sales_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<UserErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transactions/purchases/report/pdf
   * @summary Get purchase report pdf for the given user
   * @operationId getUsersPurchaseReportPdf
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the purchase report for
   * @security JWT
   * @param {string} fromDate.query.required - Start date for selected purchases (inclusive)
   * @param {string} tillDate.query.required - End date for selected purchases (exclusive)
   * @param {string} fileType.query - enum:PDF,HTML - The file type of the report (default PDF)
   * @return {UserErrorResponse} 404 - User not found error.
   * @returns {string} 200 - The requested report - application/pdf
   * @return {UserErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {UserErrorResponse} 502 - PDF generation failed
   */
  public async getUsersPurchaseReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_purchase_report_pdf', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: asFromAndTillDate(req.query.fromDate, req.query.tillDate),
      fileType: asReturnFileType(req.query.fileType),
    }));
    if (!query) return;
    const { filters, fileType } = query;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;
      const service = new BuyerReportService();
      await (reportPDFhelper(res))(service, filters, undefined, user.id, fileType);
    } catch (error) {
      this.logger.error('user.get_purchase_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<UserErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transactions/purchases/report
   * @summary Get purchases report for the given user
   * @operationId getUsersPurchasesReport
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the purchases report for
   * @security JWT
   * @param {string} fromDate.query.required - Start date for selected purchases (inclusive)
   * @param {string} tillDate.query.required - End date for selected purchases (exclusive)
   * @return {ReportResponse} 200 - The purchases report of the user
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersPurchasesReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_purchase_report', { id });

    const filters = this.parseQueryOrRespond(res, () => asFromAndTillDate(req.query.fromDate, req.query.tillDate));
    if (!filters) return;

    try {
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;

      const report = await (new BuyerReportService()).getReport({ ...filters, forId: user.id });
      res.status(200).json(ReportService.asReportResponse(report));
    } catch (error) {
      this.logger.error('user.get_purchase_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/transfers
   * @summary Get transfers to or from an user.
   * @operationId getUsersTransfers
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user that should be involved
   * in all returned transfers
   * @param {integer} take.query - How many transfers the endpoint should return
   * @param {integer} skip.query - How many transfers should be skipped (for pagination)
   * @param {integer} fromId.query - From-user for selected transfers
   * @param {integer} toId.query - To-user for selected transfers
   * @param {integer} id.query - ID of selected transfers
   * @security JWT
   * @return {PaginatedTransferResponse} 200 - List of transfers.
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersTransfers(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_transfers', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseGetTransferFilters(req),
      pagination: parseRequestPagination(req),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;

      const [transfers, count] = await new TransferService().getTransfers(
        { ...filters }, pagination, user,
      );
      const records = transfers.map((t) => TransferService.asTransferResponse(t));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('user.get_transfers.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/payment-requests
   * @summary Get the PaymentRequests where the given user is the beneficiary.
   *   Regular users can hit this for their own id; admins can hit it for any user.
   * @operationId getUsersPaymentRequests
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the beneficiary user.
   * @param {integer} createdById.query - Filter by creator user id.
   * @param {Array<string>} status.query - enum:PENDING,PAID,EXPIRED,CANCELLED - Derived statuses of the payment requests (OR relation)
   * @param {string} fromDate.query - Filter requests created on or after this ISO date (inclusive).
   * @param {string} tillDate.query - Filter requests created strictly before this ISO date (exclusive).
   * @param {integer} take.query - How many rows the endpoint should return
   * @param {integer} skip.query - How many rows to skip (for pagination)
   * @security JWT
   * @return {PaginatedBasePaymentRequestResponse} 200 - Payment requests for the user
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Unknown user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersPaymentRequests(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_payment_requests', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseGetPaymentRequestsFilters(req, { ignoreForId: true }),
      pagination: parseRequestPagination(req),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;

      const service = new PaymentRequestService();
      const [rows, count] = await service.getPaymentRequests(
        { ...filters, forId: user.id }, pagination,
      );
      const records = rows.map((r) => PaymentRequestService.asBasePaymentRequestResponse(r));
      res.json(toResponse(records, count, pagination));
    } catch (e) {
      this.logger.error('user.get_payment_requests.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/payout-requests
   * @summary Get the payout requests of the given user, the most recent status change first.
   *   Regular users can hit this for their own id, also before they accept the terms of service; admins can hit it for any user.
   * @operationId getUsersPayoutRequests
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user who requested the payouts.
   * @param {Array<string>} status.query - enum:CREATED,APPROVED,DENIED,CANCELLED - Current status of the payout requests (OR relation)
   * @param {integer} take.query - How many payout requests the endpoint should return
   * @param {integer} skip.query - How many payout requests should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedBasePayoutRequestResponse} 200 - Payout requests of the user
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Unknown user id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersPayoutRequests(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_payout_requests', { id });

    const query = this.parseQueryOrRespond(res, () => ({
      status: parsePayoutRequestStatuses(req),
      pagination: parseRequestPagination(req),
    }));
    if (!query) return;
    const { status, pagination } = query;

    try {
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(parseInt(id, 10), res, { allowDeleted: true });
      if (!user) return;

      const [rows, count] = await new PayoutRequestService().getPayoutRequests(
        { requestedById: user.id, status }, pagination,
      );
      const records = rows.map((r) => PayoutRequestService.asBasePayoutRequestResponse(r));
      res.json(toResponse(records, count, pagination));
    } catch (e) {
      this.logger.error('user.get_payout_requests.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/roles
   * @summary Get all roles assigned to the user.
   * @operationId getUserRoles
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the roles from
   * @security JWT
   * @return {Array<RoleWithPermissionsResponse>} 200 - The roles of the user
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUserRoles(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_roles', { id: parameters.id });

    try {
      const id = parseInt(parameters.id, 10);
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(id, res, { allowDeleted: true });
      if (!user) return;

      const rolesWithPermissions = await this.roleManager.getRoles(user, true);
      const response = rolesWithPermissions.map((r) => RBACService.asRoleResponse(r));
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('user.get_roles.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/financial-mutations
   * @summary Get all financial mutations of a user (from or to).
   * @operationId getUsersFinancialMutations
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the mutations from
   * @param {string} fromDate.query - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination). Prefer `cursor`; cannot be combined with it.
   * @param {Array<string>} kind.query - enum:transaction,transfer,deposit,payoutRequest,sellerPayout,invoice,creditInvoice,fine,waivedFines,writeOff,inactiveAdministrativeCost,terminalPayment,paymentRequest,manualCreation,manualDeletion,reversalCreation,reversalDeletion - Only return mutations of these kinds (OR relation; repeat the parameter for several). `transaction` is a purchase, `transfer` is any transfer, and the other values are transfer categories. The filter applies before pagination, so the count reflects it.
   * @param {string} cursor.query - The `_pagination.nextCursor` of the previous page. Returns the mutations after it, so new mutations do not shift the page. Keep the other filters the same between pages.
   * @security JWT
   * @return {PaginatedFinancialMutationResponse} 200 - The financial mutations of the user
   * @return {UserErrorResponse} 400 - Validation error, such as an unknown kind or cursor.
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersFinancialMutations(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_financial_mutations', { id: parameters.id });

    const query = this.parseQueryOrRespond(res, () => {
      const filters = parseGetFinancialMutationsFilters(req);
      const pagination = parseRequestPagination(req);
      if (req.query.cursor === undefined) return { filters, pagination };
      if (req.query.skip !== undefined) throw new InvalidInputError('Cannot combine cursor and skip.');
      return { filters, pagination, cursor: decodeFinancialMutationCursor(req.query.cursor) };
    });
    if (!query) return;
    const { filters, pagination, cursor } = query;

    try {
      const id = parseInt(parameters.id, 10);
      // Include deleted users so admins can audit closed accounts.
      const user = await this.findUserOrRespond(id, res, { allowDeleted: true });
      if (!user) return;

      const { records: mutations, count, nextCursor } = await new UserService().getUserFinancialMutations(user, filters, pagination, cursor);
      const records = mutations.map((mutation): FinancialMutationResponse => (mutation instanceof Transaction
        ? { type: 'transaction', mutation: TransactionService.asBaseTransactionResponse(mutation) }
        : { type: 'transfer', mutation: TransferService.asTransferResponse(mutation) }));
      res.status(200).json(toCursorResponse(records, count, pagination, nextCursor));
    } catch (error) {
      if (error instanceof UnknownFinancialMutationCursorError) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
        return;
      }
      this.logger.error('user.get_financial_mutations.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/deposits
   * @summary Get all deposits of a user that are still being processed by Stripe
   * @operationId getUsersProcessingDeposits
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user to get the deposits from
   * @security JWT
   * @return {Array<StripeDepositResponse>} 200 - The processing deposits of a user
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getUsersProcessingDeposits(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_processing_deposits', { id: parameters.id });

    try {
      const id = parseInt(parameters.id, 10);

      const user = await this.findUserOrRespond(id, res, { allowDeleted: true });
      if (!user) return;

      const deposits = await StripeService.getProcessingStripeDepositsFromUser(id);
      res.status(200).json(deposits.map((d) => StripeService.asStripeDepositResponse(d)));
    } catch (error) {
      this.logger.error('user.get_processing_deposits.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/{id}/fines/waive
   * @summary Waive all given user's fines
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {WaiveFinesRequest} request.body
   * Optional body, see https://github.com/GEWIS/sudosos-backend/pull/344
   * @operationId waiveUserFines
   * @security JWT
   * @return 204 - Success
   * @return {UserErrorResponse} 400 - Invalid waive amount (`INVALID_WAIVE_AMOUNT`)
   * @return {UserErrorResponse} 404 - User not found error.
   * @return {UserErrorResponse} 409 - User has no fines (`NO_FINES`) or the waiver would remove a reported waiver (`REPORTED_WAIVER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async waiveUserFines(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawId } = req.params;
    const body = req.body as WaiveFinesRequest;
    this.logger.trace('user.waive_fines', { id: rawId, request: body });

    try {
      const id = parseInt(rawId, 10);

      const user = await new UserService().getUserWithFines(id);
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      if (user.currentFines == null) {
        sendError<UserErrorResponse>(res, 409, 'NO_FINES', 'User has no fines.');
        return;
      }

      const totalAmountOfFines = user.currentFines!.fines.reduce((total, f) => total.add(f.amount), Dinero());
      // Backwards compatibility with old version, where you could only waive all user's fines
      const amountToWaive = body?.amount ?? totalAmountOfFines.toObject();
      if (amountToWaive.amount <= 0) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_WAIVE_AMOUNT', 'Amount to waive cannot be zero or negative.');
        return;
      }
      if (amountToWaive.amount > totalAmountOfFines.getAmount()) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_WAIVE_AMOUNT', 'Amount to waive cannot be more than the total amount of fines.');
        return;
      }

      await new DebtorService().waiveFines(id, { amount: amountToWaive } as WaiveFinesParams, req.token.user);
      res.status(204).send();
    } catch (e) {
      if (e instanceof ReportedRecordError) {
        sendError<UserErrorResponse>(res, 409, 'REPORTED_WAIVER', 'Waiver would remove a reported waiver.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.waive_fines.failed', e);
    }
  }

  /**
   * DELETE /users/{id}/roles/{roleId}
   * @summary Deletes a role from a user
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} roleId.path.required - The id of the role
   * @operationId deleteUserRole
   * @security JWT
   * @return 204 - Success
   * @return {UserErrorResponse} 400 - The role is a system default role (`SYSTEM_DEFAULT_ROLE`)
   * @return {UserErrorResponse} 404 - User or role not found
   * @return {UserErrorResponse} 409 - Removing the role would leave nobody able to manage roles
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteUserRole(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId, roleId: rawRoleId } = req.params;

    const userId = parseInt(rawUserId, 10);
    const roleId = parseInt(rawRoleId, 10);

    try {
      await new RBACService().unassignRoleFromUser(userId, roleId, req.token.user);
      res.status(204).send();
    } catch (error) {
      if (isRbacAssignmentError(error)) {
        sendError<UserErrorResponse>(res, rbacErrorStatus(error.code), error.code, error.message);
        return;
      }
      this.logger.error('user.delete_role.failed', { userId, roleId }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/{id}/roles
   * @summary Adds a custom role to a user. Only someone who has every permission of the role may assign it.
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {AddRoleRequest} request.body.required
   * @operationId addUserRole
   * @security JWT
   * @return 204 - Success
   * @return {UserErrorResponse} 400 - Validation error, or the role is a system default role
   * @return {UserErrorResponse} 403 - The role grants permissions the requester does not have
   * @return {UserErrorResponse} 404 - User or role not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async addUserRole(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;
    const userId = parseInt(rawUserId, 10);
    const { roleId } = req.body as AddRoleRequest;

    try {
      await new RBACService().assignRoleToUser(userId, roleId, req.token.user, this.roleManager, req.token.roles);
      res.status(204).send();
    } catch (error) {
      if (isRbacAssignmentError(error)) {
        sendError<UserErrorResponse>(res, rbacErrorStatus(error.code), error.code, error.message);
        return;
      }
      this.logger.error('user.add_role.failed', { userId, roleId }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/quick-buy
   * @summary Get the products a user usually buys at a point of sale, each in a fixed spot. Only for the user
   * who signed in at that point of sale. Without consent to extensive data processing, it returns the popular
   * products of the point of sale
   * @operationId getQuickBuy
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} pointOfSaleId.query.required - The point of sale the user signed in at
   * @security JWT
   * @return {QuickBuyResponse} 200 - The quick-buy dock of the user
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 403 - The token is not of this user at this point of sale, or the user is inactive
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getQuickBuy(req: RequestWithToken, res: Response): Promise<void> {
    let pointOfSaleId: number | undefined;
    try {
      pointOfSaleId = asNumber(req.query.pointOfSaleId);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }
    if (pointOfSaleId === undefined) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', 'The pointOfSaleId parameter is required.');
      return;
    }

    const userId = parseInt(req.params.id, 10);
    // The `own` restriction only holds for lesser tokens, so a full token of an admin gets here too.
    if (req.token.user.id !== userId || req.token.posId !== pointOfSaleId) {
      sendError<UserErrorResponse>(
        res, 403, 'QUICK_BUY_FORBIDDEN', 'Only the user who signed in at this point of sale can get their quick-buy dock.',
      );
      return;
    }

    try {
      const quickBuy = await new QuickBuyService().getQuickBuy(userId, pointOfSaleId);
      if (!quickBuy) {
        sendError<UserErrorResponse>(res, 403, 'QUICK_BUY_FORBIDDEN', 'This account is not active.');
        return;
      }
      res.json(quickBuy);
    } catch (error) {
      this.logger.error('user.quick_buy.failed', { userId, pointOfSaleId }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/wrapped
   * @summary Get wrapped for a user
   * @operationId getWrapped
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {integer} year.query - The year to get the wrapped of, defaults to the most recent one
   * @security JWT
   * @return {WrappedResponse} 200 - The requested user's wrapped
   * @return {UserErrorResponse} 400 - Validation error
   * @return {UserErrorResponse} 404 - Wrapped for user not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getUserWrapped(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;

    let year: number | undefined;
    try {
      year = asNumber(req.query.year);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const userId = parseInt(rawUserId, 10);

      const wrappedRes = await new WrappedService().getWrappedForUser(userId, year);
      if (wrappedRes == null) {
        sendError<UserErrorResponse>(res, 404, 'WRAPPED_NOT_FOUND', 'Wrapped not found for user.');
        return;
      }

      res.json(WrappedService.asWrappedResponse(wrappedRes));
    } catch (error) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /users/{id}/wrapped
   * @summary Get the current wrapped of a user, computing it when it does not exist yet
   * @operationId updateWrapped
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {WrappedResponse} 200 - The requested user's wrapped
   * @return {UserErrorResponse} 404 - The user cannot have a wrapped
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async computedWrapped(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;

    try {
      const userId = parseInt(rawUserId, 10);

      const wrapped = await new WrappedService().ensureWrappedForUser(userId, req.token.user);
      if (wrapped == null) {
        sendError<UserErrorResponse>(res, 404, 'WRAPPED_NOT_FOUND', 'Wrapped not found for user.');
        return;
      }

      res.json(WrappedService.asWrappedResponse(wrapped));
    } catch (error) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /users/{id}/settings
   * @summary Get all user settings
   * @operationId getUserSettings
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @security JWT
   * @return {UserSettingsResponse} 200 - The user's settings
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getUserSettings(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;

    try {
      const userId = parseInt(rawUserId, 10);
      const user = await new UserService().getSingleUser(userId, { allowDeleted: true });
      if (!user) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      const store = new UserSettingsStore();
      const settings = await store.getAllSettings(userId);
      const response = UserSettingsStore.asUserSettingsResponse(settings);
      res.json(response);
    } catch (error) {
      this.logger.error('user.get_settings.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /users/{id}/settings
   * @summary Update user settings
   * @operationId patchUserSettings
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {PatchUserSettingsRequest} request.body.required - The settings to update
   * @security JWT
   * @return {UserSettingsResponse} 200 - The updated user settings
   * @return {UserErrorResponse} 400 - Invalid theme choice
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async patchUserSettings(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;
    const body = req.body as PatchUserSettingsRequest;

    if (body.themeChoice === null) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_THEME_CHOICE', 'The themeChoice field cannot be null.');
      return;
    }
    if (body.themeChoice) {
      const { mode, organId } = body.themeChoice;
      if (mode === 'organ' && (!Number.isInteger(organId) || organId <= 0)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_THEME_CHOICE', 'The themeChoice.organId field must be a positive integer when themeChoice.mode is organ.');
        return;
      }
      body.themeChoice = mode === 'organ' ? { mode, organId } : { mode };
    }

    try {
      const userId = parseInt(rawUserId, 10);
      const user = await new UserService().getSingleUser(userId, { allowDeleted: true });
      if (!user) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      const store = new UserSettingsStore();
      await store.setSettings(userId, body, req.token.user);

      const settings = await store.getAllSettings(userId);

      res.json(UserSettingsStore.asUserSettingsResponse(settings));
    } catch (error) {
      this.logger.error('user.update_settings.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Find the organ with the given id, or send the error response.
   * @param rawId - The id from the request path
   * @param res - The response to send errors on
   * @returns The organ, or undefined if a response was sent
   */
  private async findOrganOrRespond(rawId: string, res: Response): Promise<User | undefined> {
    const organ = await new UserService().getSingleUser(parseInt(rawId, 10));
    if (!organ) {
      sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return undefined;
    }
    if (organ.type !== UserType.ORGAN) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'Organ settings can only be used for organ accounts.');
      return undefined;
    }
    return organ;
  }

  /**
   * GET /users/{id}/organ-settings
   * @summary Get all settings of an organ, like its theme
   * @operationId getOrganSettings
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the organ
   * @security JWT
   * @return {OrganSettingsResponse} 200 - The organ's settings
   * @return {UserErrorResponse} 400 - User is not an organ
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getOrganSettings(req: RequestWithToken, res: Response): Promise<void> {
    try {
      const organ = await this.findOrganOrRespond(req.params.id, res);
      if (!organ) return;

      const settings = await new OrganSettingsStore().getAllSettings(organ.id);
      res.json(OrganSettingsStore.asOrganSettingsResponse(settings));
    } catch (error) {
      this.logger.error('user.get_organ_settings.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /users/{id}/organ-settings
   * @summary Update settings of an organ, like its theme
   * @operationId patchOrganSettings
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the organ
   * @param {PatchOrganSettingsRequest} request.body.required - The settings to update
   * @security JWT
   * @return {OrganSettingsResponse} 200 - The updated organ settings
   * @return {UserErrorResponse} 400 - User is not an organ, or the theme key is invalid
   * @return {UserErrorResponse} 404 - User not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async patchOrganSettings(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as PatchOrganSettingsRequest;

    try {
      const organ = await this.findOrganOrRespond(req.params.id, res);
      if (!organ) return;

      if (body.theme != null
        && (body.theme.length > THEME_KEY_MAX_LENGTH || !THEME_KEY_PATTERN.test(body.theme))) {
        sendError<UserErrorResponse>(
          res,
          400,
          'INVALID_THEME',
          `The theme field must be a lowercase slug of at most ${THEME_KEY_MAX_LENGTH} characters, like grolsch-green.`,
        );
        return;
      }

      const store = new OrganSettingsStore();
      await store.setSettings(organ.id, body, req.token.user);
      const settings = await store.getAllSettings(organ.id);
      res.json(OrganSettingsStore.asOrganSettingsResponse(settings));
    } catch (error) {
      this.logger.error('user.update_organ_settings.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /users/{id}/user-type
   * @summary Update user type
   * @operationId patchUserType
   * @tags users - Operations of the user controller
   * @param {integer} id.path.required - The id of the user
   * @param {PatchUserTypeRequest} request.body.required - The user type to update to
   * @security JWT
   * @return {UserResponse} 200 - The updated user
   * @return {UserErrorResponse} 400 - Invalid user type change (`INVALID_USER_TYPE_CHANGE`)
   * @return {UserErrorResponse} 404 - User not found (`USER_NOT_FOUND`)
   * @return {UserErrorResponse} 409 - User already has this type (`USER_ALREADY_HAS_TYPE`), missing email (`MISSING_EMAIL`), missing member ID (`MISSING_MEMBER_ID`), or the email is already in use (`EMAIL_ALREADY_IN_USE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async patchUserType(req: RequestWithToken, res: Response): Promise<void> {
    const { id: rawUserId } = req.params;
    const body = req.body as PatchUserTypeRequest;

    try {
      const userId = parseInt(rawUserId, 10);
      const user = await new UserService().getSingleUser(userId);
      if (!user) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      const allowedTypes = [UserType.MEMBER, UserType.LOCAL_USER];

      if (!allowedTypes.includes(user.type)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE_CHANGE', 'It is not possible to change the user type for users of this type.');
        return;
      }

      if (!allowedTypes.includes(body.userType)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE_CHANGE', `User type can only be changed to [${allowedTypes}].`);
        return;
      }

      if (body.userType === user.type) {
        sendError<UserErrorResponse>(res, 409, 'USER_ALREADY_HAS_TYPE', 'User is already of this type.');
        return;
      }

      if (!user.email) {
        sendError<UserErrorResponse>(res, 409, 'MISSING_EMAIL', 'Cannot change user type of user without email.');
        return;
      }

      if (body.userType === UserType.MEMBER && !user.memberUser) {
        sendError<UserErrorResponse>(res, 409, 'MISSING_MEMBER_ID', 'Cannot change to MEMBER since no memberId is associated to this user.');
        return;
      }

      if (
        LocalUserTypes.includes(body.userType)
        && await new UserService().isLocalEmailTaken(user.email, userId)
      ) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', 'Email address is already in use by another local account.');
        return;
      }

      await new UserService().updateUserType(user, body.userType, req.token.user);
      const updatedUser = await new UserService().getSingleUser(userId);
      const response = UserService.asUserResponse(updatedUser, true);
      await this.hideForbiddenEmails(req, UserController.getRelation(req), [response]);
      res.status(200).json(response);
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.update_type.failed', e);
    }
  }

  /**
   * Whether the caller may list users and, for a search at a point of sale, also see the purchases
   * made there. The results show those purchases, both as latest purchase and in their order.
   */
  private async canSearchUsers(req: RequestWithToken): Promise<boolean> {
    const canListUsers = await this.roleManager.can(
      req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName'],
    );
    if (!canListUsers) return false;

    let pointOfSaleId: number | undefined;
    try {
      ({ pointOfSaleId } = parseUserSearchFilters(req));
    } catch {
      // The handler parses the same query and answers 400.
      return true;
    }
    if (pointOfSaleId === undefined) return true;

    const relation = await getPointOfSaleRelation(req.token.user.id, req.token, pointOfSaleId);
    return this.roleManager.can(req.token.roles, 'get', relation, 'Transaction', ['*']);
  }

  /**
   * GET /users/search
   * @summary Search for the person who is buying, with the most likely buyer first.
   * Only returns active users that can buy. Every word in the search has to match the first name,
   * last name, nickname or member number; accents, case and small typos are ignored. The best
   * matching names come first, but someone who bought recently and often in the last 90 days can
   * pass a slightly better match. A complete name always comes first. Without a search, returns the
   * buyers of the last 90 days at the point of sale, latest first.
   * @operationId searchUsers
   * @tags users - Operations of the user controller
   * @param {string} search.query - The name or member number to search for, at most 100 characters. Required without a pointOfSaleId
   * @param {integer} pointOfSaleId.query - The point of sale where the user is buying. Ranks by the purchases made there and adds the latest one of each user. Requires permission to get its transactions
   * @param {integer} take.query - How many users the endpoint should return, at most 100
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedUserSearchResponse} 200 - The users found
   * @return {UserErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {UserErrorResponse} 404 - The point of sale does not exist (`POS_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async searchUsers(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('user.search');

    const query = this.parseQueryOrRespond(res, () => ({
      filters: parseUserSearchFilters(req),
      pagination: parseUserSearchPagination(req),
    }));
    if (!query) return;
    const { filters, pagination } = query;

    try {
      const { pointOfSaleId } = filters;
      if (pointOfSaleId !== undefined && !(await new PointOfSaleService().getSinglePointOfSale(pointOfSaleId))) {
        sendError<UserErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      // The order would otherwise tell a till who buys at other points of sale.
      const rankByAllPurchases = await this.roleManager.can(req.token.roles, 'get', 'all', 'Transaction', ['*']);
      const [results, count] = await new UserSearchService().searchUsers(filters, pagination, { rankByAllPurchases });
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(results.map(({ user }) => user));
      const records = results.map((result) => UserSearchService.asUserSearchResponse(
        result, tosStatuses.get(result.user.id),
      ));
      res.status(200).json(toResponse(records, count, pagination));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.search.failed', e);
    }
  }

  /**
   * GET /users/recently-charged
   * @summary Get users recently charged by the caller via an authenticated point of sale.
   * Returns distinct active buyers other than the caller, ordered by most recent transaction
   * first, intended for quick suggestions in the authenticated POS flow. The latest
   * transaction of a buyer is never included.
   * @operationId getRecentlyChargedUsers
   * @tags users - Operations of the user controller
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedUserSearchResponse} 200 - List of recently charged users.
   * @return {UserErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getRecentlyChargedUsers(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('user.list_recently_charged');

    const pagination = this.parseQueryOrRespond(res, () => parseRequestPagination(req));
    if (!pagination) return;

    try {
      const [users, count] = await new TransactionService()
        .getRecentlyChargedUsers(req.token.user.id, pagination);
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(users);
      // Ordinary members get this list, so it has only what they need to pick a buyer.
      const records = users.map((user) => UserSearchService.asUserSearchResponse(
        { user }, tosStatuses.get(user.id),
      ));
      res.status(200).json(toResponse(records, count, pagination));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.list_recently_charged.failed', e);
    }
  }
}
