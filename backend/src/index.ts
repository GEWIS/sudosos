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
 * This is the module page of the application.
 *
 * @module internal/application
 */

import helmet from 'helmet';
import 'reflect-metadata';
import * as http from 'http';
import * as util from 'util';
import * as crypto from 'crypto';
import { promises as fs } from 'fs';
import { json } from 'body-parser';
import { SwaggerSpecification } from 'swagger-model-validator';
import dinero, { Currency } from 'dinero.js';
import express from 'express';
import log4js, { Logger } from 'log4js';
import { DataSource } from 'typeorm';
import cron from 'node-cron';
import fileUpload from 'express-fileupload';
import Database from './database/database';
import Swagger from './start/swagger';
import TokenHandler from './authentication/token-handler';
import TokenMiddleware from './middleware/token-middleware';
import RequestContextMiddleware from './middleware/request-context-middleware';
import ErrorMiddleware from './middleware/error-middleware';
import AuthenticationController from './controller/authentication-controller';
import AuthenticationService from './service/authentication-service';
import UserService from './service/user-service';
import User, { UserType } from './entity/user/user';
import RoleManager from './rbac/role-manager';
import DefaultRoles from './rbac/default-roles';
import BannerController from './controller/banner-controller';
import { BaseControllerOptions } from './controller/base-controller';
import UserController from './controller/user-controller';
import ProductController from './controller/product-controller';
import ProductCategoryController from './controller/product-category-controller';
import TransactionController from './controller/transaction-controller';
import BalanceController from './controller/balance-controller';
import RbacController from './controller/rbac-controller';
import GewisAuthenticationController from './gewis/controller/gewis-authentication-controller';
import AuthenticationQRController from './controller/authentication-qr-controller';
import TransferController from './controller/transfer-controller';
import PointOfSaleController from './controller/point-of-sale-controller';
import ContainerController from './controller/container-controller';
import SimpleFileController from './controller/simple-file-controller';
import initializeDiskStorage from './files/initialize';
import { MAX_UPLOAD_FILE_SIZE } from './files/storage';
import StripeController from './controller/stripe-controller';
import StripeWebhookController from './controller/stripe-webhook-controller';
import PaymentRequestController from './controller/payment-request-controller';
import PaymentRequestPublicController from './controller/payment-request-public-controller';
import { extractRawBody } from './helpers/raw-body';
import InvoiceController from './controller/invoice-controller';
import PayoutRequestController from './controller/payout-request-controller';
import RootController from './controller/root-controller';
import VatGroupController from './controller/vat-group-controller';
import TestController from './controller/test-controller';
import AuthenticationSecureController from './controller/authentication-secure-controller';
import MemberAuthenticationSecureController from './controller/member-authentication-secure-controller';
import DebtorController from './controller/debtor-controller';
import WriteOffController from './controller/write-off-controller';
import ServerSettingsStore from './server-settings/server-settings-store';
import SellerPayoutController from './controller/seller-payout-controller';
import { ISettings } from './entity/server-setting';
import ServerSettingsController from './controller/server-settings-controller';
import TransactionSummaryController from './controller/transaction-summary-controller';
import SyncController from './controller/sync-controller';
import getAppLogger from './helpers/logging';
import WebSocketService from './service/websocket-service';
import InactiveAdministrativeCostController from './controller/inactive-administrative-cost-controller';
import './notifications';
import UserNotificationController from './controller/user-notification-preference-controller';
import { startMailWorker } from './workers/mail-worker';
import { Worker } from 'bullmq';
import Mailer from './mailer';
import Redis from 'ioredis';
import TermsOfServiceController from './controller/terms-of-service-controller';
import Config from './config';
import { applyConfiguredLogLevel } from './helpers/logging';
import { initRedisConnection } from './helpers/redis-connection';
import { registerShutdownHandlers } from './helpers/graceful-shutdown';
import TerminalPaymentController from './controller/terminal-payment-controller';
import AuditController from './controller/audit-controller';

export class Application {
  app: express.Express;

  specification: SwaggerSpecification;

  roleManager: RoleManager;

  server: http.Server;

  connection: DataSource;

  workers: Worker[];

  logger: Logger;

  tasks: cron.ScheduledTask[];

  webSocketService: WebSocketService;

  redisConnection: Redis | undefined;

  mailer: Mailer;

  public async stop(): Promise<void> {
    this.logger.info('application.stopping');
    await util.promisify(this.server.close).bind(this.server)();
    if (this.webSocketService) {
      await this.webSocketService.close();
    }
    this.tasks.forEach((task) => task.stop());
    // BullMQ handles use the shared Redis connection, so close them before quitting it.
    await Promise.all(this.workers.map((worker) => worker.close()));
    if (this.mailer) {
      await this.mailer.close();
    }
    if (this.redisConnection) {
      await this.redisConnection.quit();
    }
    await this.connection.destroy();
    this.logger.info('application.stopped');
  }
}

/**
 * Sets up the token handler to be used by the application.
 */
