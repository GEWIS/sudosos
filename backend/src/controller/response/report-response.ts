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
 * This is the module page of the report-response.
 *
 * @module reports
 */

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import { VatGroupResponse } from './vat-group-response';
import { BaseProductResponse } from './product-response';
import { ProductCategoryResponse } from './product-category-response';
import { BasePointOfSaleResponse } from './point-of-sale-response';
import { BaseContainerResponse } from './container-response';

export const ReportEntryResponse = z.object({
  totalExclVat: DineroObject.meta({ description: 'totalExclVat' }),
  totalInclVat: DineroObject.meta({ description: 'totalInclVat' }),
}).meta({ id: 'ReportEntryResponse' });
export type ReportEntryResponse = z.infer<typeof ReportEntryResponse>;

export const ReportProductEntryResponse = ReportEntryResponse.extend({
  count: z.int().meta({ description: 'count' }),
  product: BaseProductResponse.meta({ description: 'product' }),
  image: z.string().nullable().optional().meta({ description: 'image' }),
}).meta({ id: 'ReportProductEntryResponse' });
export type ReportProductEntryResponse = z.infer<typeof ReportProductEntryResponse>;

export const ReportVatEntryResponse = ReportEntryResponse.extend({
  vat: VatGroupResponse.meta({ description: 'vat' }),
}).meta({ id: 'ReportVatEntryResponse' });
export type ReportVatEntryResponse = z.infer<typeof ReportVatEntryResponse>;

export const ReportCategoryEntryResponse = ReportEntryResponse.extend({
  category: ProductCategoryResponse.meta({ description: 'category' }),
}).meta({ id: 'ReportCategoryEntryResponse' });
export type ReportCategoryEntryResponse = z.infer<typeof ReportCategoryEntryResponse>;

export const ReportPosEntryResponse = ReportEntryResponse.extend({
  pos: BasePointOfSaleResponse.meta({ description: 'pos' }),
}).meta({ id: 'ReportPosEntryResponse' });
export type ReportPosEntryResponse = z.infer<typeof ReportPosEntryResponse>;

export const ReportContainerEntryResponse = ReportEntryResponse.extend({
  container: BaseContainerResponse.meta({ description: 'container' }),
}).meta({ id: 'ReportContainerEntryResponse' });
export type ReportContainerEntryResponse = z.infer<typeof ReportContainerEntryResponse>;

export const ReportDataResponse = z.object({
  products: z.array(ReportProductEntryResponse).optional().meta({ description: 'products' }),
  categories: z.array(ReportCategoryEntryResponse).optional().meta({ description: 'categories' }),
  vat: z.array(ReportVatEntryResponse).optional().meta({ description: 'vat' }),
  pos: z.array(ReportPosEntryResponse).optional().meta({ description: 'pos' }),
  containers: z.array(ReportContainerEntryResponse).optional().meta({ description: 'containers' }),
}).meta({ id: 'ReportDataResponse' });
export type ReportDataResponse = z.infer<typeof ReportDataResponse>;

export const ReportResponse = z.object({
  forId: z.int().meta({ description: 'forId' }),
  fromDate: z.string().meta({ description: 'fromDate' }),
  tillDate: z.string().meta({ description: 'tillDate' }),
  data: ReportDataResponse.meta({ description: 'data' }),
  totalExclVat: DineroObject.meta({ description: 'totalExclVat' }),
  totalInclVat: DineroObject.meta({ description: 'totalInclVat' }),
  transactionCount: z.int().meta({ description: 'transactionCount' }),
}).meta({ id: 'ReportResponse' });
export type ReportResponse = z.infer<typeof ReportResponse>;
