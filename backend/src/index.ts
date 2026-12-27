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
 * @module internal/application
 */

import helmet from 'helmet';
import 'reflect-metadata';
import * as http from 'http';
import * as util from 'util';
import * as crypto from 'crypto';
import { promises as fs } from 'fs';
import { SwaggerSpecification } from 'swagger-model-validator';
import dinero, { Currency } from 'dinero.js';
import express from 'express';
import log4js, { Logger } from 'log4js';
import { DataSource } from 'typeorm';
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
import GewiswebTokenVerifier from './gewis/gewisweb-token-verifier';
import AuthenticationQRController from './controller/authentication-qr-controller';
import TillPairingController from './controller/till-pairing-controller';
import TillPairingSecureController from './controller/till-pairing-secure-controller';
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
import SyncController from './controller/sync-controller';
import getAppLogger from './helpers/logging';
import WebSocketService from './service/websocket-service';
import InactiveAdministrativeCostController from './controller/inactive-administrative-cost-controller';
import './notifications';
import UserNotificationController from './controller/user-notification-preference-controller';
import TaskRunner from './workers/task-runner';
import Mailer from './mailer';
import Redis from 'ioredis';
import TermsOfServiceController from './controller/terms-of-service-controller';
import Config from './config';
import { initRedisConnection } from './helpers/redis-connection';
import { registerShutdownHandlers } from './helpers/graceful-shutdown';
import TerminalPaymentController from './controller/terminal-payment-controller';
import TaskController from './controller/task-controller';
import AuditController from './controller/audit-controller';
import ApiKeyController from './controller/api-key-controller';
import RefuseApiKeyMiddleware from './middleware/refuse-api-key-middleware';

export class Application {
  app: express.Express;

  specification: SwaggerSpecification;

  roleManager: RoleManager;

  server: http.Server;

  connection: DataSource;

  taskRunner: TaskRunner;

  logger: Logger;

  webSocketService: WebSocketService;

  redisConnection: Redis | undefined;

  public async stop(): Promise<void> {
    this.logger.info('application.stopping');
    await util.promisify(this.server.close).bind(this.server)();
    await this.taskRunner.close();
    Mailer.close();
    await this.webSocketService?.close();
    await this.redisConnection?.quit();
    await this.connection.destroy();
    this.logger.info('application.stopped');
  }
}

async function createTokenHandler(): Promise<TokenHandler> {
  const config = Config.get();
  const jwtContent = await fs.readFile(config.auth.jwtKeyPath);
  const jwtPrivate = crypto.createPrivateKey(jwtContent);
  const jwtPublic = crypto.createPublicKey(jwtPrivate);

  return new TokenHandler({
    algorithm: 'RS512',
    publicKey: jwtPublic.export({ type: 'spki', format: 'pem' }),
    privateKey: jwtPrivate.export({ type: 'pkcs8', format: 'pem' }),
    expiry: ServerSettingsStore.getInstance().getSetting('jwtExpiryDefault') as ISettings['jwtExpiryDefault'],
  });
}

/**
 * Creates the Express app, with the middleware that every request passes before any route.
 * @param application - The application to create the app and its API specification for.
 */