async function createTokenHandler(): Promise<TokenHandler> {
  const config = Config.get();
  // Import JWT key
  const jwtContent = await fs.readFile(config.auth.jwtKeyPath);
  const jwtPrivate = crypto.createPrivateKey(jwtContent);
  const jwtPublic = crypto.createPublicKey(jwtPrivate);

  // Define middleware
  return new TokenHandler({
    algorithm: 'RS512',
    publicKey: jwtPublic.export({ type: 'spki', format: 'pem' }),
    privateKey: jwtPrivate.export({ type: 'pkcs8', format: 'pem' }),
    expiry: ServerSettingsStore.getInstance().getSetting('jwtExpiryDefault') as ISettings['jwtExpiryDefault'],
  });
}

/**
 * Sets up the token handling middleware and initializes the authentication
 * controllers of the application.
 * @param tokenHandler - Reference to the token handler used by the application.
 * @param application - The application on which to bind the middleware
 *                      and controller.
 */
async function setupAuthentication(tokenHandler: TokenHandler, application: Application) {
  const config = Config.get();
  // Define authentication controller and bind before middleware.
  const controller = new AuthenticationController(
    {
      specification: application.specification,
      roleManager: application.roleManager,
    },
    tokenHandler,
  );
  application.app.use('/v1/authentication', controller.getRouter());

  // Define GEWIS authentication controller and bind before middleware.
  const gewisController = new GewisAuthenticationController(
    {
      specification: application.specification,
      roleManager: application.roleManager,
    },
    tokenHandler,
    config.gewis.gewiswebJwtSecret,
  );
  application.app.use('/v1/authentication', gewisController.getRouter());

  // Define middleware to be used by any other route.
  const tokenMiddleware = new TokenMiddleware({
    refreshFactor: 0.5,
    tokenHandler,
    resolveRefreshPayload: async (token) => {
      const user = await User.findOne(UserService.getOptions({ id: token.user.id, allowPos: true }));
      if (!user || (user.type === UserType.LOCAL_ADMIN && !user.active)) {
        return null;
      }
      const [froles, organs] = await Promise.all([
        application.roleManager.getRoles(user, true),
        application.roleManager.getUserOrgans(user),
      ]);
      const roles = froles.filter((role) => role);
      const roleNames = roles.map((r) => r.name);
      const overrideMaintenance = await application.roleManager.can(
        roleNames, 'override', 'all', 'Maintenance', ['*'],
      );
      return new AuthenticationService().makeJsonWebToken(
        user, roles, organs, overrideMaintenance, token.posId,
      );
    },
  });
  application.app.use(tokenMiddleware.getMiddleware());
  return controller;
}

