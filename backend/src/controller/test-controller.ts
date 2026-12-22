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
 * This is the module page of the test-controller.
 *
 * @module internal/controllers
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import Notifier, { HelloWorldOptions } from '../notifications';
import { InternalServerErrorResponse, sendError } from './response/error-response';
import { NotificationTypes } from '../notifications/notification-types';
import { Operation } from '../openapi/operation';

export default class TestController extends BaseController {
  /**
   * Reference to the logger instance.
   */
  private logger: Logger = log4js.getLogger('TestController');

  /**
   * Creates a new test controller instance.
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
      '/hello-world': {
        POST: {
          policy: async () => Promise.resolve(true),
          handler: this.helloWorld.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'post',
    path: '/test/hello-world',
    operationId: 'helloworld',
    summary: 'Get a beautiful Hello World email to your inbox',
    tag: 'test',
    responses: {
      204: 'Success',
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async helloWorld(req: RequestWithToken, res: Response<never>): Promise<void> {
    this.logger.trace('test.hello_world');

    try {
      await Notifier.getInstance().notify({
        type: NotificationTypes.HelloWorld,
        userId: req.token.user.id,
        params: new HelloWorldOptions(req.token.user.firstName),
      });
      res.status(204).send();
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