async function setupExpress(application: Application): Promise<void> {
  const { isDevelopment } = Config.get().app;
  const app = express();
  application.app = app;

  // Keep Express 4's extended query parsing for repeated and bracketed array parameters.
  app.set('query parser', 'extended');
  // Registered first, so that requests rejected by later middleware are correlatable too.
  app.use(new RequestContextMiddleware().getMiddleware());
  app.use(helmet({
    // Product images and banners are loaded by the dashboard and POS from another origin.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    // A development server has no HTTPS, so upgraded requests for the Swagger UI would fail.
    contentSecurityPolicy: isDevelopment
      ? { directives: { upgradeInsecureRequests: null } }
      : undefined,
  }));
  application.specification = await Swagger.initialize(app);
  // Only Stripe needs the unparsed body, to verify the webhook signature. A body parsed
  // here is skipped by the general JSON parser below.
  app.use('/v1/stripe/webhook', express.json({ verify: extractRawBody }));
  app.use(express.json());
  // Express 5 leaves req.body undefined without a JSON body; Express 4 set an empty object.
  app.use((req, _res, next) => {
    req.body ??= {};
    next();
  });
  app.use(fileUpload({
    limits: {
      fileSize: MAX_UPLOAD_FILE_SIZE,
    },
    // Without this, an oversized file is cut off at the limit and handled as if complete.
    abortOnLimit: true,
  }));

  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  if (isDevelopment) {
    app.use('/static/products', express.static('data/products'));
    app.use('/static/banners', express.static('data/banners'));
  }
}

/**
 * Sets up the token handling middleware and initializes the authentication
 * controllers of the application.
 * @param application - The application on which to bind the middleware
 *                      and controllers.
 * @param options - The options for the controllers.
 * @param tokenHandler - Reference to the token handler used by the application.
 */
function setupAuthentication(application: Application, options: BaseControllerOptions, tokenHandler: TokenHandler): void {
  // Registered before the token middleware, so these routes stay public.
  application.app.use('/v1/authentication', new AuthenticationController(options, tokenHandler).getRouter());
  application.app.use('/v1/authentication', new GewisAuthenticationController(
    options, tokenHandler, new GewiswebTokenVerifier({
      jwksUrl: Config.get().gewis.gewiswebJwksUrl,
      audience: Config.get().gewis.gewiswebAudience,
    }),
  ).getRouter());
  application.app.use('/v1/authentication/till-pairing/sessions', new TillPairingController(
    options, tokenHandler,
  ).getRouter());

  // Requires a valid token on every route registered after this point.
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
        user, roles, organs, overrideMaintenance, token.posId, token.posTokenVersion ?? 0,
      );
    },
  });
  application.app.use(tokenMiddleware.getMiddleware());
}

/**
 * Registers the routes that need a valid token. Call it after {@link setupAuthentication}.
 */
function registerRoutes(app: express.Express, options: BaseControllerOptions, tokenHandler: TokenHandler): void {
  const config = Config.get();

  // Mounted by path, because Express ignores capitals there and a comparison of the path would not.
  app.use(['/v1/authentication', '/v1/api-keys'], new RefuseApiKeyMiddleware().getMiddleware());
  app.use('/v1/api-keys', new ApiKeyController(options).getRouter());
  app.use('/v1/rbac', new RbacController(options).getRouter());
  app.use('/v1/authentication', new AuthenticationSecureController(options, tokenHandler).getRouter());
  app.use('/v1/authentication/qr', new AuthenticationQRController(options, tokenHandler).getRouter());
  app.use('/v1/authentication/till-pairing', new TillPairingSecureController(options).getRouter());
  app.use('/v1/authentication', new MemberAuthenticationSecureController(options, tokenHandler).getRouter());
  app.use('/v1/balances', new BalanceController(options).getRouter());
  app.use('/v1/banners', new BannerController(options).getRouter());
  app.use('/v1/users', new UserController(options).getRouter());
  app.use('/v1/vat-groups', new VatGroupController(options).getRouter());
  app.use('/v1/products', new ProductController(options).getRouter());
  app.use('/v1/product-categories', new ProductCategoryController(options).getRouter());
  app.use('/v1/points-of-sale', new PointOfSaleController(options).getRouter());
  app.use('/v1/transactions', new TransactionController(options).getRouter());
  app.use('/v1/transfers', new TransferController(options).getRouter());
  app.use('/v1/inactive-administrative-costs', new InactiveAdministrativeCostController(options).getRouter());
  app.use('/v1/fines', new DebtorController(options).getRouter());
  if (config.stripe.enabled) {
    app.use('/v1/stripe', new StripeController(options).getRouter());
    app.use('/v1/payment-requests', new PaymentRequestController(options).getRouter());
    app.use('/v1/terminal-payments', new TerminalPaymentController(options).getRouter());
  }
  app.use('/v1/payout-requests', new PayoutRequestController(options).getRouter());
  app.use('/v1/invoices', new InvoiceController(options).getRouter());
  app.use('/v1/containers', new ContainerController(options).getRouter());
  app.use('/v1/write-offs', new WriteOffController(options).getRouter());
  app.use('/v1/user-notification-preferences', new UserNotificationController(options).getRouter());
  app.use('/v1/seller-payouts', new SellerPayoutController(options).getRouter());
  app.use('/v1/tasks', new TaskController(options).getRouter());
  app.use('/v1/audit-logs', new AuditController(options).getRouter());
  app.use('/v1/server-settings', new ServerSettingsController(options).getRouter());
  app.use('/v1/sync', new SyncController(options).getRouter());
  app.use('/v1/terms-of-service', new TermsOfServiceController(options).getRouter());
  if (config.app.isDevelopment) {
    app.use('/v1/files', new SimpleFileController(options).getRouter());
    app.use('/v1/test', new TestController(options).getRouter());
  }
}

