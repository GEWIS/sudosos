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
 * This is the module page of the invoice-response.
 *
 * @module invoicing
 */

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { TransferResponse } from './transfer-response';
import { PaginationResult } from '../../helpers/pagination';
import { nullable } from '../../openapi/nullable';

export const InvoiceStatusResponse = z.object({
  createdAt: z.string().meta({ description: 'When the invoice entered this state (ISO 8601).' }),
  changedBy: BaseUserResponse.meta({ description: 'The user that changed the invoice status.' }),
  state: z.enum(['CREATED', 'SENT', 'PAID', 'DELETED']).meta({ description: 'The state of the invoice' }),
}).meta({ id: 'InvoiceStatusResponse' });
export type InvoiceStatusResponse = z.infer<typeof InvoiceStatusResponse>;

export const InvoiceEntryResponse = z.object({
  description: z.string().meta({ description: 'The description of the entry' }),
  amount: z.int().meta({ description: 'Amount of products sold.' }),
  priceInclVat: DineroObject.meta({ description: 'The price per product.' }),
  vatPercentage: z.number().meta({ description: 'The percentage of VAT applied to this entry' }),
  custom: z.boolean().meta({ description: 'If the entry is a custom entry or not.' }),
  transactionId: nullable(z.int()).meta({ description: 'The transaction this entry was invoiced from, or null for an older deleted entry whose row is gone' }),
}).meta({ id: 'InvoiceEntryResponse' });
export type InvoiceEntryResponse = z.infer<typeof InvoiceEntryResponse>;

export const BaseInvoiceResponse = BaseResponse.extend({
  to: BaseUserResponse.meta({ description: 'The person who was invoiced.' }),
  addressee: z.string().meta({ description: 'Name of the addressed.' }),
  reference: z.string().meta({ description: 'Reference of the invoice.' }),
  attention: z.string().meta({ description: 'Special attention to the addressee' }),
  description: z.string().meta({ description: 'Description of the invoice.' }),
  currentState: InvoiceStatusResponse.meta({ description: 'The current state of the invoice.' }),
  history: z.array(InvoiceStatusResponse).meta({ description: 'All states of the invoice in chronological order.' }),
  street: z.string().meta({ description: 'Street of the invoice.' }),
  postalCode: z.string().meta({ description: 'Postal code of the invoice.' }),
  city: z.string().meta({ description: 'City of the invoice.' }),
  country: z.string().meta({ description: 'Country of the invoice.' }),
  date: z.string().meta({ description: 'Date of the invoice' }),
  transfer: z.lazy((): z.ZodType<TransferResponse> => TransferResponse).optional().meta({ description: 'Transfer linked to the invoice.' }),
  creditTransfer: z.lazy((): z.ZodType<TransferResponse> => TransferResponse).optional().meta({ description: 'Credit transfer created when the invoice was deleted.' }),
  pdf: z.string().optional().meta({ description: 'Pdf url path linked to the invoice' }),
  totalInclVat: DineroObject.meta({ description: 'Total amount of the invoice, including custom entries.' }),
}).meta({ id: 'BaseInvoiceResponse' });
// An interface, because a type alias cannot refer to itself through the schema.
export interface BaseInvoiceResponse extends z.infer<typeof BaseInvoiceResponse> {}

export const InvoiceResponse = BaseInvoiceResponse.extend({
  invoiceEntries: z.array(InvoiceEntryResponse).meta({ description: 'The entries of the invoice' }),
}).meta({ id: 'InvoiceResponse' });
export type InvoiceResponse = z.infer<typeof InvoiceResponse>;

export const InvoiceResponseTypes = BaseInvoiceResponse.extend({
  invoiceEntries: z.array(InvoiceEntryResponse).optional().meta({ description: 'The entries of the invoice' }),
}).meta({ id: 'InvoiceResponseTypes' });
export type InvoiceResponseTypes = z.infer<typeof InvoiceResponseTypes>;

export const PaginatedInvoiceResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(InvoiceResponseTypes).meta({ description: 'Returned Invoices' }),
}).meta({ id: 'PaginatedInvoiceResponse' });
export type PaginatedInvoiceResponse = z.infer<typeof PaginatedInvoiceResponse>;

export const InvoiceDriftResponse = z.object({
  invoice: BaseInvoiceResponse.meta({ description: 'The invoice whose transfer amount has drifted.' }),
  actualAmount: DineroObject.meta({ description: 'The transfer amount currently recorded.' }),
  expectedAmount: DineroObject.meta({ description: 'For non-deleted invoices: sum of sub-transaction row totals. For deleted invoices: the credit transfer amount, or 0 when no credit transfer exists.' }),
  deltaAmount: DineroObject.meta({ description: 'The difference between actual and expected (actual − expected).' }),
}).meta({ id: 'InvoiceDriftResponse' });
export type InvoiceDriftResponse = z.infer<typeof InvoiceDriftResponse>;

export const PaginatedInvoiceDriftResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(InvoiceDriftResponse).meta({ description: 'Returned invoices with drift' }),
}).meta({ id: 'PaginatedInvoiceDriftResponse' });
export type PaginatedInvoiceDriftResponse = z.infer<typeof PaginatedInvoiceDriftResponse>;
