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
 * Process signal and crash wiring shared by the API server and the cron process.
 *
 * @module internal/helpers
 */

import { Logger } from 'log4js';

export const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Subset of `process` used here, so the wiring can be unit tested.
 */
export type ShutdownProcess = Pick<NodeJS.Process, 'once' | 'on' | 'exit'>;

export function registerShutdownHandlers(
  stop: () => Promise<void>,
  logger: Logger,
  proc: ShutdownProcess = process,
): void {
  let stopping = false;

  const shutdown = async (exitCode: number) => {
    if (stopping) return;
    stopping = true;

    const timeout = setTimeout(() => {
      logger.fatal('shutdown.timeout', { timeoutMs: SHUTDOWN_TIMEOUT_MS });
      proc.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timeout.unref();

    try {
      await stop();
      proc.exit(exitCode);
    } catch (error) {
      logger.fatal('shutdown.failed', error);
      proc.exit(1);
    } finally {
      clearTimeout(timeout);
    }
  };

  proc.once('SIGTERM', () => {
    logger.info('shutdown.signal', { signal: 'SIGTERM' });
    void shutdown(0);
  });
  proc.once('SIGINT', () => {
    logger.info('shutdown.signal', { signal: 'SIGINT' });
    void shutdown(0);
  });
  proc.on('unhandledRejection', (reason) => {
    logger.fatal('process.unhandled_rejection', reason);
    void shutdown(1);
  });
  proc.on('uncaughtException', (error) => {
    logger.fatal('process.uncaught_exception', error);
    void shutdown(1);
  });
}
