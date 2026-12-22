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
 * This is the module page of user-controller.
 *
 * @module users
 */

import { Response } from 'express';
import validator from 'validator';
import log4js, { Logger } from 'log4js';
import Notifier, { ChangedPinOptions } from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import User, { DataExportUserTypes, LocalUserTypes, UserType } from '../entity/user/user';
import BaseUserRequest, {
  AddRoleRequest,
  CreateUserRequest,
  PatchUserTypeRequest,
  UpdateUserRequest,
} from './request/user-request';
import {
  parseRequestPagination, toCursorResponse, toResponse,
} from '../helpers/pagination';
import { decodeFinancialMutationCursor } from '../helpers/financial-mutation-cursor';
import ProductService from '../service/product-service';
import PointOfSaleService from '../service/point-of-sale-service';
import TransactionService from '../service/transaction-service';
import ContainerService from '../service/container-service';
import TransferService from '../service/transfer-service';
import PaymentRequestService from '../service/payment-request-service';
import AuthenticationService from '../service/authentication-service';
import TokenHandler from '../authentication/token-handler';
import RBACService from '../service/rbac-service';
import { updatePinRequestSpecFactory } from './request/validators/update-pin-request-spec';
import UpdatePinRequest from './request/update-pin-request';
import UserService, {
  AcceptTosResult,
  UserFilterParameters,
} from '../service/user-service';
import { parseGetContainerFilters } from './request/filters/container-filters';
import { parseGetPaymentRequestsFilters } from './request/filters/payment-request-filters';
import { parseGetProductFilters } from './request/filters/product-filters';
import { parseGetTransactionsFilters } from './request/filters/transaction-filters';
import { parseGetTransferFilters } from './request/filters/transfer-filters';
import { parseGetFinancialMutationsFilters, parseGetUsersFilters } from './request/filters/user-filters';
import { asFromAndTillDate, asNumber, asReturnFileType } from '../helpers/validators';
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
import { FinancialMutationResponse, PaginatedFinancialMutationResponse } from './response/financial-mutation-response';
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
import { ReturnFileType } from '../helpers/pdf';
import { reportPDFhelper } from '../helpers/express-pdf';
import { getRequestBody } from '../helpers/request-body';
import { ConflictError, InvalidInputError, isRbacAssignmentError, NotFoundError, OpenDepositsError, PdfError, UnknownFinancialMutationCursorError } from '../errors';
import { WaiveFinesRequest } from './request/debtor-request';
import Dinero from 'dinero.js';
import { z } from 'zod';
import WrappedService from '../service/wrapped-service';
import UserDataExportService from '../service/user-data-export-service';
import UserSettingsStore from '../user-settings/user-settings-store';
import { PatchUserSettingsRequest } from './request/user-request';
import OrganSettingsStore from '../organ-settings/organ-settings-store';
import { PatchOrganSettingsRequest } from './request/organ-settings-request';
import { THEME_KEY_MAX_LENGTH, THEME_KEY_PATTERN } from '../entity/organ-setting';
import TermsOfServiceService from '../service/terms-of-service-service';
import { PaginatedContainerResponse } from './response/container-response';
import { OrganSettingsResponse } from './response/organ-settings-response';
import { PaginatedBasePaymentRequestResponse } from './response/payment-request-response';
import { PaginatedPointOfSaleResponse } from './response/point-of-sale-response';
import { PaginatedProductResponse } from './response/product-response';
import { RoleWithPermissionsResponse } from './response/rbac/role-response';
import { ReportResponse } from './response/report-response';
import { StripeDepositResponse } from './response/stripe-response';
import { UserTosResponse } from './response/terms-of-service-response';
import { PaginatedBaseTransactionResponse } from './response/transaction-response';
import { PaginatedTransferResponse } from './response/transfer-response';
import { UserDataExportResponse } from './response/user-data-export-response';
import { AuthenticatorStatusResponse, PaginatedUserResponse, UserResponse, UserSettingsResponse } from './response/user-response';
import { ValidationResponse } from './response/validation-response';
import WrappedResponse from './response/wrapped-response';
import { FileContents, Operation } from '../openapi/operation';

export default class UserController extends BaseController {
  private logger: Logger = log4js.getLogger('UserController');

  /**
   * Reference to the token handler of the application.
   */
  private tokenHandler: TokenHandler;

