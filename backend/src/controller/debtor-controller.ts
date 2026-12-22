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
 * @module debtors
 */

import BaseController, { BaseControllerOptions } from './base-controller';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import DebtorService from '../service/debtor-service';
import { asArrayOfDates, asArrayOfUserTypes, asFromAndTillDate, asReturnFileType } from '../helpers/validators';
import { HandoutFinesRequest, NotifyDebtRequest } from './request/debtor-request';
import { handoutFinesRequestSpec, notifyDebtRequestSpec } from './request/validators/debtor-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import { InvalidInputError, PdfError } from '../errors';
import FineReportPdfService from '../service/pdf/fine-report-pdf-service';
import {
  DebtorErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import {
  FineHandoutEventResponse,
  FineReportResponse,
  PaginatedFineHandoutEventResponse,
  PaginatedUserToFineResponse,
} from './response/debtor-response';
import { ValidationResponse } from './response/validation-response';
import { FileContents, Operation } from '../openapi/operation';

/**
 * Controller for the `/fines` endpoints in the {@link debtors | debtors} module. Covers
 * the full handout pipeline (eligibility, warning, batch creation, undo) and the
 * treasurer-facing fine reports. Waiving lives on the user controller; see
 * {@link users!UserController.waiveUserFines | waiveUserFines} (`POST /users/<id>/fines/waive`).
 */
export default class DebtorController extends BaseController {
  private logger: Logger = log4js.getLogger('DebtorController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register(HandoutFinesRequest, handoutFinesRequestSpec);
    globalAsyncValidatorRegistry.register(NotifyDebtRequest, notifyDebtRequestSpec);
  }

  public getPolicy(): Policy {
    return {
      '/:id(\\d+)': {
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Fine', ['*']),
          handler: this.deleteFine.bind(this),
        },
      },
      '/eligible': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.calculateFines.bind(this),
        },
      },
      '/handouts': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.returnAllFineHandoutEvents.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Fine', ['*']),
          handler: this.handoutFines.bind(this),
          body: { schema: HandoutFinesRequest },
        },
      },
      '/handouts/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.returnSingleFineHandoutEvent.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Fine', ['*']),
          handler: this.deleteFineHandout.bind(this),
        },
      },
      '/notify': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'notify', 'all', 'Fine', ['*']),
          handler: this.notifyAboutFutureFines.bind(this),
          body: { schema: HandoutFinesRequest },
        },
      },
      '/notify/debt': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'notify', 'all', 'Fine', ['*']),
          handler: this.notifyAboutDebt.bind(this),
          body: { schema: NotifyDebtRequest },
        },
      },
      '/report': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getFineReport.bind(this),
        },
      },
      '/report/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getFineReportPdf.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/fines/handouts',
    operationId: 'returnAllFineHandoutEvents',
    summary: 'Get all fine handout events',
    tag: 'debtors',
    query: {
      take: z.int().optional().meta({ description: 'How many entries the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many entries should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedFineHandoutEventResponse, 'All existing fine handout events'],
      400: [DebtorErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllFineHandoutEvents(req: RequestWithToken, res: Response<PaginatedFineHandoutEventResponse>): Promise<void> {
    this.logger.trace('fine.list_handout_events');

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [events, count] = await new DebtorService().getFineHandoutEvents({ take, skip });
      const records = events.map((e) => DebtorService.asBaseFineHandoutEventResponse(e));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('fine.list_handout_events.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/fines/handouts/{id}',
    operationId: 'returnSingleFineHandoutEvent',
    summary: 'Get a fine handout event',
    tag: 'debtors',
    params: {
      id: z.int().meta({ description: 'The id of the fine handout event which should be returned' }),
    },
    responses: {
      200: [FineHandoutEventResponse, 'Requested fine handout event with corresponding fines'],
      404: [DebtorErrorResponse, 'Fine handout event not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSingleFineHandoutEvent(req: RequestWithToken, res: Response<FineHandoutEventResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.get_handout_event', { id });

    try {
      const event = await new DebtorService().getSingleFineHandoutEvent(Number.parseInt(id, 10));
      if (!event) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_HANDOUT_EVENT_NOT_FOUND', 'Fine handout event not found.');
        return;
      }
      res.json(DebtorService.asFineHandoutEventResponse(event));
    } catch (error) {
      this.logger.error('fine.get_handout_event.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/fines/{id}',
    operationId: 'deleteFine',
    summary: 'Delete a fine',
    tag: 'debtors',
    params: {
      id: z.int().meta({ description: 'The id of the fine which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [DebtorErrorResponse, 'Fine not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteFine(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.delete', { id });

    try {
      const parsedId = Number.parseInt(id, 10);
      const fine = await new DebtorService().deleteFine(parsedId, req.token.user);
      if (!fine) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_NOT_FOUND', 'Fine not found.');
        return;
      }

      res.status(204).send();
    } catch (error) {
      this.logger.error('fine.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/fines/eligible',
    operationId: 'calculateFines',
    summary: 'Return all users that had at most -5 euros balance both now and on the reference date. For all these users, also return their fine based on the reference date.',
    tag: 'debtors',
    query: {
      userTypes: z.array(z.string()).optional().meta({ description: 'List of all user types fines should be calculated for (MEMBER, ORGAN, VOUCHER, LOCAL_USER, LOCAL_ADMIN, INVOICE, AUTOMATIC_INVOICE).' }),
      referenceDates: z.array(z.string()).meta({ description: 'Dates to base the fines on. Every returned user has at least five euros debt on every reference date. The height of the fine is based on the first date in the array.' }),
      take: z.int().optional().meta({ description: 'How many fines the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many fines should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserToFineResponse, 'List of eligible fines'],
      400: [DebtorErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async calculateFines(req: RequestWithToken, res: Response<PaginatedUserToFineResponse>): Promise<void> {
    this.logger.trace('fine.calculate');

    let params;
    let pagination;
    try {
      if (req.query.referenceDates === undefined) throw new InvalidInputError('referenceDates is required');
      const referenceDates = asArrayOfDates(req.query.referenceDates);
      if (referenceDates === undefined) throw new InvalidInputError('referenceDates is not a valid array');
      params = {
        userTypes: asArrayOfUserTypes(req.query.userTypes),
        referenceDates,
      };
      if (params.userTypes === undefined && req.query.userTypes !== undefined) throw new InvalidInputError('userTypes is not a valid array of UserTypes');
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const fines = await new DebtorService().calculateFinesOnDate(params);
      res.json(toResponse(
        fines.slice(pagination.skip, pagination.skip + pagination.take),
        fines.length,
        pagination,
      ));
    } catch (error) {
      this.logger.error('fine.calculate.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/fines/handouts',
    operationId: 'handoutFines',
    summary: 'Handout fines to all given users. Fines will be handed out "now" to prevent rewriting history.',
    tag: 'debtors',
    body: { schema: HandoutFinesRequest },
    responses: {
      201: [FineHandoutEventResponse, 'Created fine handout event with corresponding fines'],
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async handoutFines(req: RequestWithToken, res: Response<FineHandoutEventResponse>): Promise<void> {
    const body = req.body as HandoutFinesRequest;
    this.logger.trace('fine.handout', { request: body });

    const referenceDate = new Date(body.referenceDate);

    try {
      const event = await new DebtorService().handOutFines({ referenceDate, userIds: body.userIds }, req.token.user);
      res.status(201).json(DebtorService.asFineHandoutEventResponse(event));
    } catch (error) {
      this.logger.error('fine.handout.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/fines/handouts/{id}',
    operationId: 'deleteFineHandout',
    summary: 'Delete a fine handout event',
    tag: 'debtors',
    params: {
      id: z.int().meta({ description: 'The id of the fine handout event which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [DebtorErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteFineHandout(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.delete_handout', { id });

    try {
      const parsedId = Number.parseInt(id, 10);
      const deleted = await new DebtorService().deleteFineHandout(parsedId, req.token.user);
      if (deleted == null) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_HANDOUT_EVENT_NOT_FOUND', 'Fine handout event not found.');
        return;
      }

      res.status(204).send();
    } catch (error) {
      this.logger.error('fine.delete_handout.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/fines/notify',
    operationId: 'notifyAboutFutureFines',
    summary: 'Send an email to all given users about their possible future fine.',
    tag: 'debtors',
    body: { schema: HandoutFinesRequest },
    responses: {
      204: 'Success',
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async notifyAboutFutureFines(req: RequestWithToken, res: Response<never>): Promise<void> {
    const body = req.body as HandoutFinesRequest;
    this.logger.trace('fine.notify_future', { request: body });

    const referenceDate = new Date(body.referenceDate);

    try {
      await new DebtorService().sendFineWarnings({ referenceDate, userIds: body.userIds });
      res.status(204).send();
    } catch (error) {
      this.logger.error('fine.notify_future.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/fines/notify/debt',
    operationId: 'notifyAboutDebt',
    summary: 'Send an email to all given users that their balance is negative, without mentioning fines.',
    tag: 'debtors',
    body: { schema: NotifyDebtRequest },
    responses: {
      204: 'Success',
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async notifyAboutDebt(req: RequestWithToken, res: Response<never>): Promise<void> {
    const body = req.body as NotifyDebtRequest;
    this.logger.trace('fine.notify_debt', { request: body });

    try {
      await new DebtorService().sendDebtNotifications({ userIds: body.userIds });
      res.status(204).send();
    } catch (error) {
      this.logger.error('fine.notify_debt.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/fines/report',
    operationId: 'getFineReport',
    summary: 'Get a report of all fines',
    tag: 'debtors',
    query: {
      fromDate: z.string().optional().meta({ description: 'The start date of the report, inclusive' }),
      tillDate: z.string().optional().meta({ description: 'The end date of the report, exclusive' }),
    },
    responses: {
      200: [FineReportResponse, 'The requested report'],
      400: [DebtorErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getFineReport(req: RequestWithToken, res: Response<FineReportResponse>): Promise<void> {
    this.logger.trace('fine.get_report');

    let fromDate, tillDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fromDate = filters.fromDate;
      tillDate = filters.tillDate;
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new DebtorService().getFineReport(fromDate, tillDate);
      res.json(DebtorService.asFineReportResponse(report));
    } catch (error) {
      this.logger.error('fine.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/fines/report/pdf',
    operationId: 'getFineReportPdf',
    summary: 'Get a report of all fines in pdf format',
    tag: 'debtors',
    query: {
      fromDate: z.string().meta({ description: 'The start date of the report, inclusive' }),
      tillDate: z.string().meta({ description: 'The end date of the report, exclusive' }),
      fileType: z.enum(['PDF', 'HTML']).optional().meta({ description: 'The file type of the report (default PDF)' }),
    },
    responses: {
      200: [FileContents, 'The requested report', 'application/pdf'],
      400: [DebtorErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [DebtorErrorResponse, 'PDF Generator service failed'],
    },
  })
  public async getFineReportPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    this.logger.trace('fine.get_report_pdf');

    let fromDate, tillDate;
    let fileType: ReturnFileType;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fromDate = filters.fromDate;
      tillDate = filters.tillDate;
      fileType = asReturnFileType(req.query.fileType);
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new DebtorService().getFineReport(fromDate, tillDate);

      const buffer = await new FineReportPdfService().output(report, fileType);
      const from = `${fromDate.getFullYear()}${fromDate.getMonth() + 1}${fromDate.getDate()}`;
      const to = `${tillDate.getFullYear()}${tillDate.getMonth() + 1}${tillDate.getDate()}`;
      sendPdfOrHtml(res, buffer, `fine-report-${from}-${to}`, fileType);
    } catch (error) {
      this.logger.error('fine.get_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<DebtorErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

}
