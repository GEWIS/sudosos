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
 * @module internal/cron
 */

import log4js, { Logger } from 'log4js';
import Database from './database/database';
import dinero, { Currency } from 'dinero.js';
import { DataSource } from 'typeorm';
import cron, { ScheduledTask } from 'node-cron';
import BalanceService from './service/balance-service';
import RoleManager from './rbac/role-manager';
import DefaultRoles from './rbac/default-roles';
import UserSyncServiceFactory from './service/sync/user/user-sync-service-factory';
import UserSyncManager from './service/sync/user/user-sync-manager';
import getAppLogger from './helpers/logging';
import ServerSettingsStore from './server-settings/server-settings-store';
import UserNotificationPreferenceService from './service/user-notification-preference-service';
import WrappedService from './service/wrapped-service';
import UserExpiryService from './service/user-expiry-service';
import Config from './config';
import Redis from 'ioredis';
import Mailer from './mailer';
import { initRedisConnection } from './helpers/redis-connection';
import { registerShutdownHandlers } from './helpers/graceful-shutdown';

/** The jobs follow Dutch time, whatever time zone the container runs in. */
const SCHEDULE_OPTIONS = { timezone: 'Europe/Amsterdam' };

class CronApplication {
  logger: Logger;

  connection: DataSource;

  tasks: ScheduledTask[];

  roleManager: RoleManager;

  redisConnection: Redis | undefined;

  mailer: Mailer;

  public async stop(): Promise<void> {
    this.logger.info('cron.stopping');
    this.tasks.forEach((task) => task.stop());
    // The mail queue uses the shared Redis connection, so close it before quitting it.
    await this.mailer?.close();
    await this.redisConnection?.quit();
    await this.connection.destroy();
    this.logger.info('cron.stopped');
  }
}

/**
 * Schedules a job that logs when it starts, finishes and fails. A failed run does not stop
 * the later ones.
 * @param logger - The logger for the runs of the job.
 * @param event - The start of the log messages of the job, like `cron.sync_balances`.
 * @param expression - The cron expression for when to run the job.
 * @param run - The work to do.
 * @param summarize - Picks what to log about the result when the job finishes.
 */
function scheduleJob<T>(
  logger: Logger, event: string, expression: string, run: () => Promise<T>, summarize?: (result: T) => object,
): ScheduledTask {
  return cron.schedule(expression, async () => {
    logger.debug(`${event}.started`);
    try {
      const result = await run();
      logger.debug(`${event}.finished`, ...(summarize ? [summarize(result)] : []));
    } catch (error) {
      logger.error(`${event}.failed`, error);
    }
  }, SCHEDULE_OPTIONS);
}

async function createCronTasks(): Promise<CronApplication> {
  const config = Config.get();
  const application = new CronApplication();
  application.logger = getAppLogger('Application');
  application.logger.info('cron.starting');
  application.connection = await Database.initialize();

  const logger = getAppLogger('Console (cron)');
  console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;

  application.redisConnection = await initRedisConnection(logger);

  application.mailer = new Mailer(application.redisConnection);

  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();

  application.roleManager = await new RoleManager().initialize();

  await DefaultRoles.synchronize();

  await new BalanceService().updateBalances({});

  application.tasks = [
    scheduleJob(logger, 'cron.sync_balances', '41 1 * * *', () => new BalanceService().updateBalances({})),
    scheduleJob(logger, 'cron.sync_wrapped', '45 1 * 12 *', () => new WrappedService().updateWrapped()),
    // Once more after New Year, to close the past year.
    scheduleJob(logger, 'cron.sync_wrapped', '15 6 1 1 *', () => new WrappedService().updateWrapped()),
    scheduleJob(logger, 'cron.sync_notification_preferences', '0 1 * * *', () => new UserNotificationPreferenceService().syncAllUserNotificationPreferences()),
    scheduleJob(logger, 'cron.deactivate_expired_users', '45 2 * * *', () => new UserExpiryService().deactivateExpiredUsers()),
    scheduleJob(logger, 'cron.notify_near_expiration_users', '45 3 * * *', () => new UserExpiryService().notifyNearExpirationUsers()),
  ];

  const syncServiceFactory = new UserSyncServiceFactory();
  const syncServices = syncServiceFactory.createSyncServices({
    roleManager: application.roleManager,
    manager: application.connection.manager,
  });

  if (syncServices.length !== 0) {
    application.logger.info('cron.user_sync.registering', { services: syncServices.map(s => s.constructor.name) });
    const syncManager = new UserSyncManager(syncServices);

    application.tasks.push(
      // Before `cron.sync_balances`, so the two do not run at the same time.
      scheduleJob(logger, 'cron.user_sync', '11 1 * * *', () => syncManager.run(), (results) => ({
        passed: results.passed.length,
        failed: results.failed.length,
        skipped: results.skipped.length,
      })),
      scheduleJob(logger, 'cron.user_fetch', '*/15 * * * *', () => syncManager.fetch()),
    );
  } else {
    application.logger.warn('cron.user_sync.skipped');
  }

  application.logger.info('cron.tasks_registered');
  return application;
}

if (require.main === module) {
  createCronTasks().then((application) => {
    registerShutdownHandlers(() => application.stop(), application.logger);
  }).catch((e) => {
    const logger = log4js.getLogger('cron');
    logger.level = process.env.LOG_LEVEL ?? 'info';
    logger.fatal('cron.start_failed', e);
    process.exit(1);
  });
}
