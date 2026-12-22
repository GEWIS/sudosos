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

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import { BaseUserResponse } from './user-response';

export const WrappedTransactions = z.object({
  transactionCount: z.int().meta({ description: 'The total number of transaction in the past year' }),
  previousTransactionCount: z.int().meta({ description: 'The total number of transactions in the year before' }),
  transactionPercentile: z.number().meta({ description: 'The top percentile of the user based on the amount of transactions' }),
  transactionMaxDate: z.string().optional().meta({ description: 'The day on which the user made the most transactions, omitted without transactions' }),
  transactionMaxAmount: z.number().meta({ description: 'The highest amount of transactions made by the user on a single day' }),
  transactionHeatmap: z.array(z.int()).meta({ description: 'Heatmap data representing transaction activity over the year' }),
  hourHistogram: z.array(z.int()).meta({ description: 'The number of transactions per hour of the day, 24 entries' }),
  daytimeTransactionCount: z.int().meta({ description: 'The number of transactions between 06:00 and 16:30' }),
}).meta({ id: 'WrappedTransactions' });
export type WrappedTransactions = z.infer<typeof WrappedTransactions>;

export const WrappedProductResponse = z.object({
  id: z.int().meta({ description: 'The ID of the product' }),
  name: z.string().meta({ description: 'The current name of the product' }),
  image: z.string().optional().meta({ description: 'The download name of the image of the product' }),
  count: z.int().meta({ description: 'The number of times the user bought the product' }),
  totalInclVat: DineroObject.meta({ description: 'The amount of money the user spent on the product' }),
  rank: z.int().meta({ description: 'The 1-based rank of the user among the buyers of the product' }),
}).meta({ id: 'WrappedProductResponse' });
export type WrappedProductResponse = z.infer<typeof WrappedProductResponse>;

export const WrappedCategoryResponse = z.object({
  id: z.int().meta({ description: 'The ID of the product category' }),
  name: z.string().meta({ description: 'The name of the product category' }),
  totalInclVat: DineroObject.meta({ description: 'The amount of money the user spent in the category' }),
}).meta({ id: 'WrappedCategoryResponse' });
export type WrappedCategoryResponse = z.infer<typeof WrappedCategoryResponse>;

export const WrappedRoundResponse = z.object({
  items: z.int().meta({ description: 'The number of products in the transaction' }),
  totalInclVat: DineroObject.meta({ description: 'The price of the transaction' }),
  date: z.string().meta({ description: 'The moment of the transaction' }),
}).meta({ id: 'WrappedRoundResponse' });
export type WrappedRoundResponse = z.infer<typeof WrappedRoundResponse>;

export const WrappedCountAndTotalResponse = z.object({
  count: z.int().meta({ description: 'The number of occurrences' }),
  total: DineroObject.meta({ description: 'The sum of their amounts' }),
}).meta({ id: 'WrappedCountAndTotalResponse' });
export type WrappedCountAndTotalResponse = z.infer<typeof WrappedCountAndTotalResponse>;

export const WrappedOrganMemberResponse = z.object({
  organId: z.int().meta({ description: 'The ID of the organ' }),
  organ: BaseUserResponse.meta({ description: 'The organ' }),
  ordinalTransactionCreated: z.int().meta({ description: '0-based ranking for transaction count created' }),
  ordinalTurnoverCreated: z.int().meta({ description: '0-based ranking for turnover amount created' }),
  transactionsCreated: z.int().meta({ description: 'The number of transactions the user rang up for the organ' }),
  turnoverCreated: DineroObject.meta({ description: 'The turnover of those transactions' }),
  customersServed: z.int().meta({ description: 'The number of distinct buyers in those transactions' }),
  sellerCount: z.int().meta({ description: 'The number of sellers the user is ranked among' }),
}).meta({ id: 'WrappedOrganMemberResponse' });
export type WrappedOrganMemberResponse = z.infer<typeof WrappedOrganMemberResponse>;

const WrappedResponse = z.object({
  userId: z.int().meta({ description: 'The ID of the user' }),
  year: z.int().meta({ description: 'The year the statistics are about' }),
  transactions: WrappedTransactions.meta({ description: 'The wrapped transactions info of the user' }),
  totalSpent: DineroObject.meta({ description: 'The amount of money the user spent' }),
  previousTotalSpent: DineroObject.meta({ description: 'The amount of money the user spent in the year before' }),
  borrelSpent: DineroObject.meta({ description: 'The part of totalSpent spent at points of sale without authentication' }),
  spentPercentile: z.number().meta({ description: 'The top percentile of the user based on amount spent' }),
  itemCount: z.int().meta({ description: 'The number of products the user bought' }),
  alcoholicItemCount: z.int().meta({ description: 'The number of alcoholic products the user bought' }),
  distinctProducts: z.int().meta({ description: 'The number of different products the user bought' }),
  topProducts: z.array(WrappedProductResponse).meta({ description: 'The most bought products, most bought first' }),
  categories: z.array(WrappedCategoryResponse).meta({ description: 'The money spent per product category, highest first' }),
  biggestRound: WrappedRoundResponse.optional().meta({ description: 'The transaction with the most products, omitted without transactions' }),
  topUps: WrappedCountAndTotalResponse.meta({ description: 'The Stripe deposits of the user' }),
  fines: WrappedCountAndTotalResponse.meta({ description: 'The fines handed out to the user' }),
  syncedFrom: z.string().meta({ description: 'The starting date from which the data was considered' }),
  syncedTo: z.string().meta({ description: 'The last time the data was synced' }),
  organs: z.array(WrappedOrganMemberResponse).meta({ description: 'Organ member statistics for the user' }),
}).meta({ id: 'WrappedResponse' });
type WrappedResponse = z.infer<typeof WrappedResponse>;

export default WrappedResponse;
