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
 * This is the module page the cron job service.
 *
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
    if (this.mailer) {
      await this.mailer.close();
    }
    if (this.redisConnection) {
      await this.redisConnection.quit();
    }
    await this.connection.destroy();
    this.logger.info('cron.stopped');
  }
}

async function createCronTasks(): Promise<CronApplication> {
  const config = Config.get();
  const application = new CronApplication();
  application.logger = getAppLogger('Application');
  application.logger.info('cron.starting');
  application.connection = await Database.initialize();

  const logger = getAppLogger('Console (cron)');
  console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

  // Set up monetary value configuration.
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;

  application.redisConnection = await initRedisConnection(logger);

  application.mailer = new Mailer(application.redisConnection);

  // Initialize database-stored settings
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();

  // Setup RBAC.
  application.roleManager = await new RoleManager().initialize();

  // Synchronize SudoSOS system roles
  await DefaultRoles.synchronize();

  await new BalanceService().updateBalances({});
  const syncBalances = cron.schedule('41 1 * * *', () => {
    logger.debug('cron.sync_balances.started');
    new BalanceService().updateBalances({}).then(() => {
      logger.debug('cron.sync_balances.finished');
    }).catch((error => {
      logger.error('cron.sync_balances.failed', error);
    }));
  }, SCHEDULE_OPTIONS);
  const updateWrapped = () => {
    logger.debug('cron.sync_wrapped.started');
    new WrappedService().updateWrapped().then(() => {
      logger.debug('cron.sync_wrapped.finished');
    }).catch((error => {
      logger.error('cron.sync_wrapped.failed', error);
    }));
  };
  const syncWrapped = cron.schedule('45 1 * 12 *', updateWrapped, SCHEDULE_OPTIONS);
  const closeWrapped = cron.schedule('15 6 1 1 *', updateWrapped, SCHEDULE_OPTIONS);
  const syncUserNotificationPreferences = cron.schedule('0 1 * * *', () => {
    logger.debug('cron.sync_notification_preferences.started');
    new UserNotificationPreferenceService().syncAllUserNotificationPreferences().then(() => {
      logger.debug('cron.sync_notification_preferences.finished');
    }).catch((error) => {
      logger.error('cron.sync_notification_preferences.failed', error);
    });
  }, SCHEDULE_OPTIONS);
  const deactivateExpiredUsers = cron.schedule('45 2 * * *', () => {
    logger.debug('cron.deactivate_expired_users.started');
    new UserExpiryService().deactivateExpiredUsers().then(() => {
      logger.debug('cron.deactivate_expired_users.finished');
    }).catch((error) => {
      logger.error('cron.deactivate_expired_users.failed', error);
    });
  }, SCHEDULE_OPTIONS);
  const notifyNearExpirationUsers = cron.schedule('45 3 * * *', () => {
    logger.debug('cron.notify_near_expiration_users.started');
    new UserExpiryService().notifyNearExpirationUsers().then(() => {
      logger.debug('cron.notify_near_expiration_users.finished');
    }).catch((error) => {
      logger.error('cron.notify_near_expiration_users.failed', error);
    });
  }, SCHEDULE_OPTIONS);

  application.tasks = [syncBalances, syncWrapped, closeWrapped, syncUserNotificationPreferences, deactivateExpiredUsers, notifyNearExpirationUsers];

  // Create sync services using the factory
  const syncServiceFactory = new UserSyncServiceFactory();
  const syncServices = syncServiceFactory.createSyncServices({
    roleManager: application.roleManager,
    manager: application.connection.manager,
  });

  if (syncServices.length !== 0) {
    application.logger.info('cron.user_sync.registering', { services: syncServices.map(s => s.constructor.name) });
    const syncManager = new UserSyncManager(syncServices);

    // Before `syncBalances`, so the two do not run at the same time.
    const userSyncer = cron.schedule('11 1 * * *', async () => {
      logger.debug('cron.user_sync.started');
      try {
        const results = await syncManager.run();
        logger.debug('cron.user_sync.finished', {
          passed: results.passed.length,
          failed: results.failed.length,
          skipped: results.skipped.length,
        });
      } catch (error) {
        logger.error('cron.user_sync.failed', error);
      }
    }, SCHEDULE_OPTIONS);
    application.tasks.push(userSyncer);

    const userFetcher = cron.schedule('*/15 * * * *', async () => {
      logger.debug('cron.user_fetch.started');
      try {
        await syncManager.fetch();
      } catch (error) {
        logger.error('cron.user_fetch.failed', error);
      }
    }, SCHEDULE_OPTIONS);
    application.tasks.push(userFetcher);
  } else {
    application.logger.warn('cron.user_sync.skipped');
  }

  application.logger.info('cron.tasks_registered');
  return application;
}

if (require.main === module) {
  // Only execute the application directly if this is the main execution file.
  createCronTasks().then((application) => {
    registerShutdownHandlers(() => application.stop(), application.logger);
  }).catch((e) => {
    const logger = log4js.getLogger('cron');
    logger.level = process.env.LOG_LEVEL ?? 'info';
    logger.fatal('cron.start_failed', e);
    process.exit(1);
  });
}