  /**
   * Create a new user controller instance.
   * @param options - The options passed to the base controller.
   * @param tokenHandler
   */
  public constructor(
    options: BaseControllerOptions,
    tokenHandler: TokenHandler,
  ) {
    super(options);
    this.configureLogger(this.logger);
    this.tokenHandler = tokenHandler;
    globalAsyncValidatorRegistry.register(CreateUserRequest, createUserRequestSpecFactory);
    globalAsyncValidatorRegistry.register(UpdatePinRequest, updatePinRequestSpecFactory);
    globalAsyncValidatorRegistry.register(UpdateNfcRequest, updateNfcRequestSpecFactory);
    globalAsyncValidatorRegistry.register(UpdateLocalRequest, updateLocalRequestSpecFactory);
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
          body: { schema: CreateUserRequest },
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
          body: { schema: AcceptTosRequest },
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
      '/recently-charged': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName'],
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
          body: { schema: UpdatePinRequest },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'Authenticator', ['pin'],
          ),
          handler: this.updateUserPin.bind(this),
        },
      },
      '/:id(\\d+)/authenticators/nfc': {
        PUT: {
          body: { schema: UpdateNfcRequest },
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
          body: { schema: UpdateLocalRequest },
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
          body: { schema: UpdateUserRequest },
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', UserController.getRelation(req), 'User', UserController.getAttributes(req),
          ),
          handler: this.updateUser.bind(this),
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
          body: { schema: AddRoleRequest },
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
          body: { schema: WaiveFinesRequest, allowBlank: true },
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
      '/:id(\\d+)/settings': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', UserController.getRelation(req), 'User', ['settings']),
          handler: this.getUserSettings.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', UserController.getRelation(req), 'User', ['settings']),
          handler: this.patchUserSettings.bind(this),
          body: { schema: PatchUserSettingsRequest },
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
          body: { schema: PatchOrganSettingsRequest },
        },
      },
      '/:id(\\d+)/user-type': {
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', UserController.getRelation(req), 'User', ['type']),
          handler: this.patchUserType.bind(this),
          body: { schema: PatchUserTypeRequest },
        },
      },
    };
  }

  /**
   * Function to determine which credentials are needed to GET
   *    'all' if user is not connected to User
   *    'organ' if user is connected to User via organ
   *    'own' if user is connected to User
   * @param req
   * @return whether User is connected to used token
   */
  static getRelation(req: RequestWithToken): string {
    if (userTokenInOrgan(req, asNumber(req.params.id))) return 'organ';
    return req.params.id === req.token.user.id.toString() ? 'own' : 'all';
  }

  static getAttributes(req: RequestWithToken): string[] {
    return Object.keys(getRequestBody<BaseUserRequest>(req));
  }

  /**
   * Returns whether the token in the request is allowed to see the email field
   * of a User with the given relation (own/organ/all).
   */
  private async canSeeEmail(req: RequestWithToken, relation: string): Promise<boolean> {
    return this.roleManager.can(req.token.roles, 'get', relation, 'User', ['email']);
  }

  @Operation({
    method: 'get',
    path: '/users',
    operationId: 'getAllUsers',
    summary: 'Get a list of all users',
    tag: 'users',
    query: {
      take: z.int().optional().meta({ description: 'How many users the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many users should be skipped (for pagination)' }),
      search: z.string().optional().meta({ description: 'Filter based on first name, last name, nickname, email & GEWIS member ID' }),
      active: z.boolean().optional().meta({ description: 'Filter based if the user is active' }),
      ofAge: z.boolean().optional().meta({ description: 'Filter based if the user is 18+' }),
      deleted: z.boolean().optional().meta({ description: 'Filter based on whether the user is soft-deleted (defaults to false)' }),
      id: z.int().optional().meta({ description: 'Filter based on user ID' }),
      organ: z.int().optional().meta({ description: 'Filter based on organ membership ID' }),
      assignedRoleIds: z.array(z.int()).optional().meta({ description: 'Filter based on assigned role IDs' }),
      type: z.enum(['MEMBER', 'ORGAN', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE', 'POINT_OF_SALE', 'INTEGRATION']).optional().meta({ description: 'Filter based on user type.' }),
    },
    responses: {
      200: [PaginatedUserResponse, 'A list of all users'],
      400: [UserErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllUsers(req: RequestWithToken, res: Response<PaginatedUserResponse>): Promise<void> {
    this.logger.trace('user.list');

    let take;
    let skip;
    let filters: UserFilterParameters;
    try {
      const pagination = parseRequestPagination(req);
      filters = parseGetUsersFilters(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [users, count] = await new UserService().getUsers(filters, { take, skip });
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(users);
      const records = users.map((u) => UserService.asUserResponse(u, true, tosStatuses.get(u.id)));
      if (!await this.canSeeEmail(req, 'all')) {
        records.forEach((u) => { u.email = undefined; });
      }
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/user-type/{userType}',
    operationId: 'getAllUsersOfUserType',
    summary: 'Get all users of user type',
    tag: 'users',
    params: {
      userType: z.string().meta({ description: 'The userType of the requested users' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many users the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many users should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserResponse, 'A list of all users'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'Nonexistent usertype'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllUsersOfUserType(req: RequestWithToken, res: Response<PaginatedUserResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.list_by_type', { userType: parameters.userType });
    const userType = req.params.userType.toUpperCase();

    // If it does not exist, return a 404 error
    const type = UserType[userType as keyof typeof UserType];
    if (!type || Number(userType)) {
      sendError<UserErrorResponse>(res, 404, 'UNKNOWN_USER_TYPE', 'Unknown userType.');
      return;
    }

    try {
      req.query.type = userType;
      await this.getAllUsers(req, res);
    } catch (error) {
      this.logger.error('user.list_by_type.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/authenticators',
    operationId: 'getUserAuthenticatorStatus',
    summary: 'Get which authentication methods are configured for a user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [AuthenticatorStatusResponse, 'Configured authenticator flags'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUserAuthenticatorStatus(req: RequestWithToken, res: Response<AuthenticatorStatusResponse>): Promise<void> {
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

  @Operation({
    method: 'put',
    path: '/users/{id}/authenticators/pin',
    operationId: 'updateUserPin',
    summary: 'Put an users pin code',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: UpdatePinRequest, description: 'The PIN code to update to' },
    responses: {
      204: 'Update success',
      400: [ValidationResponse, 'Validation Error'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUserPin(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { params } = req;
    const updatePinRequest = req.body as UpdatePinRequest;
    this.logger.trace('user.update_pin', { id: params.id });

    try {
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(parseInt(params.id, 10));
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      await new AuthenticationService().setUserAuthenticationHash(user,
        updatePinRequest.pin.toString(), PinAuthenticator);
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

  @Operation({
    method: 'put',
    path: '/users/{id}/authenticators/nfc',
    operationId: 'updateUserNfc',
    summary: 'Put a users NFC code',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: UpdateNfcRequest, description: 'The NFC code to update to' },
    responses: {
      204: 'Update success',
      400: [ValidationResponse, 'Validation Error'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUserNfc(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { params } = req;
    const updateNfcRequest = req.body as UpdateNfcRequest;
    this.logger.trace('user.update_nfc', { id: params.id });

    try {
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(parseInt(params.id, 10));
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      await new AuthenticationService().setUserAuthenticationNfc(user,
        updateNfcRequest.nfcCode.toString(), NfcAuthenticator);
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.update_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/users/{id}/authenticators/nfc',
    operationId: 'deleteUserNfc',
    summary: 'Delete a nfc code',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      204: 'Delete nfc success',
      403: [UserErrorResponse, 'Nonexistent user nfc'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteUserNfc(req: RequestWithToken, res: Response<never>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.delete_nfc', { id: parameters.id });

    try {
      // Get the user object if it exists (include deleted users so admins can unlink stale NFC cards)
      const user = await new UserService().getSingleUser(parseInt(parameters.id, 10), { allowDeleted: true });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const authService = new AuthenticationService();
      if (!await authService.hasNfcAuthenticator(parseInt(parameters.id, 10))) {
        sendError<UserErrorResponse>(res, 403, 'NO_SAVED_NFC', 'No saved NFC.');
        return;
      }

      await authService.deleteNfcAuthenticator(parseInt(parameters.id, 10));
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.delete_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/users/{id}/authenticators/key',
    operationId: 'updateUserKey',
    summary: 'POST an users update to new key code',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      201: [UpdateKeyResponse, 'The new key'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUserKey(req: RequestWithToken, res: Response<UpdateKeyResponse>): Promise<void> {
    const { params } = req;
    this.logger.trace('user.update_key', { id: params.id });

    try {
      const userId = parseInt(params.id, 10);
      // Get the user object if it exists (including active POS users for till API keys)
      const user = await new UserService().getSingleUser(userId, { allowPos: true });
      // If it does not exist, or belongs to a soft-deleted POS, return a 404 error
      if (user == null || (user.type === UserType.POINT_OF_SALE && !user.pointOfSale)) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const generatedKey = randomBytes(128).toString('hex');
      await new AuthenticationService().setUserAuthenticationHash(user,
        generatedKey, KeyAuthenticator);
      const response = { key: generatedKey } as UpdateKeyResponse;
      res.status(201).json(response);
    } catch (error) {
      this.logger.error('user.update_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/users/{id}/authenticators/key',
    operationId: 'deleteUserKey',
    summary: 'Delete a users key code',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      204: 'Deletion successful',
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteUserKey(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { params } = req;
    this.logger.trace('user.delete_key', { id: params.id });

    try {
      // Get the user object if it exists (including deleted users and POS users so admins can revoke stale keys)
      const user = await new UserService().getSingleUser(parseInt(params.id, 10), {
        allowDeleted: true,
        allowPos: true,
      });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      await new AuthenticationService().deleteKeyAuthenticator(parseInt(params.id, 10));
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.delete_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'put',
    path: '/users/{id}/authenticators/local',
    operationId: 'updateUserLocalPassword',
    summary: 'Put a user\'s local password',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: UpdateLocalRequest, description: 'The password update' },
    responses: {
      204: 'Update success',
      400: [UserErrorResponse, 'Validation Error'],
      403: [UpdateLocalErrorResponse, 'Own password change without the current password (`CURRENT_PASSWORD_REQUIRED`) or with a wrong one (`INVALID_CURRENT_PASSWORD`)'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUserLocalPassword(req: RequestWithToken, res: Response<never>): Promise<void> {
    const parameters = req.params;
    const updateLocalRequest = req.body as UpdateLocalRequest;
    this.logger.trace('user.update_local_password', { id: parameters.id });

    try {
      const id = Number.parseInt(parameters.id, 10);
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(id);
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      if (!LocalUserTypes.includes(user.type)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'Local password can only be set for local user accounts.');
        return;
      }

      const authService = new AuthenticationService();

      // Users changing their own password must prove they know the current one, so a
      // stolen session alone cannot take over the account. Admins setting another
      // user's password are not asked for it.
      if (req.token.user.id === id) {
        const existing = await authService.getLocalAuthenticator(id);
        if (existing) {
          if (!updateLocalRequest.currentPassword) {
            sendError<UpdateLocalErrorResponse>(
              res,
              403,
              'CURRENT_PASSWORD_REQUIRED',
              'The current password is required to change your password.',
            );
            return;
          }
          if (!(await authService.compareHash(updateLocalRequest.currentPassword, existing.hash))) {
            sendError<UpdateLocalErrorResponse>(
              res,
              403,
              'INVALID_CURRENT_PASSWORD',
              'The current password is incorrect.',
            );
            return;
          }
        }
      }

      await authService.setUserAuthenticationHash(user,
        updateLocalRequest.password, LocalAuthenticator);
      res.status(204).send();
    } catch (error) {
      this.logger.error('user.update_local_password.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/members',
    operationId: 'getOrganMembers',
    summary: 'Get an organs members',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many members the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many members should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserResponse, 'All members of the organ'],
      400: [UserErrorResponse, 'User is not an organ or invalid filter'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getOrganMembers(req: RequestWithToken, res: Response<PaginatedUserResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_organ_members', { id: parameters.id });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const organId = asNumber(parameters.id);
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(organId, { allowDeleted: true });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      if (user.type !== UserType.ORGAN) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'User is not of type ORGAN.');
        return;
      }

      const [members, count] = await new UserService().getUsers({ organId }, { take, skip });
      const tosStatuses = await new TermsOfServiceService().getUsersTosStatus(members);
      const records = members.map((u) => UserService.asUserResponse(u, true, tosStatuses.get(u.id)));
      if (!await this.canSeeEmail(req, UserController.getRelation(req))) {
        records.forEach((u) => { u.email = undefined; });
      }
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_organ_members.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}',
    operationId: 'getIndividualUser',
    summary: 'Get an individual user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'userID' }),
    },
    responses: {
      200: [UserResponse, 'Individual user'],
      404: [UserErrorResponse, 'Nonexistent user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getIndividualUser(req: RequestWithToken, res: Response<UserResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get', { id: parameters.id });

    try {
      // Get the user object if it exists (include deleted users so admins can audit closed accounts)
      const user = await new UserService().getSingleUser(asNumber(parameters.id), { allowDeleted: true });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const response = UserService.asUserResponse(user, true, await new TermsOfServiceService().getUserTosStatus(user));
      if (!await this.canSeeEmail(req, UserController.getRelation(req))) {
        response.email = undefined;
      }
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('user.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/users',
    operationId: 'createUser',
    summary: 'Create a new user',
    tag: 'users',
    body: { schema: CreateUserRequest, description: 'The user which should be created' },
    responses: {
      201: [UserResponse, 'New user'],
      400: [ValidationResponse, 'Bad request'],
      409: [UserErrorResponse, 'Email already in use by another local account'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createUser(req: RequestWithToken, res: Response<UserResponse>): Promise<void> {
    const body = req.body as CreateUserRequest;
    this.logger.trace('user.create', { type: body.type });

    try {
      if (LocalUserTypes.includes(body.type) && await new UserService().isLocalEmailTaken(body.email)) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', 'Email address is already in use by another local account.');
        return;
      }
      const user = await new UserService().createUser(body);
      const response = UserService.asUserResponse(user, true);
      if (!await this.canSeeEmail(req, 'all')) {
        response.email = undefined;
      }
      res.status(201).json(response);
    } catch (error) {
      this.logger.error('user.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/users/{id}',
    operationId: 'updateUser',
    summary: 'Update a user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: UpdateUserRequest, description: 'The user which should be updated' },
    responses: {
      200: [UserResponse, 'New user'],
      400: [UserErrorResponse, 'Bad request'],
      404: [UserErrorResponse, 'User not found'],
      409: [UserErrorResponse, 'Email already in use by another local account'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUser(req: RequestWithToken, res: Response<UserResponse>): Promise<void> {
    const body = req.body as UpdateUserRequest;
    const parameters = req.params;
    this.logger.trace('user.update', { id: parameters.id });

    if (body.deleted === true) {
      sendError<UserErrorResponse>(res, 400, 'DELETE_VIA_PATCH_FORBIDDEN', 'Cannot delete a user via PATCH; use DELETE /users/:id.');
      return;
    }
    if (body.firstName !== undefined && body.firstName.length === 0) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'The firstName field cannot be empty.');
      return;
    }
    if (body.firstName !== undefined && body.firstName.length > 64) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'The firstName field is too long.');
      return;
    }
    if (body.lastName !== undefined && body.lastName.length > 64) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'The lastName field is too long.');
      return;
    }
    if (body.email !== undefined) {
      if (body.email.length > 64) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'The email field is too long.');
        return;
      }
      if (!validator.isEmail(body.email)) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'Invalid email.');
        return;
      }
    }
    if (body.nickname !== undefined && body.nickname.length > 64) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FIELD', 'The nickname field is too long.');
      return;
    }
    if (body.nickname === '') body.nickname = null;

    let parsedExpiryDate: Date | null | undefined = undefined;
    if (body.expiryDate !== undefined) {
      if (body.expiryDate === null) {
        parsedExpiryDate = null;
      } else {
        parsedExpiryDate = new Date(body.expiryDate);
        if (isNaN(parsedExpiryDate.getTime())) {
          sendError<UserErrorResponse>(res, 400, 'INVALID_EXPIRY_DATE', 'The expiryDate field is not a valid date.');
          return;
        }
        const cap = new Date();
        cap.setMonth(cap.getMonth() + 18);
        if (parsedExpiryDate > cap) {
          sendError<UserErrorResponse>(res, 400, 'INVALID_EXPIRY_DATE', 'The expiryDate field cannot be more than 18 months in the future.');
          return;
        }
      }
    }

    try {
      const id = parseInt(parameters.id, 10);
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(id);
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const isLocalUser = LocalUserTypes.includes(user.type);
      if (parsedExpiryDate !== undefined && !isLocalUser) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'The expiryDate field can only be set for local user accounts.');
        return;
      }
      if (body.productSelfService !== undefined && user.type !== UserType.ORGAN) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_USER_TYPE', 'The productSelfService field can only be set for organ accounts.');
        return;
      }
      if (
        isLocalUser
        && body.email !== undefined
        && await new UserService().isLocalEmailTaken(body.email, id)
      ) {
        sendError<UserErrorResponse>(res, 409, 'EMAIL_ALREADY_IN_USE', 'Email address is already in use by another local account.');
        return;
      }

      const { expiryDate, ...fields } = body;
      const changes = expiryDate === undefined ? fields : {
        ...fields, expiryDate: parsedExpiryDate, expiryNotificationSent: false,
      };
      await new UserService().patchUser(id, changes);
      const updatedUser = await new UserService().getSingleUser(id);
      const response = UserService.asUserResponse(updatedUser, true);
      if (!await this.canSeeEmail(req, UserController.getRelation(req))) {
        response.email = undefined;
      }
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('user.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/users/{id}',
    operationId: 'deleteUser',
    summary: 'Delete a single user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      204: 'User successfully deleted',
      400: [UserErrorResponse, 'Cannot delete yourself (`CANNOT_DELETE_SELF`)'],
      404: [UserErrorResponse, 'User not found'],
      409: [z.xor([OpenDepositsErrorResponse, UserErrorResponse]), 'Open Stripe deposit (`DEPOSIT_PENDING`) or non-zero balance (`NON_ZERO_BALANCE`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteUser(req: RequestWithToken, res: Response<never>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.delete', { id: parameters.id });

    if (req.token.user.id === parseInt(parameters.id, 10)) {
      sendError<UserErrorResponse>(res, 400, 'CANNOT_DELETE_SELF', 'Cannot delete yourself.');
      return;
    }

    try {
      await new UserService().deleteUser(parseInt(parameters.id, 10));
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

  @Operation({
    method: 'get',
    path: '/users/nfc/{nfcCode}',
    operationId: 'findUserNfc',
    summary: 'Get a user using the nfc code',
    tag: 'users',
    params: {
      nfcCode: z.string().meta({ description: 'The nfc code of the user' }),
    },
    responses: {
      200: [UserResponse, 'The requested user'],
      404: [UserErrorResponse, 'The user with the given nfc code does not exist'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async findUserNfc(req: RequestWithToken, res: Response<UserResponse>): Promise<void> {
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
      if (!await this.canSeeEmail(req, 'all')) {
        userResponse.email = undefined;
      }
      res.status(200).json(userResponse);
    } catch (error) {
      this.logger.error('user.find_by_nfc.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/users/accept-tos',
    operationId: 'acceptTos',
    summary: 'Accept the current Terms of Service version',
    tag: 'users',
    body: { schema: AcceptTosRequest, description: '"Tosrequest body"' },
    responses: {
      204: 'ToS accepted',
      404: [UserErrorResponse, 'User not found (`USER_NOT_FOUND`)'],
      409: [AcceptTosErrorResponse, 'Given version is not the current TOS version (`NOT_CURRENT_VERSION`), or this version was already accepted (`ALREADY_ACCEPTED`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async acceptToS(req: RequestWithToken, res: Response<never>): Promise<void> {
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
      this.logger.error('user.accept_tos.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/export',
    operationId: 'getUserDataExport',
    summary: 'Export all personal data of a user (GDPR access request)',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [UserDataExportResponse, 'All personal data of the user'],
      400: [UserErrorResponse, 'Data export is only available for members and local users'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUserDataExport(req: RequestWithToken, res: Response<UserDataExportResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/users/{id}/tos',
    operationId: 'getUserTos',
    summary: 'Get a user\'s terms of service status and acceptance history',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [UserTosResponse, 'The user\'s TOS status and acceptance history'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUserTos(req: RequestWithToken, res: Response<UserTosResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/users/{id}/products',
    operationId: 'getUsersProducts',
    summary: 'Get an user\'s products',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many products the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many products should be skipped (for pagination)' }),
      productId: z.int().optional().meta({ description: 'Filter by product ID' }),
      productRevision: z.int().optional().meta({ description: 'Filter by product revision (requires productId)' }),
      categoryId: z.int().optional().meta({ description: 'Filter by product category ID' }),
      categoryName: z.string().optional().meta({ description: 'Filter by product category name' }),
      vatGroupId: z.int().optional().meta({ description: 'Filter by VAT group ID' }),
      productName: z.string().optional().meta({ description: 'Filter by partial match on product name' }),
      priceInclVat: z.int().optional().meta({ description: 'Filter by exact price including VAT in minor units' }),
      alcoholPercentage: z.number().optional().meta({ description: 'Filter by alcohol percentage' }),
      alcoholic: z.boolean().optional().meta({ description: 'Filter by whether the product contains alcohol (alcoholPercentage > 0)' }),
      featured: z.boolean().optional().meta({ description: 'Filter by featured status' }),
      preferred: z.boolean().optional().meta({ description: 'Filter by preferred status' }),
      priceList: z.boolean().optional().meta({ description: 'Filter by narrowcasting price list visibility' }),
    },
    responses: {
      200: [PaginatedProductResponse, 'List of products.'],
      400: [UserErrorResponse, 'Invalid filter or pagination parameter'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersProducts(req: RequestWithToken, res: Response<PaginatedProductResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_products', { id: parameters.id });

    let filters;
    let take;
    let skip;
    try {
      filters = parseGetProductFilters(req, { includeOwnerId: false });
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // Handle request
    try {
      const id = parseInt(parameters.id, 10);
      const owner = await new UserService().getSingleUser(id);
      if (owner == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const [revisions, count] = await new ProductService().getProducts(filters, { take, skip }, owner);
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_products.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/containers',
    operationId: 'getUsersContainers',
    summary: 'Returns the user\'s containers',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many containers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many containers should be skipped (for pagination)' }),
      containerName: z.string().optional().meta({ description: 'Filter by partial match on container name' }),
      public: z.boolean().optional().meta({ description: 'Filter by public visibility' }),
    },
    responses: {
      200: [PaginatedContainerResponse, 'All users updated containers'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersContainers(req: RequestWithToken, res: Response<PaginatedContainerResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_containers', { id });

    let filters;
    let take;
    let skip;
    try {
      filters = parseGetContainerFilters(req, { includeOwnerId: false });
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(parseInt(id, 10));
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const [revisions, count] = await new ContainerService()
        .getContainers(filters, { take, skip }, user);
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_containers.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/points-of-sale',
    operationId: 'getUsersPointsOfSale',
    summary: 'Returns the user\'s Points of Sale',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many points of sale the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many points of sale should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedPointOfSaleResponse, 'All users updated point of sales'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersPointsOfSale(req: RequestWithToken, res: Response<PaginatedPointOfSaleResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_points_of_sale', { id });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(parseInt(id, 10));
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const service = new PointOfSaleService();
      const [revisions, count] = await service.getPointsOfSale({}, { take, skip }, user);
      const details = await service.getDetails(revisions);
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r, details.get(r)));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_points_of_sale.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/transactions',
    operationId: 'getUsersTransactions',
    summary: 'Get transactions from a user.',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user that should be involved in all returned transactions' }),
    },
    query: {
      fromId: z.int().optional().meta({ description: 'From-user for selected transactions' }),
      createdById: z.int().optional().meta({ description: 'User that created selected transaction' }),
      toId: z.int().optional().meta({ description: 'To-user for selected transactions transactions. Requires ContainerId' }),
      productId: z.int().optional().meta({ description: 'Product ID for selected transactions' }),
      productRevision: z.int().optional().meta({ description: 'Product Revision for selected transactions. Requires ProductID' }),
      fromDate: z.string().optional().meta({ description: 'Start date for selected transactions (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transactions (exclusive)' }),
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination)' }),
      transactionId: z.xor([z.int(), z.array(z.int())]).optional().meta({ description: 'Transaction ID(s) for selected transactions' }),
    },
    responses: {
      200: [PaginatedBaseTransactionResponse, 'List of transactions.'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersTransactions(req: RequestWithToken, res: Response<PaginatedBaseTransactionResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_transactions', { id });

    // Parse the filters given in the query parameters. If there are any issues,
    // the parse method will throw an exception. We will then return a 400 error.
    let filters;
    try {
      filters = parseGetTransactionsFilters(req);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10), { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      const [transactions, count] = await new TransactionService().getTransactions(filters, { take, skip }, user);
      const records = transactions.map((t) => TransactionService.asBaseTransactionResponse(t));

      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_transactions.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/transactions/sales/report',
    operationId: 'getUsersSalesReport',
    summary: 'Get sales report for the given user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the sales report for' }),
    },
    query: {
      fromDate: z.string().meta({ description: 'Start date for selected sales (inclusive)' }),
      tillDate: z.string().meta({ description: 'End date for selected sales (exclusive)' }),
    },
    responses: {
      200: [ReportResponse, 'The sales report of the user'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersSalesReport(req: RequestWithToken, res: Response<ReportResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_sales_report', { id });

    let filters: { fromDate: Date, tillDate: Date };
    try {
      filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10), { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const report = await (new SalesReportService()).getReport({ ...filters, forId: user.id });
      res.status(200).json(ReportService.asReportResponse(report));
    } catch (error) {
      this.logger.error('user.get_sales_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/transactions/sales/report/pdf',
    operationId: 'getUsersSalesReportPdf',
    summary: 'Get sales report for the given user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the sales report for' }),
    },
    query: {
      fromDate: z.string().meta({ description: 'Start date for selected sales (inclusive)' }),
      tillDate: z.string().meta({ description: 'End date for selected sales (exclusive)' }),
      description: z.string().optional().meta({ description: 'Description of the report' }),
      fileType: z.enum(['PDF', 'HTML']).optional().meta({ description: 'The file type of the report (default PDF)' }),
    },
    responses: {
      200: [FileContents, 'The requested report', 'application/pdf'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [UserErrorResponse, 'PDF generation failed'],
    },
  })
  public async getUsersSalesReportPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_sales_report_pdf', { id });

    let filters: { fromDate: Date, tillDate: Date };
    let description: string;
    let fileType: ReturnFileType;
    try {
      filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      description = req.query.description ? String(req.query.description) : undefined;
      fileType = asReturnFileType(req.query.fileType);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10), { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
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

  @Operation({
    method: 'get',
    path: '/users/{id}/transactions/purchases/report/pdf',
    operationId: 'getUsersPurchaseReportPdf',
    summary: 'Get purchase report pdf for the given user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the purchase report for' }),
    },
    query: {
      fromDate: z.string().meta({ description: 'Start date for selected purchases (inclusive)' }),
      tillDate: z.string().meta({ description: 'End date for selected purchases (exclusive)' }),
      fileType: z.enum(['PDF', 'HTML']).optional().meta({ description: 'The file type of the report (default PDF)' }),
    },
    responses: {
      200: [FileContents, 'The requested report', 'application/pdf'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [UserErrorResponse, 'PDF generation failed'],
    },
  })
  public async getUsersPurchaseReportPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_purchase_report_pdf', { id });

    let filters: { fromDate: Date, tillDate: Date };
    let fileType: ReturnFileType;
    try {
      filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fileType = asReturnFileType(req.query.fileType);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10), { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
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

  @Operation({
    method: 'get',
    path: '/users/{id}/transactions/purchases/report',
    operationId: 'getUsersPurchasesReport',
    summary: 'Get purchases report for the given user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the purchases report for' }),
    },
    query: {
      fromDate: z.string().meta({ description: 'Start date for selected purchases (inclusive)' }),
      tillDate: z.string().meta({ description: 'End date for selected purchases (exclusive)' }),
    },
    responses: {
      200: [ReportResponse, 'The purchases report of the user'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersPurchasesReport(req: RequestWithToken, res: Response<ReportResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_purchase_report', { id });

    let filters: { fromDate: Date, tillDate: Date };
    try {
      filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10), { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const report = await (new BuyerReportService()).getReport({ ...filters, forId: user.id });
      res.status(200).json(ReportService.asReportResponse(report));
    } catch (error) {
      this.logger.error('user.get_purchase_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/transfers',
    operationId: 'getUsersTransfers',
    summary: 'Get transfers to or from an user.',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user that should be involved in all returned transfers' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many transfers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transfers should be skipped (for pagination)' }),
      fromId: z.int().optional().meta({ description: 'From-user for selected transfers' }),
      toId: z.int().optional().meta({ description: 'To-user for selected transfers' }),
      id: z.int().optional().meta({ description: 'ID of selected transfers' }),
    },
    responses: {
      200: [PaginatedTransferResponse, 'List of transfers.'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersTransfers(req: RequestWithToken, res: Response<PaginatedTransferResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_transfers', { id });

    // Parse the filters given in the query parameters. If there are any issues,
    // the parse method will throw an exception. We will then return a 400 error.
    let filters;
    try {
      filters = parseGetTransferFilters(req);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      // Get the user object if it exists
      const user = await new UserService().getSingleUser(parseInt(id, 10));
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const [transfers, count] = await new TransferService().getTransfers(
        { ...filters }, { take, skip }, user,
      );
      const records = transfers.map((t) => TransferService.asTransferResponse(t));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('user.get_transfers.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/payment-requests',
    operationId: 'getUsersPaymentRequests',
    summary: 'Get the PaymentRequests where the given user is the beneficiary. Regular users can hit this for their own id; admins can hit it for any user.',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the beneficiary user.' }),
    },
    query: {
      createdById: z.int().optional().meta({ description: 'Filter by creator user id.' }),
      status: z.enum(['PENDING', 'PAID', 'EXPIRED', 'CANCELLED']).optional().meta({ description: 'Comma-separated list of derived statuses.' }),
      fromDate: z.string().optional().meta({ description: 'Filter requests created on or after this ISO date (inclusive).' }),
      tillDate: z.string().optional().meta({ description: 'Filter requests created strictly before this ISO date (exclusive).' }),
      take: z.int().optional().meta({ description: 'How many rows the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many rows to skip (for pagination)' }),
    },
    responses: {
      200: [PaginatedBasePaymentRequestResponse, 'Payment requests for the user'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'Unknown user id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersPaymentRequests(req: RequestWithToken, res: Response<PaginatedBasePaymentRequestResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('user.get_payment_requests', { id });

    let filters;
    let pagination;
    try {
      filters = parseGetPaymentRequestsFilters(req, { ignoreForId: true });
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e instanceof Error ? e.message : String(e));
      return;
    }

    try {
      const user = await new UserService().getSingleUser(parseInt(id, 10));
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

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

  @Operation({
    method: 'get',
    path: '/users/{id}/roles',
    operationId: 'getUserRoles',
    summary: 'Get all roles assigned to the user.',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the roles from' }),
    },
    responses: {
      200: [z.array(RoleWithPermissionsResponse), 'The roles of the user'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUserRoles(req: RequestWithToken, res: Response<RoleWithPermissionsResponse[]>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_roles', { id: parameters.id });

    try {
      const id = parseInt(parameters.id, 10);
      // Get the user object if it exists (include deleted users so admins can audit closed accounts)
      const user = await new UserService().getSingleUser(id, { allowDeleted: true });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const rolesWithPermissions = await this.roleManager.getRoles(user, true);
      const response = rolesWithPermissions.map((r) => RBACService.asRoleWithPermissionsResponse(r));
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('user.get_roles.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/financial-mutations',
    operationId: 'getUsersFinancialMutations',
    summary: 'Get all financial mutations of a user (from or to).',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the mutations from' }),
    },
    query: {
      fromDate: z.string().optional().meta({ description: 'Start date for selected transactions (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transactions (exclusive)' }),
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination). Prefer `cursor`; cannot be combined with it.' }),
      kind: z.array(z.enum(['transaction', 'transfer', 'deposit', 'payoutRequest', 'sellerPayout', 'invoice', 'creditInvoice', 'fine', 'waivedFines', 'writeOff', 'inactiveAdministrativeCost', 'terminalPayment', 'paymentRequest', 'manualCreation', 'manualDeletion'])).optional().meta({ description: 'Only return mutations of these kinds (OR relation; repeat the parameter for several). `transaction` is a purchase, `transfer` is any transfer, and the other values are transfer categories. The filter applies before pagination, so the count reflects it.' }),
      cursor: z.string().optional().meta({ description: 'The `_pagination.nextCursor` of the previous page. Returns the mutations after it, so new mutations do not shift the page. Keep the other filters the same between pages.' }),
    },
    responses: {
      200: [PaginatedFinancialMutationResponse, 'The financial mutations of the user'],
      400: [UserErrorResponse, 'Validation error, such as an unknown kind or cursor.'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersFinancialMutations(req: RequestWithToken, res: Response<PaginatedFinancialMutationResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_financial_mutations', { id: parameters.id });

    let filters;
    let take;
    let skip;
    let cursor;
    try {
      filters = parseGetFinancialMutationsFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
      if (req.query.cursor !== undefined) {
        if (req.query.skip !== undefined) throw new InvalidInputError('Cannot combine cursor and skip.');
        cursor = decodeFinancialMutationCursor(req.query.cursor);
      }
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const id = parseInt(parameters.id, 10);
      // Get the user object if it exists (include deleted users so admins can audit closed accounts)
      const user = await new UserService().getSingleUser(id, { allowDeleted: true });
      // If it does not exist, return a 404 error
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const { records: mutations, count, nextCursor } = await new UserService().getUserFinancialMutations(user, filters, { take, skip }, cursor);
      const records = mutations.map((mutation): FinancialMutationResponse => (mutation instanceof Transaction
        ? { type: 'transaction', mutation: TransactionService.asBaseTransactionResponse(mutation) }
        : { type: 'transfer', mutation: TransferService.asTransferResponse(mutation) }));
      res.status(200).json(toCursorResponse(records, count, { take, skip }, nextCursor));
    } catch (error) {
      if (error instanceof UnknownFinancialMutationCursorError) {
        sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
        return;
      }
      this.logger.error('user.get_financial_mutations.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/deposits',
    operationId: 'getUsersProcessingDeposits',
    summary: 'Get all deposits of a user that are still being processed by Stripe',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user to get the deposits from' }),
    },
    responses: {
      200: [z.array(StripeDepositResponse), 'The processing deposits of a user'],
      404: [UserErrorResponse, 'User not found error.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getUsersProcessingDeposits(req: RequestWithToken, res: Response<StripeDepositResponse[]>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('user.get_processing_deposits', { id: parameters.id });

    try {
      const id = parseInt(parameters.id, 10);

      const user = await new UserService().getSingleUser(id, { allowDeleted: true });
      if (user == null) {
        sendError<UserErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const deposits = await StripeService.getProcessingStripeDepositsFromUser(id);
      res.status(200).json(deposits.map((d) => StripeService.asStripeDepositResponse(d)));
    } catch (error) {
      this.logger.error('user.get_processing_deposits.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/users/{id}/fines/waive',
    operationId: 'waiveUserFines',
    summary: 'Waive all given user\'s fines',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: WaiveFinesRequest, description: 'Optional body, see https://github.com/GEWIS/sudosos-backend/pull/344', required: false },
    responses: {
      204: 'Success',
      400: [UserErrorResponse, 'Invalid waive amount (`INVALID_WAIVE_AMOUNT`)'],
      404: [UserErrorResponse, 'User not found error.'],
      409: [UserErrorResponse, 'User has no fines (`NO_FINES`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async waiveUserFines(req: RequestWithToken, res: Response<never>): Promise<void> {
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
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.waive_fines.failed', e);
    }
  }

  @Operation({
    method: 'delete',
    path: '/users/{id}/roles/{roleId}',
    operationId: 'deleteUserRole',
    summary: 'Deletes a role from a user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
      roleId: z.int().meta({ description: 'The id of the role' }),
    },
    responses: {
      204: 'Success',
      404: [UserErrorResponse, 'User or role not found'],
      409: [UserErrorResponse, 'Removing the role would leave nobody able to manage roles'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteUserRole(req: RequestWithToken, res: Response<never>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/users/{id}/roles',
    operationId: 'addUserRole',
    summary: 'Adds a custom role to a user. Only someone who has every permission of the role may assign it.',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: AddRoleRequest },
    responses: {
      204: 'Success',
      400: [UserErrorResponse, 'Validation error, or the role is a system default role'],
      403: [UserErrorResponse, 'The role grants permissions the requester does not have'],
      404: [UserErrorResponse, 'User or role not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async addUserRole(req: RequestWithToken, res: Response<never>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/users/{id}/wrapped',
    operationId: 'getWrapped',
    summary: 'Get wrapped for a user',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    query: {
      year: z.int().optional().meta({ description: 'The year to get the wrapped of, defaults to the most recent one' }),
    },
    responses: {
      200: [WrappedResponse, 'The requested user\'s wrapped'],
      400: [UserErrorResponse, 'Validation error'],
      404: [UserErrorResponse, 'Wrapped for user not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getUserWrapped(req: RequestWithToken, res: Response<WrappedResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/users/{id}/wrapped',
    operationId: 'updateWrapped',
    summary: 'Get the current wrapped of a user, computing it when it does not exist yet',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [WrappedResponse, 'The requested user\'s wrapped'],
      404: [UserErrorResponse, 'The user cannot have a wrapped'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async computedWrapped(req: RequestWithToken, res: Response<WrappedResponse>): Promise<void> {
    const { id: rawUserId } = req.params;

    try {
      const userId = parseInt(rawUserId, 10);

      const wrapped = await new WrappedService().ensureWrappedForUser(userId);
      if (wrapped == null) {
        sendError<UserErrorResponse>(res, 404, 'WRAPPED_NOT_FOUND', 'Wrapped not found for user.');
        return;
      }

      res.json(WrappedService.asWrappedResponse(wrapped));
    } catch (error) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/users/{id}/settings',
    operationId: 'getUserSettings',
    summary: 'Get all user settings',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [UserSettingsResponse, 'The user\'s settings'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getUserSettings(req: RequestWithToken, res: Response<UserSettingsResponse>): Promise<void> {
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

  @Operation({
    method: 'patch',
    path: '/users/{id}/settings',
    operationId: 'patchUserSettings',
    summary: 'Update user settings',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: PatchUserSettingsRequest, description: 'The settings to update' },
    responses: {
      200: [UserSettingsResponse, 'The updated user settings'],
      400: [UserErrorResponse, 'Invalid theme choice'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async patchUserSettings(req: RequestWithToken, res: Response<UserSettingsResponse>): Promise<void> {
    const { id: rawUserId } = req.params;
    const body = req.body as PatchUserSettingsRequest;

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
      await store.setSettings(userId, body);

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

  @Operation({
    method: 'get',
    path: '/users/{id}/organ-settings',
    operationId: 'getOrganSettings',
    summary: 'Get all settings of an organ, like its theme',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the organ' }),
    },
    responses: {
      200: [OrganSettingsResponse, 'The organ\'s settings'],
      400: [UserErrorResponse, 'User is not an organ'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getOrganSettings(req: RequestWithToken, res: Response<OrganSettingsResponse>): Promise<void> {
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

  @Operation({
    method: 'patch',
    path: '/users/{id}/organ-settings',
    operationId: 'patchOrganSettings',
    summary: 'Update settings of an organ, like its theme',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the organ' }),
    },
    body: { schema: PatchOrganSettingsRequest, description: 'The settings to update' },
    responses: {
      200: [OrganSettingsResponse, 'The updated organ settings'],
      400: [UserErrorResponse, 'User is not an organ, or the theme key is invalid'],
      404: [UserErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async patchOrganSettings(req: RequestWithToken, res: Response<OrganSettingsResponse>): Promise<void> {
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
      await store.setSettings(organ.id, body);
      const settings = await store.getAllSettings(organ.id);
      res.json(OrganSettingsStore.asOrganSettingsResponse(settings));
    } catch (error) {
      this.logger.error('user.update_organ_settings.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/users/{id}/user-type',
    operationId: 'patchUserType',
    summary: 'Update user type',
    tag: 'users',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    body: { schema: PatchUserTypeRequest, description: 'The user type to update to' },
    responses: {
      200: [UserResponse, 'The updated user'],
      400: [UserErrorResponse, 'Invalid user type change (`INVALID_USER_TYPE_CHANGE`)'],
      404: [UserErrorResponse, 'User not found (`USER_NOT_FOUND`)'],
      409: [UserErrorResponse, 'User already has this type (`USER_ALREADY_HAS_TYPE`), missing email (`MISSING_EMAIL`), missing member ID (`MISSING_MEMBER_ID`), or the email is already in use (`EMAIL_ALREADY_IN_USE`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async patchUserType(req: RequestWithToken, res: Response<UserResponse>): Promise<void> {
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

      await new UserService().updateUserType(user, body.userType);
      const updatedUser = await new UserService().getSingleUser(userId);
      const response = UserService.asUserResponse(updatedUser, true);
      if (!await this.canSeeEmail(req, UserController.getRelation(req))) {
        response.email = undefined;
      }
      res.status(200).json(response);
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.update_type.failed', e);
    }
  }

  @Operation({
    method: 'get',
    path: '/users/recently-charged',
    operationId: 'getRecentlyChargedUsers',
    summary: 'Get users recently charged by the caller via an authenticated point of sale. Returns distinct buyers ordered by most recent transaction first, intended for quick suggestions in the authenticated POS flow.',
    tag: 'users',
    query: {
      take: z.int().optional().meta({ description: 'How many users the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many users should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserResponse, 'List of recently charged users.'],
      400: [UserErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getRecentlyChargedUsers(req: RequestWithToken, res: Response<PaginatedUserResponse>): Promise<void> {
    this.logger.trace('user.list_recently_charged');

    let pagination;
    try {
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<UserErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [users, count] = await new TransactionService()
        .getRecentlyChargedUsers(req.token.user.id, pagination);
      const records = users.map((u) => UserService.asUserResponse(u));
      if (!await this.canSeeEmail(req, 'all')) {
        records.forEach((u) => { u.email = undefined; });
      }
      res.status(200).json(toResponse(records, count, pagination));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('user.list_recently_charged.failed', e);
    }
  }
}