/** Closes the WebSocket server of an earlier application in this process, as in the tests. */
function closePreviousWebSocketServer(logger: Logger): void {
  try {
    const { server } = WebSocketService.getInstance();
    if (!server.listening) return;
    logger.info('application.websocket_server_closing');
    server.close(() => {
      logger.info('application.websocket_server_closed');
    });
  } catch {
    // getInstance throws when no instance exists yet.
  }
}

export default async function createApp(): Promise<Application> {
  const config = Config.get();
  const application = new Application();
  application.logger = getAppLogger();
  application.logger.info('application.starting');

  initializeDiskStorage();

  application.connection = await Database.initialize();

  // Silent in-dependency logs unless really wanted by the environment.
  const logger = getAppLogger('Console');
  console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

  dinero.globalLocale = 'nl-NL';
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;

  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();

  await setupExpress(application);

  // Production syncs the system roles from the cron process; a development server has no cron.
  if (config.app.isDevelopment) await DefaultRoles.synchronize();
  application.roleManager = await new RoleManager().initialize();

  const options: BaseControllerOptions = {
    specification: application.specification,
    roleManager: application.roleManager,
  };

  application.redisConnection = await initRedisConnection(application.logger);

  application.app.use('/v1', new RootController(options, application.redisConnection).getRouter());
  if (config.stripe.enabled) {
    application.app.use('/v1/stripe', new StripeWebhookController(options).getRouter());
    application.app.use('/v1/public/payment-requests', new PaymentRequestPublicController(options).getRouter());
  }

  const tokenHandler = await createTokenHandler();
  setupAuthentication(application, options, tokenHandler);

  closePreviousWebSocketServer(application.logger);
  application.webSocketService = new WebSocketService({
    tokenHandler,
    roleManager: application.roleManager,
  });

  registerRoutes(application.app, options, tokenHandler);
  // Registered last, so that errors passed to next(err) by any router get a structured response.
  application.app.use(new ErrorMiddleware().getMiddleware());

  application.webSocketService.initiateWebSocket(application.redisConnection);

  application.taskRunner = new TaskRunner();
  application.taskRunner.start();

  application.logger.info('application.listening', { port: config.app.httpPort });
  application.server = application.app.listen(config.app.httpPort);
  application.logger.info('application.started');
  return application;
}

if (require.main === module) {
  createApp().then((application) => {
    registerShutdownHandlers(() => application.stop(), application.logger);
  }).catch((e) => {
    const logger = log4js.getLogger('index');
    logger.level = process.env.LOG_LEVEL ?? 'info';
    logger.fatal('application.start_failed', e);
    process.exit(1);
  });
}
