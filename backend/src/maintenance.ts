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
 * This is the maintenance script for development setup.
 * It performs maintenance tasks that are normally handled by cron jobs.
 *
 * @module internal/maintenance
 */

import 'reflect-metadata';
import log4js, { Logger } from 'log4js';
import Database from './database/database';
import dinero, { Currency } from 'dinero.js';
import { DataSource } from 'typeorm';
import BalanceService from './service/balance-service';
import RoleManager from './rbac/role-manager';
import DefaultRoles from './rbac/default-roles';
import UserSyncServiceFactory from './service/sync/user/user-sync-service-factory';
import UserSyncManager from './service/sync/user/user-sync-manager';
import ServerSettingsStore from './server-settings/server-settings-store';
import UserNotificationPreferenceService from './service/user-notification-preference-service';
import WrappedService from './service/wrapped-service';
import Config from './config';
import getAppLogger from './helpers/logging';

class MaintenanceApplication {
  logger: Logger;

  connection: DataSource;

  roleManager: RoleManager;

  public async stop(): Promise<void> {
    await this.connection.destroy();
    this.logger.info('maintenance.stopped');
  }
}

function validateDevelopmentEnvironment(logger: Logger): void {
  const config = Config.get();
  if (!config.app.isDevelopment) {
    logger.error('maintenance.environment_invalid');
    logger.error('maintenance.environment_invalid.current', { nodeEnv: config.app.nodeEnv || 'undefined' });
    logger.error('maintenance.environment_invalid.expected', { nodeEnv: 'development' });
    process.exit(1);
  }
  logger.info('maintenance.environment_validated');
}

/**
 * Runs one maintenance task and logs when it starts and finishes.
 * @param logger - The logger of the maintenance script.
 * @param event - The start of the log messages of the task, like `maintenance.update_balances`.
 * @param run - The work to do.
 */
async function runTask(logger: Logger, event: string, run: () => Promise<unknown>): Promise<void> {
  logger.info(`${event}.started`);
  await run();
  logger.info(`${event}.finished`);
}

/**
 * Performs all maintenance tasks that are normally handled by cron jobs
 */
async function performMaintenanceTasks(application: MaintenanceApplication): Promise<void> {
  const { logger } = application;
  const { currency } = Config.get();
  dinero.defaultCurrency = currency.code as Currency;
  dinero.defaultPrecision = currency.precision;
  logger.info('maintenance.monetary_configured');

  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) {
    await store.initialize();
    logger.info('maintenance.server_settings_initialized');
  }

  application.roleManager = await new RoleManager().initialize();
  logger.info('maintenance.role_manager_initialized');

  await runTask(logger, 'maintenance.sync_default_roles', () => DefaultRoles.synchronize());
  await runTask(logger, 'maintenance.update_balances', () => new BalanceService().updateBalances({}));
  await runTask(logger, 'maintenance.sync_notification_preferences', () => new UserNotificationPreferenceService().syncAllUserNotificationPreferences());
  await runTask(logger, 'maintenance.update_wrapped', () => new WrappedService().updateWrapped());

  const syncServices = new UserSyncServiceFactory().createSyncServices({ roleManager: application.roleManager });
  if (syncServices.length > 0) {
    logger.info('maintenance.user_sync.registering', { services: syncServices.map((s) => s.constructor.name) });
    const syncManager = new UserSyncManager(syncServices);
    await runTask(logger, 'maintenance.user_fetch', () => syncManager.fetch());
    await runTask(logger, 'maintenance.user_sync', () => syncManager.run());
  } else {
    logger.info('maintenance.user_sync.skipped');
  }

  logger.info('maintenance.tasks_finished');
}

async function runMaintenance(): Promise<void> {
  try {
    const application = new MaintenanceApplication();
    application.logger = getAppLogger('Maintenance');
    // Before connecting, so the script never touches the database of another environment.
    validateDevelopmentEnvironment(application.logger);
    application.connection = await Database.initialize();
    application.logger.info('maintenance.started');

    console.log = (message: any, ...additional: any[]) => application.logger.debug(message, ...additional);

    await performMaintenanceTasks(application);
    application.logger.info('maintenance.finished');
    await application.stop();
  } catch (error) {
    const logger = log4js.getLogger('Maintenance');
    logger.level = process.env.LOG_LEVEL ?? 'info';
    logger.fatal('maintenance.failed', error);
    process.exit(1);
  }
}

if (require.main === module) {
  void runMaintenance();
}
