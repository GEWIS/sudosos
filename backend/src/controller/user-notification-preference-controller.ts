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

import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import UserNotificationPreferenceService, {
  UserNotificationPreferenceFilterParams,
} from '../service/user-notification-preference-service';
import { parseUserNotificationPreferenceFilters } from './request/filters/user-notification-preference-filters';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import UserNotificationPreference from '../entity/notifications/user-notification-preference';
import {
  UserNotificationPreferenceUpdateParams,
  UserNotificationPreferenceUpdateRequest,
} from './request/user-notification-preference-request';
import {
  InternalServerErrorResponse,
  UserNotificationPreferenceErrorResponse,
  sendError,
} from './response/error-response';
import { asNumber } from '../helpers/validators';
import { MandatoryNotificationPreferenceError } from '../errors';

/**
 * This is the module page of the notification-service.
 *
 * @module notifications
 *
 */

export default class UserNotificationController extends BaseController {
  /**
     * Reference to the logger instance
     */
  private logger: Logger = log4js.getLogger('UserNotificationPreferenceController');

  /**
     * Creates a new UserNotificationPreference controller instance
     * @param options - The options passed to the base controller.
     */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
     * @inheritDoc
     */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await UserNotificationController.filterRelation(req), 'UserNotificationPreference', ['*']),
          handler: this.getAllUserNotificationPreferences.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await UserNotificationController.getRelation(req), 'UserNotificationPreference', ['*']),
          handler: this.getSingleUserNotificationPreference.bind(this),
        },
        PATCH: {
          body: { modelName: 'UserNotificationPreferenceUpdateRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await UserNotificationController.getRelation(req), 'UserNotificationPreference', ['*']),
          handler: this.updateUserNotificationPreference.bind(this),
        },
      },
    };
  }

  /**
     * GET /user-notification-preferences
     * @summary Returns all user notification preferences in the system.
     * @operationId getAllUserNotificationPreferences
     * @tags userNotificationPreferences - Operations of the user notification preference controller
     * @security JWT
     * @param {integer} userNotificationPreferenceId.query - Filter on the user notification preference id
     * @param {integer} userId.query - Filter on the user id
     * @param {string} type.query - Filter on the notification type
     * @param {string} channel.query - Filter on the notification channel
     * @param {boolean} enabled.query - Filter on enabled preferences
     * @param {boolean} isMandatory.query - Filter on mandatory preferences
     * @param {integer} take.query - How many notification preferences the endpoint should return
     * @param {integer} skip.query - How many notification preferences should be skipped (for pagination)
     * @return {PaginatedUserNotificationPreferenceResponse} 200 - Matching notification preferences
     * @return {UserNotificationPreferenceErrorResponse} 400 - Validation error
     * @return {InternalServerErrorResponse} 500 - Internal server error
     */
  public async getAllUserNotificationPreferences(req: RequestWithToken, res: Response): Promise<void> {
    const { body } = req;
    this.logger.trace('user_notification_preference.list', { filters: body });

    let take;
    let skip;
    let filters: UserNotificationPreferenceFilterParams;

    try {
      const pagination = parseRequestPagination(req);
      filters = parseUserNotificationPreferenceFilters(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<UserNotificationPreferenceErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [preferences, count] = await new UserNotificationPreferenceService().getPaginatedUserNotificationPreferences(
        filters, { take, skip },
      );
      const records = preferences.map((p) => UserNotificationPreferenceService.asUserNotificationPreferenceResponse(p));
      res.json(toResponse(records, count, { take, skip }));
    } catch (e) {
      this.logger.error('user_notification_preference.list.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
     * GET /user-notification-preferences/{id}
     * @summary Return a single user notification preferences in the system.
     * @operationId getSingleUserNotificationPreference
     * @tags userNotificationPreferences - Operations of the user notification preference controller
     * @security JWT
     * @param {integer} id.path.required - The id of the user notification preference
     * @return {BaseUserNotificationPreferenceResponse} 200 - The existing user notification preference
     * @return {UserNotificationPreferenceErrorResponse} 404 - User notification preference not found
     * @return {InternalServerErrorResponse} 500 - Internal server error
     */
  public async getSingleUserNotificationPreference(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const userNotificationPreferenceId = parseInt(id, 10);
    this.logger.trace('user_notification_preference.get', { id: userNotificationPreferenceId });

    try {
      const userNotificationPreferences: UserNotificationPreference[] = await new UserNotificationPreferenceService().getUserNotificationPreferences(
        { userNotificationPreferenceId },
      );

      const userNotificationPreference = userNotificationPreferences[0];
      if (!userNotificationPreference) {
        sendError<UserNotificationPreferenceErrorResponse>(res, 404, 'PREFERENCE_NOT_FOUND', 'Unknown user notification preference ID.');
        return;
      }

      const response = UserNotificationPreferenceService.asUserNotificationPreferenceResponse(userNotificationPreference);

      res.json(response);
    } catch (e) {
      this.logger.error('user_notification_preference.get.failed', { id: userNotificationPreferenceId }, e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
     * PATCH /user-notification-preferences/{id}
     * @summary Update a user notification preferences in the system.
     * @operationId updateUserNotificationPreference
     * @tags userNotificationPreferences - Operations of the user notification preference controller
     * @security JWT
     * @param {integer} id.path.required - The id of the user notification preference
     * @param {UserNotificationPreferenceUpdateRequest} request.body.required -
     * The user notification preference update to process
     * @return {BaseUserNotificationPreferenceResponse} 200 - The updated user notification preference
     * @return {UserNotificationPreferenceErrorResponse} 400 - Invalid request or mandatory preference
     * @return {UserNotificationPreferenceErrorResponse} 404 - User notification preference not found
     * @return {InternalServerErrorResponse} 500 - Internal server error
     */
  public async updateUserNotificationPreference(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UserNotificationPreferenceUpdateRequest;
    const { id } = req.params;
    const userNotificationPreferenceId = parseInt(id, 10);
    this.logger.trace('user_notification_preference.update', { id: userNotificationPreferenceId });

    if (body.userNotificationPreferenceId !== undefined && body.userNotificationPreferenceId !== userNotificationPreferenceId) {
      sendError<UserNotificationPreferenceErrorResponse>(res, 400, 'PREFERENCE_ID_MISMATCH', 'Preference ID in the body must match the path.');
      return;
    }

    try {
      const params: UserNotificationPreferenceUpdateParams = {
        ...body,
        userNotificationPreferenceId,
      };

      const userNotificationPreference = await new UserNotificationPreferenceService().updateUserNotificationPreference(
        params, req.token.user,
      );

      if (!userNotificationPreference) {
        sendError<UserNotificationPreferenceErrorResponse>(res, 404, 'PREFERENCE_NOT_FOUND', 'Unknown user notification preference ID.');
        return;
      }

      const response = UserNotificationPreferenceService.asUserNotificationPreferenceResponse(userNotificationPreference);

      res.json(response);
    } catch (e) {
      if (e instanceof MandatoryNotificationPreferenceError) {
        sendError<UserNotificationPreferenceErrorResponse>(res, 400, 'MANDATORY_PREFERENCE', e.message);
        return;
      }
      this.logger.error('user_notification_preference.update.failed', { id: userNotificationPreferenceId }, e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Determines the relation between the user and the notification preference.
   * - Returns own if user is connected to the notification preference
   * - Returns all otherwise.
   * @param req - Express request with user token and filters in query params.
   * @returns 'own' | 'all'
   */
  static async filterRelation(
    req: RequestWithToken,
  ): Promise<'own' | 'all'> {
    try {
      const reqUserId = req.token.user.id;
      const { userId } = parseUserNotificationPreferenceFilters(req);

      if (reqUserId === userId) {
        return 'own';
      }

      return 'all';
    } catch (e) {
      return 'all';
    }
  }

  /**
   * Determines which credentials are needed to get user notification preferences
   *    all if user is not connected to user notification preference
   *    own if user is connected to the notification preference
   * @param req - Request with notification preference id as param
   * @returns whether notification preference is connected to user token
   */
  static async getRelation(
    req: RequestWithToken,
  ): Promise<'all' | 'own'> {

    const preference = await new UserNotificationPreferenceService()
      .getSingleUserNotificationPreference(asNumber(req.params.id));

    if (!preference) return 'all';

    if (preference.userId === req.token.user.id) return 'own';

    return 'all';
  }
}