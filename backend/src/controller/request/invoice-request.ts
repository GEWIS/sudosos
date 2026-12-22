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
 * This is the module page of the invoice-request.
 *
 * @module invoicing
 */

import { z } from 'zod';
import { InvoiceState } from '../../entity/invoices/invoice-status';
import { DineroObject } from '../response/dinero-object';

export interface BaseUpdateInvoice {
  addressee?: string,
  description?: string,
  street?: string;
  postalCode?:string;
  city?: string;
  country?: string;
  reference?: string;
  attention?: string,
  date?: string,
}

export interface UpdateInvoiceParams extends BaseUpdateInvoice {
  byId: number,
  invoiceId: number,
  state?: InvoiceState,
}

export const UpdateInvoiceRequest = z.object({
  byId: z.int().optional().meta({ description: 'The user who updates the Invoice, defaults to the ID of the requester.' }),
  addressee: z.string().optional().meta({ description: 'Name of the addressed.' }),
  description: z.string().optional().meta({ description: 'The description of the invoice.' }),
  state: z.enum(['CREATED', 'SENT', 'PAID']).optional().meta({ description: 'The state to set of the invoice.' }),
  street: z.string().optional().meta({ description: 'Street to use on the invoice.' }),
  postalCode: z.string().optional().meta({ description: 'Postal code to use on the invoice.' }),
  city: z.string().optional().meta({ description: 'City to use on the invoice.' }),
  country: z.string().optional().meta({ description: 'Country to use on the invoice.' }),
  reference: z.string().optional().meta({ description: 'Reference to use on the invoice.' }),
  attention: z.string().optional().meta({ description: 'Attention to use on the invoice.' }),
  date: z.string().optional().meta({ description: 'Date to use on the invoice.' }),
}).meta({ id: 'UpdateInvoiceRequest' });
export type UpdateInvoiceRequest = z.infer<typeof UpdateInvoiceRequest>;

export interface BaseInvoice {
  forId: number,
  transactionIDs: number[],
}

export interface CreateInvoiceParams extends BaseInvoice {
  byId: number,
  street: string;
  postalCode:string;
  reference: string,
  description: string,
  city: string;
  country: string;
  addressee: string,
  date?: string,
  amount: DineroObject,
  attention?: string,
}

export const CreateInvoiceRequest = z.object({
  forId: z.int().meta({ description: 'The recipient of the Invoice.' }),
  byId: z.int().optional().meta({ description: 'The creator of the Invoice, defaults to the ID of the requester.' }),
  addressee: z.string().optional().meta({ description: 'Name of the addressed, defaults to the fullname of the person being invoiced.' }),
  description: z.string().meta({ description: 'The description of the invoice.' }),
  reference: z.string().meta({ description: 'The reference of the invoice.' }),
  transactionIDs: z.array(z.int()).meta({ description: 'IDs of the transactions to add to the Invoice.' }),
  street: z.string().optional().meta({ description: 'Street to use on the invoice, overwrites the users default.' }),
  postalCode: z.string().optional().meta({ description: 'Postal code to use on the invoice, overwrites the users default.' }),
  city: z.string().optional().meta({ description: 'City to use on the invoice, overwrites the users default.' }),
  country: z.string().optional().meta({ description: 'Country to use on the invoice, overwrites the users default.' }),
  date: z.string().optional().meta({ description: 'Date to use on the invoice, overwrites the creation date.' }),
  attention: z.string().optional().meta({ description: 'Attention to use on the invoice.' }),
  amount: DineroObject.meta({ description: 'The amount to use on the invoice; must equal the sum of the selected transactions.' }),
}).meta({ id: 'CreateInvoiceRequest' });
export type CreateInvoiceRequest = z.infer<typeof CreateInvoiceRequest>;
