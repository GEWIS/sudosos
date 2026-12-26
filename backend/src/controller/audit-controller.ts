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
 * @module audit-logs
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import AuditService from '../service/audit-service';
import { parseAuditLogFilterParameters } from './request/filters/audit-filters';
import { AuditErrorResponse, InternalServerErrorResponse, sendError } from './response/error-response';
import { parseRequestPagination, toResponse } from '../helpers/pagination';

export default class AuditController extends BaseController {
  private logger: Logger = log4js.getLogger('AuditController');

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
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'AuditLog', ['*']),
          handler: this.returnAllAuditLogEntries.bind(this),
        },
      },
    };
  }

  /**
   * GET /audit-logs
   * @summary Returns the recorded mutations, newest first.
   * @operationId getAllAuditLogEntries
   * @tags auditLogs - Operations of the audit log controller
   * @security JWT
   * @param {integer} actorId.query - Filter on the user that performed the mutation
   * @param {Array<string>} action.query - enum:task.expire,task.enqueue,task.claim,task.renew,task.complete,task.fail,task.retry,invoice.create,invoice.update,invoice.delete,invoice_user.update,invoice_user.delete,seller_payout.create,seller_payout.update,seller_payout.delete,payout_request.create,payout_request.update_status,write_off.create,transaction.update,transaction.delete,transfer.create,transfer.delete,product.create,product.update,product.delete,product_category.create,product_category.update,product_category.delete,container.create,container.update,container.delete,vat_group.create,vat_group.update,point_of_sale.create,point_of_sale.update,point_of_sale.unpair,point_of_sale.delete,point_of_sale.pair,fine.handout,fine.delete,fine.delete_handout,fine.waive,fine_report.create,fine_report.update,fine_report.delete,inactive_administrative_cost_report.create,inactive_administrative_cost_report.update,inactive_administrative_cost_report.delete,payment_request.create,payment_request.cancel,payment_request.mark_fulfilled,inactive_administrative_cost.create,inactive_administrative_cost.delete,role.create,role.update,role.delete,role.add_permissions,role.delete_permission,role.assign,role.unassign,user.create,user.update,user.update_type,user.delete,user.reopen,user.set_authenticator,user.delete_authenticator,user.request_password_reset,user.reset_password,user.accept_tos,user.update_settings,user.update_notification_preference,user.compute_wrapped,organ.update_settings,organ.update_members,server_setting.update,banner.create,banner.update,banner.delete,terminal_payment.create,terminal_payment.start,terminal_payment.decline,terminal_payment.cancel,terminal_payment.settle,stripe_deposit.create,stripe_deposit.cancel,stripe_deposit.settle,payment_request.start,payment_request.settle,payment_request.settle_refused,stripe_deposit.settle_failed,terminal_payment.settle_failed,payment_request.settle_failed,service_message.create,service_message.update,service_message.delete - Filter on the recorded mutation (OR relation; repeat the parameter for several)
   * @param {Array<string>} entityType.query - enum:Task,Invoice,InvoiceUser,SellerPayout,PayoutRequest,WriteOff,Transaction,Transfer,Product,ProductCategory,Container,VatGroup,PointOfSale,Fine,FineReport,FineHandoutEvent,UserFineGroup,PaymentRequest,InactiveAdministrativeCost,InactiveAdministrativeCostReport,Role,User,ServerSetting,Banner,TerminalPayment,StripeDeposit,ServiceMessage - Filter on the kind of object that was mutated (OR relation; repeat the parameter for several)
   * @param {string} entityId.query - Filter on the id of the object that was mutated. Needs exactly one entityType
   * @param {string} systemActor.query - enum:TASK_QUEUE,LDAP_SYNC,GEWISDB_SYNC,USER_EXPIRY,STRIPE,PAYMENT_LINK,PASSWORD_RESET_REQUEST - Filter on the part of the system that performed the mutation
   * @param {boolean} automated.query - Only mutations by the system (true), or leave them out (false)
   * @param {string} fromDate.query - Filter on mutations recorded on or after this ISO date (inclusive)
   * @param {string} tillDate.query - Filter on mutations recorded strictly before this ISO date (exclusive)
   * @param {integer} take.query - Number of entries to return
   * @param {integer} skip.query - Number of entries to skip
   * @return {PaginatedAuditLogEntryResponse} 200 - The recorded mutations
   * @return {AuditErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllAuditLogEntries(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('audit_log.list', { query: req.query });

    let take;
    let skip;
    let filters;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
      filters = parseAuditLogFilterParameters(req);
    } catch (e) {
      sendError<AuditErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const service = new AuditService();
      const [entries, count] = await service.getAuditLogEntries(filters, { take, skip });
      const pointsOfSale = await service.getActorPointsOfSale(entries);
      res.json(toResponse(
        entries.map((e) => AuditService.asAuditLogEntryResponse(e, pointsOfSale.get(e.actor?.id))), count, { take, skip },
      ));
    } catch (error) {
      this.logger.error('audit_log.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