export default async function createApp(): Promise<Application> {
  const config = Config.get();
  const application = new Application();
  application.logger = getAppLogger();
  application.logger.info('application.starting');

  // Create folders for disk storage
  initializeDiskStorage();

  application.connection = await Database.initialize();

  // Silent in-dependency logs unless really wanted by the environment.
  const logger = log4js.getLogger('Console');
  applyConfiguredLogLevel(logger);
  console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

  // Set up monetary value configuration.
  dinero.globalLocale = 'nl-NL';
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;

  // Initialize database-stored settings
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();

  // Create express application.
  application.app = express();
  // Registered first, so that requests rejected by later middleware are correlatable too.
  application.app.use(new RequestContextMiddleware().getMiddleware());
  application.app.use(helmet({
    // Product images and banners are loaded by the dashboard and POS from another origin.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    // A development server has no HTTPS, so upgraded requests for the Swagger UI would fail.
    contentSecurityPolicy: config.app.isDevelopment
      ? { directives: { upgradeInsecureRequests: null } }
      : undefined,
  }));
  application.specification = await Swagger.initialize(application.app);
  // Only Stripe needs the unparsed body, to verify the webhook signature. A body parsed
  // here is skipped by the general JSON parser below.
  application.app.use('/v1/stripe/webhook', json({ verify: extractRawBody }));
  application.app.use(json());
  application.app.use(fileUpload({
    limits: {
      fileSize: MAX_UPLOAD_FILE_SIZE,
    },
    // Without this, an oversized file is cut off at the limit and handled as if complete.
    abortOnLimit: true,
  }));

  application.app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  application.app.use('/v1', new RootController({
    specification: application.specification,
    roleManager: application.roleManager,
  }).getRouter());

  // Product images
  if (config.app.isDevelopment) {
    application.app.use('/static/products', express.static('data/products'));
    application.app.use('/static/banners', express.static('data/banners'));
    application.app.use('/static/invoices', express.static('data/invoices'));
    application.app.use('/static/payouts', express.static('data/payout_requests'));
    application.app.use('/static/sellerPayouts', express.static('data/seller_payouts'));
    application.app.use('/static/writeOffs', express.static('data/write_offs'));
  }

  // Production syncs the system roles from the cron process; a development server has no cron.
  if (config.app.isDevelopment) await DefaultRoles.synchronize();
  application.roleManager = await new RoleManager().initialize();

  const options: BaseControllerOptions = {
    specification: application.specification,
    roleManager: application.roleManager,
  };
  if (config.stripe.enabled) {
    application.app.use('/v1/stripe', new StripeWebhookController(options).getRouter());
    application.app.use('/v1/payment-requests-public', new PaymentRequestPublicController(options).getRouter());
  }

  const tokenHandler = await createTokenHandler();
  // Setup token handler and authentication controller.
  await setupAuthentication(tokenHandler, application);

  // Initialize WebSocket service
  // Close existing instance's server if it exists (e.g., in tests)
  try {
    const existingInstance = WebSocketService.getInstance();
    if (existingInstance.server.listening) {
      application.logger.info('application.websocket_server_closing');
      existingInstance.server.close(() => {
        application.logger.info('application.websocket_server_closed');
      });
    }
  } catch {
    // No existing instance, continue
  }

  const webSocketService = new WebSocketService({
    tokenHandler,
    roleManager: application.roleManager,
  });
  application.webSocketService = webSocketService;

  application.redisConnection = await initRedisConnection(logger);

  application.mailer = new Mailer(application.redisConnection);

  application.tasks = [];

  // REMOVE LATER
  application.app.use('/v1/rbac', new RbacController(options).getRouter());
  application.app.use('/v1/authentication', new AuthenticationSecureController(options, tokenHandler).getRouter());
  application.app.use('/v1/authentication/qr', new AuthenticationQRController(options, tokenHandler).getRouter());
  application.app.use('/v1/authentication', new MemberAuthenticationSecureController(options, tokenHandler).getRouter());
  application.app.use('/v1/balances', new BalanceController(options).getRouter());
  application.app.use('/v1/banners', new BannerController(options).getRouter());
  application.app.use('/v1/users', new UserController(options, tokenHandler).getRouter());
  application.app.use('/v1/vatgroups', new VatGroupController(options).getRouter());
  application.app.use('/v1/products', new ProductController(options).getRouter());
  application.app.use('/v1/productcategories', new ProductCategoryController(options).getRouter());
  application.app.use('/v1/pointsofsale', new PointOfSaleController(options).getRouter());
  // Controller with more specific endpoints should go before generic controllers, otherwise
  // the specific endpoints all return 405 (somehow).
  application.app.use('/v1/transactions/summary', new TransactionSummaryController(options).getRouter());
  application.app.use('/v1/transactions', new TransactionController(options).getRouter());
  application.app.use('/v1/transfers', new TransferController(options).getRouter());
  application.app.use('/v1/inactive-administrative-costs', new InactiveAdministrativeCostController(options).getRouter());
  application.app.use('/v1/fines', new DebtorController(options).getRouter());
  if (config.stripe.enabled) {
    application.app.use('/v1/stripe', new StripeController(options).getRouter());
    application.app.use('/v1/payment-requests', new PaymentRequestController(options).getRouter());
    application.app.use('/v1/terminal-payments', new TerminalPaymentController(options).getRouter());
  }
  application.app.use('/v1/payoutrequests', new PayoutRequestController(options).getRouter());
  application.app.use('/v1/invoices', new InvoiceController(options).getRouter());
  application.app.use('/v1/containers', new ContainerController(options).getRouter());
  application.app.use('/v1/writeoffs', new WriteOffController(options).getRouter());
  application.app.use('/v1/user-notification-preferences', new UserNotificationController(options).getRouter());
  application.app.use('/v1/seller-payouts', new SellerPayoutController(options).getRouter());
  application.app.use('/v1/audit-logs', new AuditController(options).getRouter());
  application.app.use('/v1/server-settings', new ServerSettingsController(options).getRouter());
  application.app.use('/v1/sync', new SyncController(options).getRouter());
  application.app.use('/v1/terms-of-service', new TermsOfServiceController(options).getRouter());
  if (config.app.isDevelopment) {
    application.app.use('/v1/files', new SimpleFileController(options).getRouter());
    application.app.use('/v1/test', new TestController(options).getRouter());
  }

  // Registered last, so that errors passed to next(err) by any router get a structured response.
  application.app.use(new ErrorMiddleware().getMiddleware());

  webSocketService.initiateWebSocket(application.redisConnection);

  application.workers = application.redisConnection
    ? [startMailWorker(application.redisConnection)]
    : [];

  // Start express application.
  logger.info('application.listening', { port: config.app.httpPort });
  application.server = application.app.listen(config.app.httpPort);
  application.logger.info('application.started');
  return application;
}

if (require.main === module) {
  // Only execute the application directly if this is the main execution file.
  createApp().then((application) => {
    registerShutdownHandlers(() => application.stop(), application.logger);
  }).catch((e) => {
    const logger = log4js.getLogger('index');
    logger.level = process.env.LOG_LEVEL ?? 'info';
    logger.fatal('application.start_failed', e);
    process.exit(1);
  });
}
