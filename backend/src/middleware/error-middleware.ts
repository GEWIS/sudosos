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
 * @module internal/middleware
 */

import { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import log4js, { Logger } from 'log4js';
import { applyConfiguredLogLevel } from '../helpers/logging';
import {
  InternalServerErrorResponse,
  RequestBodyErrorResponse,
  sendError,
} from '../controller/response/error-response';
import { sendValidationError } from '../controller/response/validation-response';

/**
 * The fields set on errors created by `http-errors`, which `body-parser` uses.
 */
interface HttpErrorLike {
  type?: string;
  status?: number;
  statusCode?: number;
  expose?: boolean;
  message?: string;
}

type MiddlewareErrorResponse = RequestBodyErrorResponse | InternalServerErrorResponse;

/**
 * Turns errors passed to `next(err)` into structured error responses. It must be
 * registered after all routers. Malformed JSON bodies become a `400` validation
 * error, too large bodies a `413`, and other exposed client errors their own 4xx
 * status, instead of Express' default HTML error page. Any other error is logged
 * and answered with a `500`.
 */
export default class ErrorMiddleware {
  private readonly logger: Logger;

  public constructor() {
    this.logger = log4js.getLogger('ErrorMiddleware');
    applyConfiguredLogLevel(this.logger);
  }

  /**
   * Express error handler. Express recognizes error handlers by their four arguments.
   * @param err - the error passed to `next`.
   * @param req - the express request.
   * @param res - the express response object.
   * @param next - the express next function.
   */
  public handle(err: unknown, req: Request, res: Response, next: NextFunction): void {
    // If a response is already (partially) sent, let Express close the connection.
    if (res.headersSent) {
      next(err);
      return;
    }

    const error = (typeof err === 'object' && err !== null ? err : {}) as HttpErrorLike;

    if (error.type === 'entity.parse.failed') {
      sendValidationError(res, ['Malformed JSON request body.']);
      return;
    }

    const { status, code, message } = ErrorMiddleware.classify(error);
    if (code === 'INTERNAL_SERVER_ERROR') {
      this.logger.error('request.unhandled_error', { method: req.method, path: req.path }, err);
    }
    sendError<MiddlewareErrorResponse>(res, status, code, message);
  }

  /**
   * Determines the response for an error. Anything that is not a known client error is a `500`.
   * @param error - the error passed to `next`.
   */
  private static classify(error: HttpErrorLike): MiddlewareErrorResponse & { status: number } {
    const status = error.status ?? error.statusCode;

    if (error.type === 'entity.too.large' || status === 413) {
      return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' };
    }

    // Other client errors raised while reading the body (unsupported encoding,
    // aborted request, ...). Their messages are marked safe to expose.
    if (error.expose && status !== undefined && status >= 400 && status < 500) {
      return { status, code: 'INVALID_REQUEST_BODY', message: error.message ?? 'Invalid request body.' };
    }

    return { status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error.' };
  }

  /**
   * @returns an error handler to be used by express.
   */
  public getMiddleware(): ErrorRequestHandler {
    return this.handle.bind(this);
  }
}
