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
import { z } from 'zod';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import InactiveAdministrativeCostService, { InactiveAdministrativeCostFilterParameters } from '../service/inactive-administrative-cost-service';
import { parseInactiveAdministrativeCostFilterParameters } from './request/filters/inactive-administrative-cost-filters';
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
import {
  InactiveAdministrativeCostErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import {
  InactiveAdministrativeCostReportResponse,
  InactiveAdministrativeCostResponse,
  PaginatedInactiveAdministrativeCostResponse,
  PaginatedUserToInactiveAdministrativeCostResponse,
} from './response/inactive-administrative-cost-response';
import { ValidationResponse } from './response/validation-response';
import { FileContents, Operation } from '../openapi/operation';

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
    globalAsyncValidatorRegistry.register(CreateInactiveAdministrativeCostRequest, createInactiveAdministrativeCostRequestSpec);
    globalAsyncValidatorRegistry.register(HandoutInactiveAdministrativeCostsRequest, handoutInactiveAdministrativeCostsRequestSpec);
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
          body: { schema: CreateInactiveAdministrativeCostRequest },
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
          body: { schema: HandoutInactiveAdministrativeCostsRequest },
        },
      },
      '/handout': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'InactiveAdministrativeCost', ['*']),
          handler: this.handoutInactiveAdministrativeCost.bind(this),
          body: { schema: HandoutInactiveAdministrativeCostsRequest },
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

  @Operation({
    method: 'get',
    path: '/inactive-administrative-costs',
    operationId: 'getAllInactiveAdministrativeCosts',
    summary: 'Returns all inactive administrative costs in the system.',
    tag: 'inactiveAdministrativeCosts',
    query: {
      fromId: z.int().optional().meta({ description: 'Filter on the id of the user' }),
      inactiveAdministrativeCostId: z.int().optional().meta({ description: 'Filter on the id of entity' }),
      take: z.int().optional().meta({ description: 'How many inactive administrative costs the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many inactive administrative costs should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedInactiveAdministrativeCostResponse, 'All existing inactive administrative costs'],
      400: [InactiveAdministrativeCostErrorResponse, 'Validation Error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllInactiveAdministrativeCosts(req: RequestWithToken, res: Response<PaginatedInactiveAdministrativeCostResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/inactive-administrative-costs/{id}',
    operationId: 'getInactiveAdministrativeCosts',
    summary: 'Returns a single inactive administrative cost entity',
    tag: 'inactiveAdministrativeCosts',
    params: {
      id: z.int().meta({ description: 'The id of the requested inactive administrative cost' }),
    },
    responses: {
      200: [InactiveAdministrativeCostResponse, 'All existing inactive administrative cost'],
      404: [InactiveAdministrativeCostErrorResponse, 'InactiveAdministrativeCost not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleInactiveAdministrativeCost(req: RequestWithToken, res: Response<InactiveAdministrativeCostResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/inactive-administrative-costs',
    operationId: 'createInactiveAdministrativeCosts',
    summary: 'Adds and inactive administrative cost to the system.',
    tag: 'inactiveAdministrativeCosts',
    body: { schema: CreateInactiveAdministrativeCostRequest, description: 'The inactive administrative cost which should be created' },
    responses: {
      201: [InactiveAdministrativeCostResponse, 'The created inactive administrative cost entity'],
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      501: [InactiveAdministrativeCostErrorResponse, 'Not implemented'],
    },
  })
  public async createInactiveAdministrativeCost(req: RequestWithToken, res: Response<InactiveAdministrativeCostResponse>): Promise<void> {
    const body   = req.body as CreateInactiveAdministrativeCostRequest;
    this.logger.trace('inactive_administrative_cost.create', { request: body });

    // handle request
    try {
      const inactiveAdministrativeCost = await new InactiveAdministrativeCostService()
        .createInactiveAdministrativeCost(body, req.token.user);
      res.status(201).json(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(inactiveAdministrativeCost));
    } catch (error) {
      if (error instanceof NotImplementedError) {
        sendError<InactiveAdministrativeCostErrorResponse>(res, 501, 'NOT_IMPLEMENTED', error.message);
        return;
      }
      this.logger.error('inactive_administrative_cost.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/inactive-administrative-costs/{id}',
    operationId: 'deleteInactiveAdministrativeCost',
    summary: 'Deletes an inactive administrative cost.',
    tag: 'inactiveAdministrativeCosts',
    params: {
      id: z.int().meta({ description: 'The id of the inactive administrative cost which should be deleted.' }),
    },
    responses: {
      204: 'Deletion success',
      404: [InactiveAdministrativeCostErrorResponse, 'InactiveAdministrativeCost not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteInactiveAdministrativeCost(req: RequestWithToken, res: Response<never>): Promise<void> {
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
      this.logger.error('inactive_administrative_cost.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/inactive-administrative-costs/eligible-users',
    operationId: 'getInactiveAdministrativeCostsEligibleUsers',
    summary: 'Find all users who are eligible for notification or creation of inactive administrative cost',
    tag: 'inactiveAdministrativeCosts',
    query: {
      notification: z.boolean().optional().meta({ description: 'Whether to check for notification or for fine.' }),
      take: z.int().optional().meta({ description: 'How many users the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many users should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserToInactiveAdministrativeCostResponse, 'List of eligible users'],
      400: [InactiveAdministrativeCostErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async checkInactiveUsers(req: RequestWithToken, res: Response<PaginatedUserToInactiveAdministrativeCostResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/inactive-administrative-costs/notify',
    operationId: 'notifyInactiveAdministrativeCostsUsers',
    summary: 'Notify all users which will pay administrative costs within a year',
    tag: 'inactiveAdministrativeCosts',
    body: { schema: HandoutInactiveAdministrativeCostsRequest, description: 'The users that should be notified' },
    responses: {
      204: 'Success',
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async notifyInactiveUsers(req: RequestWithToken, res: Response<never>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/inactive-administrative-costs/handout',
    operationId: 'handoutInactiveAdministrativeCostsUsers',
    summary: 'Handout inactive administrative costs to all users who are eligible.',
    tag: 'inactiveAdministrativeCosts',
    body: { schema: HandoutInactiveAdministrativeCostsRequest, description: 'The users that should be fined' },
    responses: {
      201: [z.array(InactiveAdministrativeCostResponse), 'Success'],
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async handoutInactiveAdministrativeCost(req: RequestWithToken, res: Response<InactiveAdministrativeCostResponse[]>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/inactive-administrative-costs/report',
    operationId: 'getInactiveAdministrativeCostReport',
    summary: 'Get a report of all inactive administrative costs',
    tag: 'inactiveAdministrativeCosts',
    query: {
      fromDate: z.string().optional().meta({ description: 'The start date of the report, inclusive' }),
      tillDate: z.string().optional().meta({ description: 'The end date of the report, exclusive' }),
    },
    responses: {
      200: [InactiveAdministrativeCostReportResponse, 'The requested report'],
      400: [InactiveAdministrativeCostErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getInactiveAdministrativeCostReport(req: RequestWithToken, res: Response<InactiveAdministrativeCostReportResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/inactive-administrative-costs/report/pdf',
    operationId: 'getInactiveAdministrativeCostReportPdf',
    summary: 'Get a report of all inactive administrative costs in pdf format',
    tag: 'inactiveAdministrativeCosts',
    query: {
      fromDate: z.string().meta({ description: 'The start date of the report, inclusive' }),
      tillDate: z.string().meta({ description: 'The end date of the report, exclusive' }),
    },
    responses: {
      200: [FileContents, 'The requested report', 'application/pdf'],
      400: [InactiveAdministrativeCostErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [InactiveAdministrativeCostErrorResponse, 'PDF Generator service failed'],
    },
  })
  public async getInactiveAdministrativeCostReportPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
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
