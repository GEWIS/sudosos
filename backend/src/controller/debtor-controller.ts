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
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import DebtorService from '../service/debtor-service';
import { FineableUserTypes } from '../entity/user/user';
import { asArrayOfDates, asArrayOfUserTypes, asBoolean, asDate, asFromAndTillDate } from '../helpers/validators';
import { CreateFineReportRequest, HandoutFinesRequest, NotifyDebtRequest, UpdateFineReportRequest } from './request/debtor-request';
import {
  createFineReportRequestSpec,
  handoutFinesRequestSpec,
  notifyDebtRequestSpec,
  updateFineReportRequestSpec,
} from './request/validators/debtor-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import {
  ConflictError,
  HighVatGroupNotConfiguredError,
  InvalidInputError,
  NotFoundError,
  PdfError,
  ReportedRecordError,
  ReportedWaiverError,
} from '../errors';
import FineReportPdfService from '../service/pdf/fine-report-pdf-service';
import {
  DebtorErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import { sendValidationError } from './response/validation-response';
import { PdfVersionResponse } from './response/simple-file-response';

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
    globalAsyncValidatorRegistry.register('CreateFineReportRequest', createFineReportRequestSpec);
    globalAsyncValidatorRegistry.register('UpdateFineReportRequest', updateFineReportRequestSpec);
    globalAsyncValidatorRegistry.register('HandoutFinesRequest', handoutFinesRequestSpec);
    globalAsyncValidatorRegistry.register('NotifyDebtRequest', notifyDebtRequestSpec);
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
          body: { modelName: 'HandoutFinesRequest' },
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
          body: { modelName: 'HandoutFinesRequest' },
        },
      },
      '/notify/debt': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'notify', 'all', 'Fine', ['*']),
          handler: this.notifyAboutDebt.bind(this),
          body: { modelName: 'NotifyDebtRequest' },
        },
      },
      '/report': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getFineReport.bind(this),
        },
      },
      '/reports': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.listFineReports.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Fine', ['*']),
          handler: this.createFineReport.bind(this),
          body: { modelName: 'CreateFineReportRequest' },
        },
      },
      '/reports/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getStoredFineReport.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Fine', ['*']),
          handler: this.updateFineReport.bind(this),
          body: { modelName: 'UpdateFineReportRequest' },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Fine', ['*']),
          handler: this.deleteFineReport.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getStoredFineReportPdf.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdfs': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.getStoredFineReportPdfs.bind(this),
        },
      },
      '/reports/:id(\\d+)/pdfs/:pdfId(\\d+)/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Fine', ['*']),
          handler: this.downloadStoredFineReportPdfVersion.bind(this),
        },
      },
    };
  }

  /**
   * GET /fines/handouts
   * @summary Get all fine handout events
   * @tags debtors - Operations of the debtor controller
   * @operationId returnAllFineHandoutEvents
   * @security JWT
   * @param {integer} take.query - How many entries the endpoint should return
   * @param {integer} skip.query - How many entries should be skipped (for pagination)
   * @return {PaginatedFineHandoutEventResponse} 200 - All existing fine handout events
   * @return {DebtorErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllFineHandoutEvents(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /fines/handouts/{id}
   * @summary Get a fine handout event
   * @tags debtors - Operations of the debtor controller
   * @operationId returnSingleFineHandoutEvent
   * @security JWT
   * @param {integer} id.path.required - The id of the fine handout event which should be returned
   * @return {FineHandoutEventResponse} 200 - Requested fine handout event with corresponding fines
   * @return {DebtorErrorResponse} 404 - Fine handout event not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSingleFineHandoutEvent(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * DELETE /fines/{id}
   * @summary Delete a fine
   * @tags debtors - Operations of the debtor controller
   * @operationId deleteFine
   * @security JWT
   * @param {integer} id.path.required - The id of the fine which should be deleted
   * @return 204 - Success
   * @return {DebtorErrorResponse} 404 - Fine not found
   * @return {DebtorErrorResponse} 409 - The fined user is deleted (`USER_DELETED`), the fine is included in a stored fine report (`REPORTED_FINE`), or deleting it would lower a waiver covered by a stored fine report (`REPORTED_WAIVER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteFine(req: RequestWithToken, res: Response): Promise<void> {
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
      if (error instanceof ReportedWaiverError) {
        sendError<DebtorErrorResponse>(res, 409, 'REPORTED_WAIVER', 'Deleting this fine would require lowering a waiver covered by a stored fine report.');
        return;
      }
      if (error instanceof ReportedRecordError) {
        sendError<DebtorErrorResponse>(res, 409, 'REPORTED_FINE', 'Fine is included in a stored fine report.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'USER_DELETED', 'Cannot delete the fine of a deleted user.');
        return;
      }
      this.logger.error('fine.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/eligible
   * @summary Return all users that had at most -5 euros balance both now and on the reference date.
   *    For all these users, also return their fine based on the reference date.
   * @tags debtors - Operations of the debtor controller
   * @operationId calculateFines
   * @security JWT
   * @param {Array<UserType>} userTypes.query - User types to calculate fines for. MEMBER and LOCAL_USER if omitted. POINT_OF_SALE users are never returned.
   * @param {boolean} active.query - Only active (true) or inactive (false) users. Both if omitted
   * @param {Array<string>} referenceDates.query.required - Dates to base the fines on. Every returned user has at
   *    least five euros debt on every reference date. The height of the fine is based on the first date in the array.
   * @param {integer} take.query - How many fines the endpoint should return
   * @param {integer} skip.query - How many fines should be skipped (for pagination)
   * @return {PaginatedUserToFineResponse} 200 - List of eligible fines
   * @return {DebtorErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async calculateFines(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('fine.calculate');

    let params;
    let pagination;
    try {
      if (req.query.referenceDates === undefined) throw new InvalidInputError('referenceDates is required');
      const referenceDates = asArrayOfDates(req.query.referenceDates);
      if (referenceDates === undefined) throw new InvalidInputError('referenceDates is not a valid array');
      const userTypes = asArrayOfUserTypes(req.query.userTypes);
      if (userTypes === undefined && req.query.userTypes !== undefined) throw new InvalidInputError('userTypes is not a valid array of UserTypes');
      params = {
        userTypes: userTypes ?? FineableUserTypes,
        active: asBoolean(req.query.active),
        referenceDates,
      };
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

  /**
   * POST /fines/handouts
   * @summary Hand out fines, dated now, to the given users who are at least five euros in debt both now and on the reference date. Other users are skipped.
   * @tags debtors - Operations of the debtor controller
   * @operationId handoutFines
   * @security JWT
   * @param {HandoutFinesRequest} request.body.required
   * @return {FineHandoutEventResponse} 201 - Created fine handout event with corresponding fines
   * @return {ValidationResponse} 400 - Validation error, or the reference date is in the future
   * @return {DebtorErrorResponse} 409 - Fines were already handed out after the reference date (`FINES_ALREADY_HANDED_OUT`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async handoutFines(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as HandoutFinesRequest;
    this.logger.trace('fine.handout', { request: body });

    const referenceDate = new Date(body.referenceDate);

    try {
      const event = await new DebtorService().handOutFines({ referenceDate, userIds: body.userIds }, req.token.user);
      res.status(201).json(DebtorService.asFineHandoutEventResponse(event));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendValidationError(res, [error.message]);
        return;
      }
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'FINES_ALREADY_HANDED_OUT', error.message);
        return;
      }
      this.logger.error('fine.handout.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /fines/handouts/{id}
   * @summary Delete a fine handout event
   * @tags debtors - Operations of the debtor controller
   * @operationId deleteFineHandout
   * @security JWT
   * @param {integer} id.path.required - The id of the fine handout event which should be deleted
   * @return 204 - Success
   * @return {DebtorErrorResponse} 404 - Not found error
   * @return {DebtorErrorResponse} 409 - One of the fined users is deleted (`USER_DELETED`), the handout is included in a stored fine report (`REPORTED_FINE_HANDOUT`), or deleting it would lower a waiver covered by a stored fine report (`REPORTED_WAIVER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteFineHandout(req: RequestWithToken, res: Response): Promise<void> {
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
      if (error instanceof ReportedWaiverError) {
        sendError<DebtorErrorResponse>(res, 409, 'REPORTED_WAIVER', 'Deleting this fine handout would require lowering a waiver covered by a stored fine report.');
        return;
      }
      if (error instanceof ReportedRecordError) {
        sendError<DebtorErrorResponse>(res, 409, 'REPORTED_FINE_HANDOUT', 'Fine handout event is included in a stored fine report.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'USER_DELETED', 'Cannot delete a fine handout event with a fine of a deleted user.');
        return;
      }
      this.logger.error('fine.delete_handout.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /fines/notify
   * @summary Send an email to all given users about their possible future fine.
   * @tags debtors - Operations of the debtor controller
   * @operationId notifyAboutFutureFines
   * @security JWT
   * @param {HandoutFinesRequest} request.body.required
   * @return 204 - Success
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async notifyAboutFutureFines(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * POST /fines/notify/debt
   * @summary Send an email to all given users that their balance is negative, without mentioning fines.
   * @tags debtors - Operations of the debtor controller
   * @operationId notifyAboutDebt
   * @security JWT
   * @param {NotifyDebtRequest} request.body.required
   * @return 204 - Success
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async notifyAboutDebt(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /fines/report
   * @summary Get a report of all fines
   * @tags debtors - Operations of the debtor controller
   * @operationId getFineReport
   * @security JWT
   * @param {string} fromDate.query.required - The start date of the report, inclusive
   * @param {string} tillDate.query.required - The end date of the report, exclusive
   * @return {FineReportPreviewResponse} 200 - The requested report
   * @return {DebtorErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {DebtorErrorResponse} 409 - The high VAT group is not set in the server settings, or it is deleted (`VAT_GROUP_NOT_CONFIGURED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getFineReport(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('fine.get_report');

    let fromDate, tillDate;
    try {
      const filters = asFromAndTillDate(req.query.fromDate, req.query.tillDate);
      fromDate = filters.fromDate;
      tillDate = filters.tillDate;
      if (!fromDate || !tillDate) throw new InvalidInputError('fromDate and tillDate are required.');
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new DebtorService().getFineReport(fromDate, tillDate);
      res.json(DebtorService.asFineReportPreviewResponse(report));
    } catch (error) {
      if (error instanceof HighVatGroupNotConfiguredError) {
        sendError<DebtorErrorResponse>(res, 409, 'VAT_GROUP_NOT_CONFIGURED', 'The high VAT group is not set in the server settings, or it is deleted.');
        return;
      }
      this.logger.error('fine.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/reports
   * @summary Get all stored fine reports, newest first
   * @tags debtors - Operations of the debtor controller
   * @operationId listFineReports
   * @security JWT
   * @param {integer} take.query - How many fine reports the endpoint should return
   * @param {integer} skip.query - How many fine reports should be skipped (for pagination)
   * @return {PaginatedFineReportResponse} 200 - Stored fine reports
   * @return {DebtorErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async listFineReports(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('fine.list_reports');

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
      const [reports, count] = await new DebtorService().getFineReports({ take, skip });
      const records = reports.map((r) => DebtorService.asFineReportResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('fine.list_reports.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /fines/reports
   * @summary Store a report of all fines for a period
   * @tags debtors - Operations of the debtor controller
   * @operationId createFineReport
   * @security JWT
   * @param {CreateFineReportRequest} request.body.required - The period and reference of the report
   * @return {FineReportResponse} 201 - The stored report
   * @return {ValidationResponse|DebtorErrorResponse} 400 - Validation error, invalid date range (`INVALID_DATE_RANGE`) or invalid date filter (`INVALID_FILTER`)
   * @return {DebtorErrorResponse} 409 - The period overlaps a stored report (`OVERLAPPING_REPORT`) or the high VAT group is not set in the server settings, or it is deleted (`VAT_GROUP_NOT_CONFIGURED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createFineReport(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateFineReportRequest;
    this.logger.trace('fine.create_report', { request: body });

    let fromDate: Date | undefined;
    let toDate: Date | undefined;
    try {
      fromDate = asDate(body.fromDate);
      toDate = asDate(body.toDate);
      if (!fromDate || !toDate) {
        throw new InvalidInputError('fromDate and toDate must be valid dates.');
      }
    } catch (e) {
      sendError<DebtorErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const report = await new DebtorService().createFineReport(
        { fromDate, toDate, reference: body.reference.trim() },
        req.token.user,
      );
      await new FineReportPdfService().storeIssued(report);
      res.status(201).json(DebtorService.asFineReportResponse(report));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendError<DebtorErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'The report period is invalid or in the future.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'OVERLAPPING_REPORT', 'The report period overlaps an existing fine report.');
        return;
      }
      if (error instanceof HighVatGroupNotConfiguredError) {
        sendError<DebtorErrorResponse>(res, 409, 'VAT_GROUP_NOT_CONFIGURED', 'The high VAT group is not set in the server settings, or it is deleted.');
        return;
      }
      this.logger.error('fine.create_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/reports/{id}
   * @summary Get a stored fine report
   * @tags debtors - Operations of the debtor controller
   * @operationId getStoredFineReport
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @return {FineReportResponse} 200 - The stored report
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getStoredFineReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.get_stored_report', { id });

    try {
      const report = await new DebtorService().getFineReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }
      res.json(DebtorService.asFineReportResponse(report));
    } catch (error) {
      this.logger.error('fine.get_stored_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /fines/reports/{id}
   * @summary Update the reference of a stored fine report
   * @tags debtors - Operations of the debtor controller
   * @operationId updateFineReport
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @param {UpdateFineReportRequest} request.body.required - The new reference
   * @return {FineReportResponse} 200 - The updated fine report
   * @return {ValidationResponse|DebtorErrorResponse} 400 - Validation error
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`)
   * @return {DebtorErrorResponse} 409 - Fine report is cancelled (`FINE_REPORT_CANCELLED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateFineReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const body = req.body as UpdateFineReportRequest;
    this.logger.trace('fine.update_report', { id, request: body });

    try {
      const report = await new DebtorService().updateFineReport(
        Number.parseInt(id, 10),
        { reference: body.reference.trim() },
        req.token.user,
      );
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }

      await new FineReportPdfService().storeIssued(report);
      res.json(DebtorService.asFineReportResponse(report));
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'FINE_REPORT_CANCELLED', 'Fine report is cancelled.');
        return;
      }
      this.logger.error('fine.update_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /fines/reports/{id}
   * @summary Cancel a stored fine report. The report and its pdfs are kept, a pdf version with a CANCELLED watermark is added, and the period is freed for a new report.
   * @tags debtors - Operations of the debtor controller
   * @operationId deleteFineReport
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @return 204 - Success
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`)
   * @return {DebtorErrorResponse} 409 - Fine report is cancelled (`FINE_REPORT_CANCELLED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteFineReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.delete_report', { id });

    try {
      const report = await new DebtorService().deleteFineReport(Number.parseInt(id, 10), req.token.user);
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }

      await new FineReportPdfService().storeIssued(report);
      res.status(204).send();
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<DebtorErrorResponse>(res, 409, 'FINE_REPORT_CANCELLED', 'Fine report is cancelled.');
        return;
      }
      this.logger.error('fine.delete_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/reports/{id}/pdf
   * @summary Download the pdf of a stored fine report
   * @tags debtors - Operations of the debtor controller
   * @operationId getStoredFineReportPdf
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @returns {string} 200 - The requested fine report PDF - application/pdf
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {DebtorErrorResponse} 502 - PDF Generator service failed (`PDF_SERVICE_FAILED`)
   */
  public async getStoredFineReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.get_stored_report_pdf', { id });

    try {
      const report = await new DebtorService().getFineReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }

      const data = await new FineReportPdfService().download(report);
      sendPdfOrHtml(res, data, `fine-report-${report.id}`, ReturnFileType.PDF);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }
      this.logger.error('fine.get_stored_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<DebtorErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/reports/{id}/pdfs
   * @summary List the stored pdf versions of a fine report, newest first
   * @tags debtors - Operations of the debtor controller
   * @operationId getStoredFineReportPdfs
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @return {Array<PdfVersionResponse>} 200 - The stored pdf versions
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getStoredFineReportPdfs(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('fine.get_stored_report_pdfs', { id });

    try {
      const report = await new DebtorService().getFineReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }

      const versions = await new FineReportPdfService().getVersions(report.id);
      res.status(200).json(versions.map(FineReportPdfService.asPdfVersionResponse) as PdfVersionResponse[]);
    } catch (error) {
      this.logger.error('fine.get_stored_report_pdfs.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /fines/reports/{id}/pdfs/{pdfId}/download
   * @summary Download a stored pdf version of a fine report
   * @tags debtors - Operations of the debtor controller
   * @operationId downloadStoredFineReportPdfVersion
   * @security JWT
   * @param {integer} id.path.required - The id of the stored fine report
   * @param {integer} pdfId.path.required - The id of the stored pdf version
   * @returns {string} 200 - The requested fine report PDF - application/pdf
   * @return {DebtorErrorResponse} 404 - Fine report not found (`FINE_REPORT_NOT_FOUND`) or pdf not found (`PDF_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async downloadStoredFineReportPdfVersion(req: RequestWithToken, res: Response): Promise<void> {
    const { id, pdfId } = req.params;
    this.logger.trace('fine.download_stored_report_pdf_version', { id, pdfId });

    try {
      const report = await new DebtorService().getFineReportById(Number.parseInt(id, 10));
      if (!report) {
        sendError<DebtorErrorResponse>(res, 404, 'FINE_REPORT_NOT_FOUND', 'Fine report not found.');
        return;
      }

      const pdfService = new FineReportPdfService();
      const pdf = await pdfService.getVersion(report.id, Number.parseInt(pdfId, 10));
      if (!pdf) {
        sendError<DebtorErrorResponse>(res, 404, 'PDF_NOT_FOUND', 'Fine report PDF not found.');
        return;
      }

      const data = await pdfService.readVersion(pdf);
      sendPdfOrHtml(res, data, `fine-report-${report.id}-${pdf.id}`, ReturnFileType.PDF);
    } catch (error) {
      this.logger.error('fine.download_stored_report_pdf_version.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

}
