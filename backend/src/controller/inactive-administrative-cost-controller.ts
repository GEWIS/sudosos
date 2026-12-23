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
  CreateInactiveAdministrativeCostReportRequest,
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
  UpdateInactiveAdministrativeCostReportRequest,
} from './request/inactive-administrative-cost-request';
import {
  ConflictError,
  HighVatGroupNotConfiguredError,
  InsufficientBalanceError,
  InvalidInputError,
  NotImplementedError,
  NotFoundError,
  PdfError,
  ReportedRecordError,
} from '../errors';
import {
  createInactiveAdministrativeCostReportRequestSpec,
  createInactiveAdministrativeCostRequestSpec,
  handoutInactiveAdministrativeCostsRequestSpec,
  updateInactiveAdministrativeCostReportRequestSpec,
} from './request/validators/inactive-administrative-cost-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import { asBoolean, asDate, asFromAndTillDate } from '../helpers/validators';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import InactiveAdministrativeCostReportPdfService from '../service/pdf/inactive-administrative-cost-report-pdf-service';
import {
  InactiveAdministrativeCostErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import { PdfVersionResponse } from './response/simple-file-response';
import { PaginatedUserToInactiveAdministrativeCostResponse } from './response/inactive-administrative-cost-response';
import DineroTransformer from '../entity/transformer/dinero-transformer';


export default class InactiveAdministrativeCostController extends BaseController {
  private logger: Logger = log4js.getLogger('InactiveAdministrativeCostController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('CreateInactiveAdministrativeCostRequest', createInactiveAdministrativeCostRequestSpec);
    globalAsyncValidatorRegistry.register('CreateInactiveAdministrativeCostReportRequest', createInactiveAdministrativeCostReportRequestSpec);
    globalAsyncValidatorRegistry.register('UpdateInactiveAdministrativeCostReportRequest', updateInactiveAdministrativeCostReportRequestSpec);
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
      '/reports': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.listInactiveAdministrativeCostReports.bind(this),
        },
        POST: {
          body: { modelName: 'CreateInactiveAdministrativeCostReportRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.createInactiveAdministrativeCostReport.bind(this),
        },
      },
      '/reports/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getStoredInactiveAdministrativeCostReport.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.updateInactiveAdministrativeCostReport.bind(this),
          body: { modelName: 'UpdateInactiveAdministrativeCostReportRequest' },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.deleteInactiveAdministrativeCostReport.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getStoredInactiveAdministrativeCostReportPdf.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdfs': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.getStoredInactiveAdministrativeCostReportPdfs.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdfs/:pdfId(\\d+)/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.downloadStoredInactiveAdministrativeCostReportPdfVersion.bind(this),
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
    this.logger.trace('inactive_administrative_cost.list', { query: req.query });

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
   * @return {InactiveAdministrativeCostErrorResponse} 409 - The charged user is deleted (`USER_DELETED`) or the cost is included in a stored report (`REPORTED_COST`)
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
      if (error instanceof ReportedRecordError) {
        sendError<InactiveAdministrativeCostErrorResponse>(
          res, 409, 'REPORTED_COST', 'Inactive administrative cost is included in a stored report.',
        );
        return;
      }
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
   * @summary Find all users who are eligible for notification or creation of inactive administrative cost, with their
   * balance, last activity and the amount a charge would deduct now
   * @operationId getInactiveAdministrativeCostsEligibleUsers
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {boolean} notification.query - If true, returns the users to warn: inactive for 2 years or more and not
   * warned since. Otherwise returns the users to charge: inactive for 3 years or more, warned at least a year ago
   * and not charged in the last year. Both only contain users with a positive balance.
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @return {PaginatedUserToInactiveAdministrativeCostResponse} 200 - List of eligible users with their balance, last activity and charge amount, and the configured fee
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async checkInactiveUsers(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.check_inactive_users', { query: req.query });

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
      const eligibleUsers = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification });
      const usersResponses = eligibleUsers
        .slice(pagination.skip, pagination.skip + pagination.take)
        .map((eligible) => InactiveAdministrativeCostService.asUserToInactiveAdministrativeCostResponse(eligible));
      const response: PaginatedUserToInactiveAdministrativeCostResponse = {
        ...toResponse(usersResponses, eligibleUsers.length, pagination),
        administrativeCostValue: DineroTransformer.Instance
          .from(InactiveAdministrativeCostService.getAdministrativeCostValue()).toObject(),
      };
      res.json(response);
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
   * @param {string} fromDate.query.required - The start date of the report, inclusive
   * @param {string} tillDate.query.required - The end date of the report, exclusive
   * @return {InactiveAdministrativeCostReportPreviewResponse} 200 - The requested report
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InactiveAdministrativeCostErrorResponse} 409 - The high VAT group is not set or deleted (`VAT_GROUP_NOT_CONFIGURED`)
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
      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostReportPreviewResponse(report));
    } catch (error) {
      if (error instanceof HighVatGroupNotConfiguredError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'VAT_GROUP_NOT_CONFIGURED', 'The high VAT group is not set in the server settings, or it is deleted.');
        return;
      }
      this.logger.error('inactive_administrative_cost.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/reports
   * @summary Get all stored inactive administrative cost reports, newest first
   * @operationId listInactiveAdministrativeCostReports
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} take.query - How many reports the endpoint should return
   * @param {integer} skip.query - How many reports should be skipped (for pagination)
   * @return {PaginatedInactiveAdministrativeCostReportResponse} 200 - Stored inactive administrative cost reports
   * @return {InactiveAdministrativeCostErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async listInactiveAdministrativeCostReports(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('inactive_administrative_cost.list_reports', { query: req.query });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [reports, count] = await new InactiveAdministrativeCostService()
        .getInactiveAdministrativeCostReports({ take, skip });
      const records = reports.map((r) => InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.list_reports.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /inactive-administrative-costs/reports
   * @summary Store a report of all inactive administrative costs for a period
   * @operationId createInactiveAdministrativeCostReport
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {CreateInactiveAdministrativeCostReportRequest} request.body.required - The period and reference of the report
   * @return {InactiveAdministrativeCostReportResponse} 201 - The stored report
   * @return {ValidationResponse|InactiveAdministrativeCostErrorResponse} 400 - Validation error, invalid date range (`INVALID_DATE_RANGE`) or invalid date filter (`INVALID_FILTER`)
   * @return {InactiveAdministrativeCostErrorResponse} 409 - The period overlaps a stored report (`OVERLAPPING_REPORT`), or the high VAT group is not set or deleted (`VAT_GROUP_NOT_CONFIGURED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateInactiveAdministrativeCostReportRequest;
    this.logger.trace('inactive_administrative_cost.create_report', { request: body });

    let fromDate: Date | undefined;
    let toDate: Date | undefined;
    try {
      fromDate = asDate(body.fromDate);
      toDate = asDate(body.toDate);
      if (!fromDate || !toDate) {
        throw new InvalidInputError('fromDate and toDate must be valid dates.');
      }
    } catch (e) {
      sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport(
        { fromDate, toDate, reference: body.reference.trim() },
        req.token.user,
      );
      await new InactiveAdministrativeCostReportPdfService().storeIssued(report);
      res.status(201).json(InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(report));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'The report period is invalid or in the future.');
        return;
      }
      if (error instanceof HighVatGroupNotConfiguredError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'VAT_GROUP_NOT_CONFIGURED', 'The high VAT group is not set in the server settings, or it is deleted.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'OVERLAPPING_REPORT', 'The report period overlaps an existing inactive administrative cost report.');
        return;
      }
      this.logger.error('inactive_administrative_cost.create_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/reports/{id}
   * @summary Get a stored inactive administrative cost report
   * @operationId getStoredInactiveAdministrativeCostReport
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @return {InactiveAdministrativeCostReportResponse} 200 - The stored report
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getStoredInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('inactive_administrative_cost.get_stored_report', { id });

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }
      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(report));
    } catch (error) {
      this.logger.error('inactive_administrative_cost.get_stored_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /inactive-administrative-costs/reports/{id}
   * @summary Update the reference of a stored inactive administrative cost report
   * @operationId updateInactiveAdministrativeCostReport
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @param {UpdateInactiveAdministrativeCostReportRequest} request.body.required - The new reference
   * @return {InactiveAdministrativeCostReportResponse} 200 - The updated report
   * @return {ValidationResponse|InactiveAdministrativeCostErrorResponse} 400 - Validation error
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`)
   * @return {InactiveAdministrativeCostErrorResponse} 409 - Inactive administrative cost report is cancelled (`COST_REPORT_CANCELLED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const body = req.body as UpdateInactiveAdministrativeCostReportRequest;
    this.logger.trace('inactive_administrative_cost.update_report', { id, request: body });

    try {
      const report = await new InactiveAdministrativeCostService().updateInactiveAdministrativeCostReport(
        Number.parseInt(id, 10),
        { reference: body.reference.trim() },
        req.token.user,
      );
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }

      await new InactiveAdministrativeCostReportPdfService().storeIssued(report);
      res.json(InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(report));
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'COST_REPORT_CANCELLED', 'Inactive administrative cost report is cancelled.');
        return;
      }
      this.logger.error('inactive_administrative_cost.update_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /inactive-administrative-costs/reports/{id}
   * @summary Cancel a stored inactive administrative cost report. The report and its pdfs are kept, a pdf version with a CANCELLED watermark is added, and the period is freed for a new report.
   * @operationId deleteInactiveAdministrativeCostReport
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @return 204 - Success
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`)
   * @return {InactiveAdministrativeCostErrorResponse} 409 - Inactive administrative cost report is cancelled (`COST_REPORT_CANCELLED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteInactiveAdministrativeCostReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('inactive_administrative_cost.delete_report', { id });

    try {
      const report = await new InactiveAdministrativeCostService()
        .deleteInactiveAdministrativeCostReport(Number.parseInt(id, 10), req.token.user);
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }

      await new InactiveAdministrativeCostReportPdfService().storeIssued(report);
      res.status(204).send();
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 409, 'COST_REPORT_CANCELLED', 'Inactive administrative cost report is cancelled.');
        return;
      }
      this.logger.error('inactive_administrative_cost.delete_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/reports/{id}/pdf
   * @summary Download the pdf of a stored inactive administrative cost report
   * @operationId getStoredInactiveAdministrativeCostReportPdf
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @returns {string} 200 - The requested inactive administrative cost report PDF - application/pdf
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`)
   * @return {InactiveAdministrativeCostErrorResponse} 502 - PDF Generator service failed (`PDF_SERVICE_FAILED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getStoredInactiveAdministrativeCostReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('inactive_administrative_cost.get_stored_report_pdf', { id });

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }

      const data = await new InactiveAdministrativeCostReportPdfService().download(report);
      sendPdfOrHtml(res, data, `inactive-cost-report-${report.id}`, ReturnFileType.PDF);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }
      this.logger.error('inactive_administrative_cost.get_stored_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/reports/{id}/pdfs
   * @summary List the stored pdf versions of an inactive administrative cost report, newest first
   * @operationId getStoredInactiveAdministrativeCostReportPdfs
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @return {Array<PdfVersionResponse>} 200 - The stored pdf versions
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getStoredInactiveAdministrativeCostReportPdfs(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('inactive_administrative_cost.get_stored_report_pdfs', { id });

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }

      const versions = await new InactiveAdministrativeCostReportPdfService().getVersions(report.id);
      res.status(200).json(versions.map(InactiveAdministrativeCostReportPdfService.asPdfVersionResponse) as PdfVersionResponse[]);
    } catch (error) {
      this.logger.error('inactive_administrative_cost.get_stored_report_pdfs.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /inactive-administrative-costs/reports/{id}/pdfs/{pdfId}/download
   * @summary Download a stored pdf version of an inactive administrative cost report
   * @operationId downloadStoredInactiveAdministrativeCostReportPdfVersion
   * @tags inactiveAdministrativeCosts - Operations of the inactive administrative cost controller
   * @security JWT
   * @param {integer} id.path.required - The id of the stored inactive administrative cost report
   * @param {integer} pdfId.path.required - The id of the stored pdf version
   * @returns {string} 200 - The requested inactive administrative cost report PDF - application/pdf
   * @return {InactiveAdministrativeCostErrorResponse} 404 - Inactive administrative cost report not found (`COST_REPORT_NOT_FOUND`) or pdf not found (`PDF_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async downloadStoredInactiveAdministrativeCostReportPdfVersion(req: RequestWithToken, res: Response): Promise<void> {
    const { id, pdfId } = req.params;
    this.logger.trace('inactive_administrative_cost.download_stored_report_pdf_version', { id, pdfId });

    try {
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'COST_REPORT_NOT_FOUND', 'Inactive administrative cost report not found.');
        return;
      }

      const pdfService = new InactiveAdministrativeCostReportPdfService();
      const pdf = await pdfService.getVersion(report.id, Number.parseInt(pdfId, 10));
      if (!pdf) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 404, 'PDF_NOT_FOUND', 'Inactive administrative cost report PDF not found.');
        return;
      }

      const data = await pdfService.readVersion(pdf);
      sendPdfOrHtml(res, data, `inactive-cost-report-${report.id}-${pdf.id}`, ReturnFileType.PDF);
    } catch (error) {
      this.logger.error('inactive_administrative_cost.download_stored_report_pdf_version.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

}
