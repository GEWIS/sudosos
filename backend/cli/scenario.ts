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
import { Command } from 'commander';
import {
  captureEmitJson,
  startPersistentBackend,
  startScenarioHttpServer,
  stopPersistentBackend,
} from './scenario/core';

interface ScenarioModule {
  register(program: Command): void;
}

// Every module in cli/scenario/ except core.ts registers its own commands.
// A new slice adds cli/scenario/<app>-<slice>.ts and never edits this file.
const modulesDir = path.join(__dirname, 'scenario');
// Runs from source (ts-node) or from the compiled build that `pnpm verify` uses (node).
const isModule = (f: string) => /\.(ts|js)$/.test(f) && !f.endsWith('.d.ts') && !/^core\.(ts|js)$/.test(f);
const modules: ScenarioModule[] = fs
  .readdirSync(modulesDir)
  .filter(isModule)
  .sort()
  .map((file) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(path.join(modulesDir, file)) as ScenarioModule;
  });

function buildProgram(): Command {
  const cmd = new Command()
    .name('scenario')
    .description('Composable service-layer Scenario CLI for SudoSOS verification');
  for (const mod of modules) {
    mod.register(cmd);
  }
  return cmd;
}

async function runServe(): Promise<void> {
  await startPersistentBackend();

  const server = await startScenarioHttpServer(async (args) => {
    let stderrBuf = '';
    const cmd = buildProgram();
    cmd.exitOverride();
    cmd.configureOutput({
      writeOut: () => {},
      writeErr: (chunk) => {
        stderrBuf += chunk;
      },
    });
    process.exitCode = 0;
    const { payloads } = await captureEmitJson(async () => {
      try {
        await cmd.parseAsync(['node', 'scenario', ...args]);
      } catch (err: unknown) {
        if (stderrBuf.trim().length > 0 && err instanceof Error) {
          throw new Error(`${err.message}: ${stderrBuf.trim()}`);
        }
        throw err;
      }
    });
    const exitCode = typeof process.exitCode === 'number' ? process.exitCode : 0;
    process.exitCode = 0;
    if (payloads.length === 0 && exitCode === 0) {
      throw new Error(`Scenario command produced no JSON output: ${args.join(' ')}`);
    }
    return { exitCode, payload: payloads.at(-1) };
  });

  const shutdown = async () => {
    await server.close();
    await stopPersistentBackend();
    process.exit(0);
  };
  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });

  process.stdout.write(`${JSON.stringify({ port: server.port })}\n`);
}

if (process.argv[2] === 'serve') {
  runServe().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`scenario serve error: ${message}\n`);
    process.exit(1);
  });
} else {
  const program = buildProgram();
  program.parseAsync(process.argv).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`scenario error: ${message}\n`);
    process.exit(1);
  });
}
