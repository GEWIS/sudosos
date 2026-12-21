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
import InactiveAdministrativeCostService, { parseInactiveAdministrativeCostFilterParameters, InactiveAdministrativeCostFilterParameters } from '../service/inactive-administrative-cost-service';
import {
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
} from './request/inactive-administrative-cost-request';
import { NotImplementedError } from '../errors';
import {
  createInactiveAdministrativeCostRequestSpec,
  handoutInactiveAdministrativeCostsRequestSpec,
} from './request/validators/inactive-administrative-cost-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import { asBoolean, asFromAndTillDate } from '../helpers/validators';
import { PdfError } from '../errors';
import { formatTitleDate } from '../helpers/pdf';
import InactiveAdministrativeCostReportPdfService from '../service/pdf/inactive-administrative-cost-report-pdf-service';
import { AppDataSource } from '../database/app-data-source';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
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
      const records = InactiveAdministrativeCostService.toArrayResponse(costs);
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
   * @summary Adds and inactive administrative cost to the system.
   * @operationId createInactiveAdministrativeCosts
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {CreateInactiveAdministrativeCostRequest} request.body.required -
   * The inactive administrative cost which should be created
   * @return {InactiveAdministrativeCostResponse} 200 - The created inactive administrative cost entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {InactiveAdministrativeCostErrorResponse} 501 - Not implemented
   */
  public async createInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const body   = req.body as CreateInactiveAdministrativeCostRequest;
    this.logger.trace('inactive_administrative_cost.create', { request: body });

    // handle request
    try {
      const inactiveAdministrativeCost = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new InactiveAdministrativeCostService(manager).createInactiveAdministrativeCost(body);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE,
          entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
          entityId: created.id,
          changes: { forId: body.forId, amount: created.amount.toObject() },
        });
        return created;
      });
      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(inactiveAdministrativeCost));
    } catch (error) {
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
   * @return 204 - Deletion success
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const inactiveAdministrativeCostId = parseInt(id, 10);
    this.logger.trace('inactive_administrative_cost.delete', { id: inactiveAdministrativeCostId });

    try {
      // Check if entity exists before attempting deletion
      const existingCost = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts({ inactiveAdministrativeCostId });
      if (!existingCost || existingCost.length === 0) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 404, 'COST_NOT_FOUND', 'InactiveAdministrativeCost not found.',
        );
        return;
      }

      const deleted = await AppDataSource.manager.transaction(async (manager) => {
        const cost = await new InactiveAdministrativeCostService(manager).deleteInactiveAdministrativeCost(inactiveAdministrativeCostId);
        // Undefined when a concurrent request deleted it first: nothing happened, so nothing is recorded.
        if (!cost) return undefined;
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_DELETE,
          entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
          entityId: inactiveAdministrativeCostId,
          changes: { forId: cost.fromId, amount: cost.amount.toObject() },
        });
        return cost;
      });
      if (!deleted) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 404, 'COST_NOT_FOUND', 'InactiveAdministrativeCost not found.',
        );
        return;
      }
      res.status(204).send();
    } catch (error) {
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
   * @param {boolean} notification.query - Whether to check for notification or for fine.
   * @return {Array<UserToInactiveAdministrativeCostResponse>} 200 - List of eligible users
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async checkInactiveUsers(req: RequestWithToken, res: Response): Promise<void> {
    const { body } = req;
    this.logger.trace('inactive_administrative_cost.check_inactive_users', { request: body });

    try {
      const notification = asBoolean(req.query.notification);

      const usersResponses = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification });

      res.json(usersResponses);
    } catch (error) {
      this.logger.error('inactive_administrative_cost.check_inactive_users.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /inactive-administrative-costs/notify
   * @summary Notify all users which will pay administrative costs within a year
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
   * @summary Handout inactive administrative costs to all users who are eligible.
   * @operationId handoutInactiveAdministrativeCostsUsers
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {HandoutInactiveAdministrativeCostsRequest} request.body.required -
   * The users that should be fined
   * @return {InactiveAdministrativeCostResponse[]} 200 - Success
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async handoutInactiveAdministrativeCost(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as HandoutInactiveAdministrativeCostsRequest;
    this.logger.trace('inactive_administrative_cost.handout', { request: body });

    try {
      const inactiveAdministrativeCosts = await new InactiveAdministrativeCostService().handOutInactiveAdministrativeCost(body, req.token.user);
      const response = InactiveAdministrativeCostService.toArrayResponse(inactiveAdministrativeCosts);

      res.status(200).send(response);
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
   * @param {string} toDate.query - The end date of the report, exclusive
   * @return {InactiveAdministrativeCostReportResponse} 200 - The requested report
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.get_report', { query: req.query });

    let fromDate, toDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.toDate);
      fromDate = filters.fromDate;
      toDate = filters.tillDate;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);
      res.json(report.toResponse());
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
   * @param {string} toDate.query.required - The end date of the report, exclusive
   * @returns {string} 200 - The requested report - application/pdf
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error
   * @return {InactiveAdministrativeCostErrorResponse} 502 - PDF Generator service failed
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getInactiveAdministrativeCostReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.get_report_pdf', { query: req.query });

    let fromDate, toDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.toDate);
      fromDate = filters.fromDate;
      toDate = filters.tillDate;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      const pdf = await new InactiveAdministrativeCostReportPdfService().pdf(report);
      const from = formatTitleDate(fromDate);
      const to = formatTitleDate(toDate);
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
