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
import { z } from 'zod';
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
import { BaseUserNotificationPreferenceResponse, PaginatedUserNotificationPreferenceResponse } from './response/user-notification-preference-response';
import { Operation } from '../openapi/operation';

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
          body: { schema: UserNotificationPreferenceUpdateRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await UserNotificationController.getRelation(req), 'UserNotificationPreference', ['*']),
          handler: this.updateUserNotificationPreference.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/user-notification-preferences',
    operationId: 'getAllUserNotificationPreferences',
    summary: 'Returns all user notification preferences in the system.',
    tag: 'userNotificationPreferences',
    query: {
      userNotificationPreferenceId: z.int().optional().meta({ description: 'Filter on the user notification preference id' }),
      userId: z.int().optional().meta({ description: 'Filter on the user id' }),
      type: z.string().optional().meta({ description: 'Filter on the notification type' }),
      channel: z.string().optional().meta({ description: 'Filter on the notification channel' }),
      enabled: z.boolean().optional().meta({ description: 'Filter on enabled preferences' }),
      isMandatory: z.boolean().optional().meta({ description: 'Filter on mandatory preferences' }),
      take: z.int().optional().meta({ description: 'How many notification preferences the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many notification preferences should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserNotificationPreferenceResponse, 'Matching notification preferences'],
      400: [UserNotificationPreferenceErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllUserNotificationPreferences(req: RequestWithToken, res: Response<PaginatedUserNotificationPreferenceResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/user-notification-preferences/{id}',
    operationId: 'getSingleUserNotificationPreference',
    summary: 'Return a single user notification preferences in the system.',
    tag: 'userNotificationPreferences',
    params: {
      id: z.int().meta({ description: 'The id of the user notification preference' }),
    },
    responses: {
      200: [BaseUserNotificationPreferenceResponse, 'The existing user notification preference'],
      404: [UserNotificationPreferenceErrorResponse, 'User notification preference not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleUserNotificationPreference(req: RequestWithToken, res: Response<BaseUserNotificationPreferenceResponse>): Promise<void> {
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

  @Operation({
    method: 'patch',
    path: '/user-notification-preferences/{id}',
    operationId: 'updateUserNotificationPreference',
    summary: 'Update a user notification preferences in the system.',
    tag: 'userNotificationPreferences',
    params: {
      id: z.int().meta({ description: 'The id of the user notification preference' }),
    },
    body: { schema: UserNotificationPreferenceUpdateRequest, description: 'The user notification preference update to process' },
    responses: {
      200: [BaseUserNotificationPreferenceResponse, 'The updated user notification preference'],
      400: [UserNotificationPreferenceErrorResponse, 'Invalid request or mandatory preference'],
      404: [UserNotificationPreferenceErrorResponse, 'User notification preference not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateUserNotificationPreference(req: RequestWithToken, res: Response<BaseUserNotificationPreferenceResponse>): Promise<void> {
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
        params,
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
   * @return whether notification preference is connected to user token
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
