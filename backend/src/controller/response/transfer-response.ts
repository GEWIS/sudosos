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
 * This is the module page of the transfer-response.
 *
 * @module transfers
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { DineroObject } from './dinero-object';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';
import { BaseInvoiceResponse } from './invoice-response';
import { StripeDepositResponse } from './stripe-response';
import { BasePayoutRequestResponse } from './payout-request-response';
import { FineResponse, UserFineGroupResponse } from './debtor-response';
import { BaseVatGroupResponse } from './vat-group-response';
import { BaseWriteOffResponse } from './write-off-response';
import { BaseInactiveAdministrativeCostResponse } from './inactive-administrative-cost-response';
import { SellerPayoutResponse } from './seller-payout-response';
import { BasePaymentRequestResponse } from './payment-request-response';
import { nullable } from '../../openapi/nullable';

export const TransferTerminalPaymentResponse = z.object({
  id: z.int().meta({ description: 'ID of the terminal payment' }),
  transactionId: nullable(z.int()).meta({ description: 'ID of the transaction that was paid, if any' }),
}).meta({ id: 'TransferTerminalPaymentResponse' });
export type TransferTerminalPaymentResponse = z.infer<typeof TransferTerminalPaymentResponse>;

export const TransferResponse = BaseResponse.extend({
  description: z.string().meta({ description: 'Description of the transfer' }),
  amountInclVat: DineroObject.meta({ description: 'Amount of money being transferred' }),
  from: BaseUserResponse.optional().meta({ description: 'from which user the money is being transferred' }),
  to: BaseUserResponse.optional().meta({ description: 'to which user the money is being transferred.' }),
  invoice: z.lazy((): z.ZodType<BaseInvoiceResponse> => BaseInvoiceResponse).nullable().optional().meta({ description: 'invoice belonging to this transfer' }),
  deposit: StripeDepositResponse.nullable().optional().meta({ description: 'deposit belonging to this transfer' }),
  payoutRequest: BasePayoutRequestResponse.nullable().optional().meta({ description: 'payout request belonging to this transfer' }),
  fine: FineResponse.nullable().optional().meta({ description: 'fine belonging to this transfer' }),
  vat: BaseVatGroupResponse.nullable().optional().meta({ description: 'vat group belonging to this transfer' }),
  writeOff: z.lazy((): z.ZodType<BaseWriteOffResponse> => BaseWriteOffResponse).nullable().optional().meta({ description: 'write-off belonging to this transfer' }),
  waivedFines: UserFineGroupResponse.nullable().optional().meta({ description: 'fines that have been waived by this transfer' }),
  inactiveAdministrativeCost: z.lazy((): z.ZodType<BaseInactiveAdministrativeCostResponse> => BaseInactiveAdministrativeCostResponse).nullable().optional().meta({ description: 'inactive administrative cost that belongs to this transfer' }),
  sellerPayout: SellerPayoutResponse.nullable().optional().meta({ description: 'seller payout belonging to this transfer' }),
  creditInvoice: z.lazy((): z.ZodType<BaseInvoiceResponse> => BaseInvoiceResponse).nullable().optional().meta({ description: 'invoice that this transfer reverses (credit note or deletion)' }),
  terminalPayment: TransferTerminalPaymentResponse.nullable().optional().meta({ description: 'card terminal payment that this transfer credits' }),
  paymentRequest: BasePaymentRequestResponse.nullable().optional().meta({ description: 'payment request that this transfer settles' }),
}).meta({ id: 'TransferResponse' });
// An interface, because a type alias cannot refer to itself through the schema.
export interface TransferResponse extends z.infer<typeof TransferResponse> {}

export const PaginatedTransferResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(TransferResponse).meta({ description: 'Returned transfers' }),
}).meta({ id: 'PaginatedTransferResponse' });
export type PaginatedTransferResponse = z.infer<typeof PaginatedTransferResponse>;

export const TransferAggregateResponse = z.object({
  total: DineroObject.meta({ description: 'The sum of the amountInclVat of all matching transfers' }),
  count: z.int().meta({ description: 'The number of matching transfers' }),
}).meta({ id: 'TransferAggregateResponse' });
export type TransferAggregateResponse = z.infer<typeof TransferAggregateResponse>;

export const TransferSummaryResponse = z.object({
  total: TransferAggregateResponse.meta({ description: 'Aggregate over all transfers' }),
  deposits: TransferAggregateResponse.meta({ description: 'Aggregate over deposit transfers' }),
  payoutRequests: TransferAggregateResponse.meta({ description: 'Aggregate over payout-request transfers' }),
  sellerPayouts: TransferAggregateResponse.meta({ description: 'Aggregate over seller-payout transfers' }),
  invoices: TransferAggregateResponse.meta({ description: 'Aggregate over invoice transfers (excluding credited/deleted invoices)' }),
  creditInvoices: TransferAggregateResponse.meta({ description: 'Aggregate over credit-invoice (reversal) transfers' }),
  fines: TransferAggregateResponse.meta({ description: 'Aggregate over fine transfers' }),
  waivedFines: TransferAggregateResponse.meta({ description: 'Aggregate over waived-fines transfers' }),
  writeOffs: TransferAggregateResponse.meta({ description: 'Aggregate over write-off transfers' }),
  inactiveAdministrativeCosts: TransferAggregateResponse.meta({ description: 'Aggregate over inactive-administrative-cost transfers' }),
  terminalPayments: TransferAggregateResponse.meta({ description: 'Aggregate over card-terminal credits' }),
  paymentRequests: TransferAggregateResponse.meta({ description: 'Aggregate over credits for payment requests' }),
  manualCreations: TransferAggregateResponse.meta({ description: 'Aggregate over orphaned transfers where fromId is null (money entering the system without a linked entity)' }),
  manualDeletions: TransferAggregateResponse.meta({ description: 'Aggregate over orphaned transfers where toId is null (money leaving the system without a linked entity)' }),
}).meta({ id: 'TransferSummaryResponse' });
export type TransferSummaryResponse = z.infer<typeof TransferSummaryResponse>;
