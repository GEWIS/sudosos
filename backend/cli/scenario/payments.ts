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

import type { Command } from 'commander';
import dinero from 'dinero.js';
import UserService from '../../src/service/user-service';
import PaymentRequestService from '../../src/service/payment-request-service';
import { emitJson, parseIntOption, withBackend } from './core';

/** Payment requests. */
export function register(program: Command): void {
  program
    .command('arrange-payment-request')
    .description('Create a PaymentRequest through PaymentRequestService')
    .requiredOption('--for-user <userId>', 'Beneficiary user ID')
    .option('--created-by <userId>', 'Creator user ID (defaults to beneficiary)')
    .requiredOption('--amount <cents>', 'Fixed amount in positive integer cents')
    .option('--expires-hours <hours>', 'Hours until expiry', '24')
    .option('--description <text>', 'Optional description', 'Scenario payment request')
    .action(async (opts: {
      forUser: string;
      createdBy?: string;
      amount: string;
      expiresHours: string;
      description: string;
    }) => {
      const forId = parseIntOption(opts.forUser, '--for-user');
      const createdById = opts.createdBy ? parseIntOption(opts.createdBy, '--created-by') : forId;
      const amountCents = parseIntOption(opts.amount, '--amount');
      const expiresHours = parseIntOption(opts.expiresHours, '--expires-hours');

      const result = await withBackend(async (connection) => {
        const beneficiary = await new UserService().getSingleUser(forId);
        const creator = await new UserService().getSingleUser(createdById);
        if (!beneficiary) throw new Error(`Beneficiary user ${forId} not found.`);
        if (!creator) throw new Error(`Creator user ${createdById} not found.`);

        const prService = new PaymentRequestService(connection.manager);
        const expiresAt = new Date(Date.now() + expiresHours * 3_600_000);
        const created = await prService.createPaymentRequest({
          for: beneficiary,
          createdBy: creator,
          amount: dinero({ amount: amountCents }),
          expiresAt,
          description: opts.description,
        });

        return {
          ok: true,
          paymentRequest: PaymentRequestService.asBasePaymentRequestResponse(created),
        };
      });
      emitJson(result);
    });
}
