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
 * Composable Scenario CLI for E2E and agent verification (Stop 8 / Stop 16).
 *
 * Creates and verifies backend states strictly through backend services
 * (UserService, AuthenticationService, TransferService, BalanceService,
 * PaymentRequestService) rather than raw ledger inserts so soft-delete,
 * revisions, RBAC, and cached balances stay consistent.
 *
 * All commands print a single JSON object to stdout for deterministic parsing.
 */

import 'reflect-metadata';
import '../src/database/database';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { program, type Command } from 'commander';

program
  .name('scenario')
  .description('Composable service-layer Scenario CLI for SudoSOS verification');

// Every module in cli/scenario/ except core.ts registers its own commands.
// A new slice adds cli/scenario/<app>-<slice>.ts and never edits this file.
const modulesDir = path.join(__dirname, 'scenario');
// Runs from source (ts-node) or from the compiled build that `pnpm verify` uses (node).
const isModule = (f: string) => /\.(ts|js)$/.test(f) && !f.endsWith('.d.ts') && !/^core\.(ts|js)$/.test(f);
for (const file of fs.readdirSync(modulesDir).filter(isModule).sort()) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require(path.join(modulesDir, file)) as { register(program: Command): void }).register(program);
}

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`scenario error: ${message}\n`);
  process.exit(1);
});
