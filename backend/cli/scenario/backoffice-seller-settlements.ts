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
import Config from '../../src/config';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import SellerPayoutPdf from '../../src/entity/file/seller-payout-pdf';
import SubTransaction from '../../src/entity/transactions/sub-transaction';
import User from '../../src/entity/user/user';
import BalanceService from '../../src/service/balance-service';
import SellerPayoutPdfService from '../../src/service/pdf/seller-payout-pdf-service';
import SellerPayoutService from '../../src/service/seller-payout-service';
import UserService from '../../src/service/user-service';
import {
  emitJson,
  findScenarioActor,
  getUserBalanceCents,
  parseIntOption,
  withBackend,
} from './core';

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice seller settlements fixtures require NODE_ENV=test');
  }
}

function parseIsoDate(raw: string, flag: string): Date {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid ${flag} "${raw}". Expected ISO-8601 date string.`);
  }
  return date;
}

/** Backoffice seller-settlements slice fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-seller-payout')
    .description('Create a SellerPayout through SellerPayoutService, store its PDF, and optionally reverse it')
    .requiredOption('--organ-id <userId>', 'Organ (seller) user ID')
    .option('--actor-user <userId>', 'Actor user ID (defaults to scenario admin)')
    .requiredOption('--start-date <iso>', 'Inclusive ISO start timestamp')
    .requiredOption('--end-date <iso>', 'Exclusive ISO end timestamp')
    .requiredOption('--reference <text>', 'Settlement reference label')
    .option('--reversed', 'Reverse the payout immediately via deleteSellerPayout')
    .option('--skip-pdf', 'Skip generating the initial disbursement PDF')
    .action(async (opts: {
      organId: string;
      actorUser?: string;
      startDate: string;
      endDate: string;
      reference: string;
      reversed?: boolean;
      skipPdf?: boolean;
    }) => {
      requireTest();
      const organId = parseIntOption(opts.organId, '--organ-id');
      const actorId = opts.actorUser ? parseIntOption(opts.actorUser, '--actor-user') : undefined;
      const startDate = parseIsoDate(opts.startDate, '--start-date');
      const endDate = parseIsoDate(opts.endDate, '--end-date');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const organ = await manager.findOne(User, UserService.getOptions({ id: organId }));
        if (!organ) throw new Error(`Organ user ${organId} not found.`);

        const actor = actorId !== undefined
          ? await manager.findOne(User, UserService.getOptions({ id: actorId }))
          : await findScenarioActor(manager);
        if (!actor) throw new Error(`Actor user ${actorId ?? 'default'} not found.`);

        const service = new SellerPayoutService(manager);
        let payout = await service.createSellerPayout(
          {
            requestedById: organId,
            reference: opts.reference,
            startDate,
            endDate,
          },
          actor,
        );

        let pdfId: number | null = null;
        if (!opts.skipPdf) {
          const pdfService = new SellerPayoutPdfService(manager);
          await pdfService.storeIssued(payout);
          const latestPdf = await manager.findOne(SellerPayoutPdf, {
            where: { sellerPayout: { id: payout.id } },
            order: { id: 'DESC' },
          });
          pdfId = latestPdf?.id ?? null;
        }

        if (opts.reversed) {
          await service.deleteSellerPayout(payout.id, actor);
          const [[reloaded]] = await service.getSellerPayouts({ sellerPayoutId: payout.id });
          if (reloaded) payout = reloaded;
        }

        await new BalanceService(manager).updateBalances({ ids: [organId] });
        const organBalanceCents = await getUserBalanceCents(manager, organId);

        return {
          ok: true,
          payout: SellerPayoutService.asSellerPayoutResponse(payout),
          pdfId,
          organBalanceCents,
        };
      });

      emitJson(result);
    });

  program
    .command('inspect-seller-payout')
    .description('Inspect a SellerPayout, its linked sales, stored PDFs, audit trail, and organ balance')
    .requiredOption('--id <payoutId>', 'SellerPayout ID')
    .action(async (opts: { id: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const service = new SellerPayoutService(manager);
        const [[payout]] = await service.getSellerPayouts({ sellerPayoutId: id });
        if (!payout) {
          return { ok: true, exists: false, id };
        }

        const linkedSubs = await manager.find(SubTransaction, {
          where: { sellerPayoutId: id },
          select: { id: true },
        });
        const pdfs = await manager.find(SellerPayoutPdf, {
          where: { sellerPayout: { id } },
          order: { id: 'DESC' },
        });
        const audits = await manager.find(AuditLogEntry, {
          where: { entityType: AuditEntityType.SELLER_PAYOUT, entityId: String(id) },
          order: { id: 'ASC' },
        });
        const organBalanceCents = await getUserBalanceCents(manager, payout.requestedBy.id);

        return {
          ok: true,
          exists: true,
          id,
          payout: SellerPayoutService.asSellerPayoutResponse(payout),
          linkedSubTransactionIds: linkedSubs.map((s) => s.id),
          pdfIds: pdfs.map((p) => p.id),
          auditActions: audits.map((a) => a.action),
          organBalanceCents,
        };
      });

      emitJson(result);
    });
}
