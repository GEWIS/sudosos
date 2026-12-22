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
 * This is the module page of the inactive-administrative-cost-controller
 * @module internal/controllers
 */

import BaseController, { BaseControllerOptions } from './base-controller';
import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import InactiveAdministrativeCostService, { InactiveAdministrativeCostFilterParameters } from '../service/inactive-administrative-cost-service';
import { parseInactiveAdministrativeCostFilterParameters } from './request/filters/inactive-administrative-cost-filters';
import {
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
} from './request/inactive-administrative-cost-request';
import {
  ConflictError,
  InsufficientBalanceError,
  NotImplementedError,
  PdfError,
} from '../errors';
import {
  createInactiveAdministrativeCostRequestSpec,
  handoutInactiveAdministrativeCostsRequestSpec,
} from './request/validators/inactive-administrative-cost-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import { asBoolean, asFromAndTillDate } from '../helpers/validators';
import { formatTitleDate } from '../helpers/pdf';
import InactiveAdministrativeCostReportPdfService from '../service/pdf/inactive-administrative-cost-report-pdf-service';
import {
  InactiveAdministrativeCostErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';


export default class InactiveAdministrativeCostController extends BaseController {
  /**
   * Reference to the logger instance.
   */
  private logger: Logger = log4js.getLogger('InactiveAdministrativeCostController');

  /**
   * Creates a new InactiveAdministrativeCost controller instance
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('CreateInactiveAdministrativeCostRequest', createInactiveAdministrativeCostRequestSpec);
    globalAsyncValidatorRegistry.register('HandoutInactiveAdministrativeCostsRequest', handoutInactiveAdministrativeCostsRequestSpec);
  }

  /**
     * @inheritDoc
     */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getAllInactiveAdministrativeCosts.bind(this),
        },
        POST: {
          body: { modelName: 'CreateInactiveAdministrativeCostRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.createInactiveAdministrativeCost.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getSingleInactiveAdministrativeCost.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.deleteInactiveAdministrativeCost.bind(this),
        },
      },
      '/eligible-users': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.checkInactiveUsers.bind(this),
        },
      },
      '/notify': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'notify', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.notifyInactiveUsers.bind(this),
          body: { modelName: 'HandoutInactiveAdministrativeCostsRequest' },
        },
      },
      '/handout': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.handoutInactiveAdministrativeCost.bind(this),
          body: { modelName: 'HandoutInactiveAdministrativeCostsRequest' },
        },
      },
      '/report': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getInactiveAdministrativeCostReport.bind(this),
        },
      },
      '/report/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getInactiveAdministrativeCostReportPdf.bind(this),
        },
      },
    };
  }

  /**
   * GET /inactive-administrative-costs
   * @summary Returns all inactive administrative costs in the system.
   * @operationId getAllInactiveAdministrativeCosts
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} fromId.query - Filter on the id of the user
   * @param {integer} inactiveAdministrativeCostId.query - Filter on the id of entity
   * @param {integer} take.query - How many inactive administrative costs the endpoint should return
   * @param {integer} skip.query - How many inactive administrative costs should be skipped (for pagination)
   * @return {PaginatedInactiveAdministrativeCostResponse} 200 - All existing inactive administrative costs
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation Error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllInactiveAdministrativeCosts(req: RequestWithToken, res: Response): Promise<void> {
    const { body } = req;
    this.logger.trace('inactive_administrative_cost.list', { filters: body });

    let take;
    let skip;
    let filter: InactiveAdministrativeCostFilterParameters;

    try {
      const pagination = parseRequestPagination(req);
      filter = parseInactiveAdministrativeCostFilterParameters(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // Handle request
    try {
      const [costs, count] = await new InactiveAdministrativeCostService().getPaginatedInactiveAdministrativeCosts(
        filter, { take, skip },
      );
      const records = costs.map((c) => InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(c));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/{id}
   * @summary Returns a single inactive administrative cost entity
   * @operationId getInactiveAdministrativeCosts
   * @param {integer} id.path.required - The id of the requested inactive administrative cost
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @return {InactiveAdministrativeCostResponse} 200 - All existing inactive administrative cost
   * @return {InactiveAdministrativeCostErrorResponse} 404 - InactiveAdministrativeCost not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const inactiveAdministrativeCostId = parseInt(id, 10);
    this.logger.trace('inactive_administrative_cost.get', { id: inactiveAdministrativeCostId });

    try {
      const inactiveAdministrativeCosts: InactiveAdministrativeCost[] = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts(
        { inactiveAdministrativeCostId },
      );

      const inactiveAdministrativeCost = inactiveAdministrativeCosts[0];
      if (!inactiveAdministrativeCost) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 404, 'COST_NOT_FOUND', 'Unknown inactive administrative cost ID.',
        );
        return;
      }

      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(inactiveAdministrativeCost));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }

  }

  /**
   * POST /inactive-administrative-costs
   * @summary Charge one user by hand, without checking whether they are inactive or were warned.
   * @operationId createInactiveAdministrativeCosts
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {CreateInactiveAdministrativeCostRequest} request.body.required -
   * The inactive administrative cost which should be created
   * @return {InactiveAdministrativeCostResponse} 201 - The created inactive administrative cost entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {InactiveAdministrativeCostErrorResponse} 409 - The user has no balance to charge (`INSUFFICIENT_BALANCE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {InactiveAdministrativeCostErrorResponse} 501 - Not implemented
   */
  public async createInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const body   = req.body as CreateInactiveAdministrativeCostRequest;
    this.logger.trace('inactive_administrative_cost.create', { request: body });

    // handle request
    try {
      const inactiveAdministrativeCost = await new InactiveAdministrativeCostService()
        .createInactiveAdministrativeCost(body, req.token.user);
      res.status(201).json(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(inactiveAdministrativeCost));
    } catch (error) {
      if (error instanceof InsufficientBalanceError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'The user has no balance to charge.');
        return;
      }
      if (error instanceof NotImplementedError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 501, 'NOT_IMPLEMENTED', error.message);
        return;
      }
      this.logger.error('inactive_administrative_cost.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /inactive-administrative-costs/{id}
   * @summary Deletes an inactive administrative cost.
   * @operationId deleteInactiveAdministrativeCost
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the inactive administrative cost which should be deleted.
   * @return {InactiveAdministrativeCostErrorResponse} 404 - InactiveAdministrativeCost not found
   * @return {InactiveAdministrativeCostErrorResponse} 409 - The charged user is deleted (`USER_DELETED`)
   * @return 204 - Deletion success
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const inactiveAdministrativeCostId = parseInt(id, 10);
    this.logger.trace('inactive_administrative_cost.delete', { id: inactiveAdministrativeCostId });

    try {
      const deleted = await new InactiveAdministrativeCostService()
        .deleteInactiveAdministrativeCost(inactiveAdministrativeCostId, req.token.user);
      if (!deleted) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 404, 'COST_NOT_FOUND', 'InactiveAdministrativeCost not found.',
        );
        return;
      }
      res.status(204).send();
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 409, 'USER_DELETED', 'Cannot delete the inactive administrative cost of a deleted user.',
        );
        return;
      }
      this.logger.error('inactive_administrative_cost.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/eligible-users
   * @summary Find all users who are eligible for notification or creation of inactive administrative cost
   * @operationId getInactiveAdministrativeCostsEligibleUsers
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {boolean} notification.query - If true, returns the users to warn: inactive for 2 years or more and not
   * warned since. Otherwise returns the users to charge: inactive for 3 years or more, warned at least a year ago
   * and not charged in the last year. Both only contain users with a positive balance.
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @return {PaginatedUserToInactiveAdministrativeCostResponse} 200 - List of eligible users
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async checkInactiveUsers(req: RequestWithToken, res: Response): Promise<void> {
    const { body } = req;
    this.logger.trace('inactive_administrative_cost.check_inactive_users', { request: body });

    let notification: boolean;
    let pagination;
    try {
      notification = asBoolean(req.query.notification);
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const usersResponses = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification });
      res.json(toResponse(
        usersResponses.slice(pagination.skip, pagination.skip + pagination.take),
        usersResponses.length,
        pagination,
      ));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.check_inactive_users.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /inactive-administrative-costs/notify
   * @summary Warn users that they will be charged in a year. Users that are not eligible for a warning are skipped.
   * @operationId notifyInactiveAdministrativeCostsUsers
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {HandoutInactiveAdministrativeCostsRequest} request.body.required -
   * The users that should be notified
   * @return 204 - Success
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async notifyInactiveUsers(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as HandoutInactiveAdministrativeCostsRequest;
    this.logger.trace('inactive_administrative_cost.notify', { request: body });

    try {
      await new InactiveAdministrativeCostService().sendInactiveNotification(body);
      res.status(204).send();
    } catch (error) {
      this.logger.error('inactive_administrative_cost.notify.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /inactive-administrative-costs/handout
   * @summary Charge the given users. Users that are not eligible for a charge are skipped.
   * @operationId handoutInactiveAdministrativeCostsUsers
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {HandoutInactiveAdministrativeCostsRequest} request.body.required -
   * The users that should be fined
   * @return {Array<InactiveAdministrativeCostResponse>} 201 - The costs of the users that were charged
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async handoutInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as HandoutInactiveAdministrativeCostsRequest;
    this.logger.trace('inactive_administrative_cost.handout', { request: body });

    try {
      const inactiveAdministrativeCosts = await new InactiveAdministrativeCostService().handOutInactiveAdministrativeCost(body, req.token.user);
      const response = inactiveAdministrativeCosts.map((c) => InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(c));

      res.status(201).json(response);
    } catch (error) {
      this.logger.error('inactive_administrative_cost.handout.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/report
   * @summary Get a report of all inactive administrative costs
   * @operationId getInactiveAdministrativeCostReport
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {string} fromDate.query - The start date of the report, inclusive
   * @param {string} tillDate.query - The end date of the report, exclusive
   * @return {InactiveAdministrativeCostReportResponse} 200 - The requested report
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.get_report', { query: req.query });

    let fromDate, tillDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fromDate = filters.fromDate;
      tillDate = filters.tillDate;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, tillDate);
      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(report));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/report/pdf
   * @summary Get a report of all inactive administrative costs in pdf format
   * @operationId getInactiveAdministrativeCostReportPdf
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {string} fromDate.query.required - The start date of the report, inclusive
   * @param {string} tillDate.query.required - The end date of the report, exclusive
   * @returns {string} 200 - The requested report - application/pdf
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error
   * @return {InactiveAdministrativeCostErrorResponse} 502 - PDF Generator service failed
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getInactiveAdministrativeCostReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.get_report_pdf', { query: req.query });

    let fromDate, tillDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fromDate = filters.fromDate;
      tillDate = filters.tillDate;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, tillDate);

      const pdf = await new InactiveAdministrativeCostReportPdfService().pdf(report);
      const from = formatTitleDate(fromDate);
      const to = formatTitleDate(tillDate);
      const fileName = `inactive-cost-report-${from}-${to}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(pdf);
    } catch (error) {
      this.logger.error('inactive_administrative_cost.get_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.',
        );
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }


}
