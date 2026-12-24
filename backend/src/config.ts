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

import dotenv from 'dotenv';
import log4js from 'log4js';
import { ConfigurationError } from './errors';

// Without `quiet`, dotenv prints a line to stdout that is not in our log format.
dotenv.config({ quiet: true });

const DATABASE_CONNECTIONS = ['better-sqlite3', 'postgres', 'mariadb', 'mysql'] as const;
export type DatabaseConnection = typeof DATABASE_CONNECTIONS[number];

const STORAGE_METHODS = ['disk'] as const;
export type StorageMethod = typeof STORAGE_METHODS[number];

const LOG_FORMATS = ['json', 'pretty'] as const;
export type LogFormat = typeof LOG_FORMATS[number];

/** The variables that LDAP cannot work without. The other LDAP variables each turn on one feature. */
const REQUIRED_LDAP_VARIABLES = ['LDAP_SERVER_URL', 'LDAP_BASE', 'LDAP_BIND_USER', 'LDAP_BIND_PW', 'LDAP_USER_FILTER'];

function getOptionalString(name: string): string | undefined {
  const value = process.env[name];
  if (value == null) return undefined;

  const trimmed = value.trim();
  // Node.js stringifies `process.env.X = undefined` as "undefined"
  return (trimmed === '' || trimmed === 'undefined') ? undefined : trimmed;
}

function getInteger(
  name: string,
  fallback: number,
): number {
  const rawValue = getOptionalString(name);
  if (rawValue == null) return fallback;

  const parsed = parseInt(rawValue, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function getPositiveInteger(
  name: string,
  fallback: number,
): number {
  const parsed = getInteger(name, fallback);
  return parsed >= 1 ? parsed : fallback;
}

function getBoolean(name: string, fallback: boolean = false): boolean {
  const rawValue = getOptionalString(name);
  if (rawValue == null) return fallback;

  return rawValue === 'true';
}

function getOneOf<T extends string>(name: string, options: readonly T[], fallback: T): T {
  const value = getOptionalString(name) ?? fallback;
  const option = options.find((o) => o === value);
  if (option === undefined) {
    throw new ConfigurationError(`Unsupported ${name}: '${value}'. Must be one of: ${options.join(', ')}`);
  }
  return option;
}

export default class Config {
  private static instance: Config | undefined;

  public readonly app: {
    name: string;
    nodeEnv: string | undefined;
    isDevelopment: boolean;
    isProduction: boolean;
    isTest: boolean;
    httpPort: number;
    logLevel: string;
    logFormat: LogFormat;
    apiHost: string;
    apiBasePath: string;
    frontendUrl: string;
    trustProxyHops: number | undefined;
  };

  public readonly auth: {
    jwtKeyPath: string;
    bcryptRounds: number;
    bcryptRoundsPin: number;
    resetTokenExpiresInSeconds: number;
    resetTokenCooldownSeconds: number;
    maxActiveResetTokens: number;
    qrAuthenticatorExpiresInMs: number;
    attemptsPerAddress: number;
  };

  public readonly currency: {
    code: string;
    precision: number;
  };

  public readonly database: {
    connection: DatabaseConnection;
    isSqlite: boolean;
    host: string | undefined;
    port: number;
    database: string;
    username: string | undefined;
    password: string | undefined;
    synchronize: boolean;
    logging: boolean;
    sslEnabled: boolean;
    sslCaCertsPath: string | undefined;
  };

  public readonly redis: {
    host: string;
    port: number;
    connectTimeoutMs: number;
  };

  public readonly ldap: {
    enabled: boolean;
    serverUrl: string | undefined;
    base: string | undefined;
    userBase: string | undefined;
    userFilter: string | undefined;
    bindUser: string | undefined;
    bindPassword: string | undefined;
    sharedAccountFilter: string | undefined;
    roleFilter: string | undefined;
    serviceAccountFilter: string | undefined;
  };

  public readonly stripe: {
    enabled: boolean;
    publicKey: string | undefined;
    privateKey: string | undefined;
    returnUrl: string | undefined;
    webhookSecret: string | undefined;
    minTopupAmount: number;
    maxBalanceAmount: number;
  };

  public readonly smtp: {
    enabled: boolean;
    from: string | undefined;
    host: string | undefined;
    port: number | undefined;
    tls: boolean;
    username: string | undefined;
    password: string | undefined;
    maxConnections: number | undefined;
  };

  public readonly pdf: {
    htmlPdfGeneratorUrl: string;
  };

  public readonly gewis: {
    gewiswebPublicToken: string | undefined;
    gewiswebJwtSecret: string | undefined;
    gewisdbApiKey: string | undefined;
    gewisdbApiUrl: string | undefined;
  };

  public readonly pagination: {
    defaultTake: number;
    maxTake: number;
  };

  public readonly mail: {
    financialResponsible: string | undefined;
  };

  public readonly websocket: {
    port: number;
  };

  public readonly files: {
    storageMethod: StorageMethod;
  };

  public readonly wrapped: {
    year?: number;
  };

  private constructor() {
    const nodeEnv = getOptionalString('NODE_ENV');
    const isTest = nodeEnv === 'test';
    const isProduction = nodeEnv === 'production';

    this.app = {
      name: getOptionalString('NAME') ?? 'sudosos-dev',
      nodeEnv,
      isDevelopment: nodeEnv === 'development',
      isProduction,
      isTest,
      httpPort: getInteger('HTTP_PORT', 3000),
      logLevel: getOptionalString('LOG_LEVEL') ?? 'info',
      // Machine-readable logs in production, readable ones everywhere else.
      logFormat: getOneOf('LOG_FORMAT', LOG_FORMATS, isProduction ? 'json' : 'pretty'),
      apiHost: getOptionalString('API_HOST') ?? 'localhost:3000',
      apiBasePath: getOptionalString('API_BASEPATH') ?? '/api/v1',
      frontendUrl: getOptionalString('URL') ?? 'http://localhost:5173',
      trustProxyHops: getInteger('TRUST_PROXY_HOPS', undefined),
    };

    if (this.app.isProduction && this.app.trustProxyHops == null) {
      const logger = log4js.getLogger('Config');
      logger.level = this.app.logLevel;
      logger.warn('config.trust_proxy_hops_missing');
    }

    this.auth = {
      jwtKeyPath: getOptionalString('JWT_KEY_PATH') ?? 'config/jwt.key',
      bcryptRounds: getInteger('BCRYPT_ROUNDS', 12),
      bcryptRoundsPin: getInteger('BCRYPT_ROUNDS_PIN', 1),
      resetTokenExpiresInSeconds: getInteger('RESET_TOKEN_EXPIRES', 3600),
      resetTokenCooldownSeconds: getInteger('RESET_TOKEN_COOLDOWN_SECONDS', 60),
      maxActiveResetTokens: getInteger('MAX_ACTIVE_RESET_TOKENS', 5),
      qrAuthenticatorExpiresInMs: getInteger('QR_AUTHENTICATOR_EXPIRES_IN', 5 * 60 * 1000),
      attemptsPerAddress: getPositiveInteger('AUTH_ATTEMPTS_PER_ADDRESS', 100),
    };

    this.currency = {
      code: getOptionalString('CURRENCY_CODE') ?? 'EUR',
      precision: getInteger('CURRENCY_PRECISION', 2),
    };

    const connection = getOneOf('TYPEORM_CONNECTION', DATABASE_CONNECTIONS, 'better-sqlite3');
    const isSqlite = connection === 'better-sqlite3';
    const databaseName = getOptionalString('TYPEORM_DATABASE') ?? (isSqlite ? 'local.sqlite' : undefined);
    if (databaseName == null) {
      throw new ConfigurationError('TYPEORM_DATABASE environment variable is not set.');
    }
    this.database = {
      connection,
      isSqlite,
      host: getOptionalString('TYPEORM_HOST'),
      port: getInteger('TYPEORM_PORT', connection === 'postgres' ? 5432 : 3306),
      database: databaseName,
      username: getOptionalString('TYPEORM_USERNAME'),
      password: getOptionalString('TYPEORM_PASSWORD'),
      synchronize: getBoolean('TYPEORM_SYNCHRONIZE'),
      logging: getBoolean('TYPEORM_LOGGING'),
      sslEnabled: getBoolean('TYPEORM_SSL_ENABLED'),
      sslCaCertsPath: getOptionalString('TYPEORM_SSL_CACERTS') ?? '/etc/ssl/certs/ca-certificates.crt',
    };

    this.redis = {
      host: getOptionalString('REDIS_HOST') ?? 'localhost',
      port: getInteger('REDIS_PORT', 6379),
      connectTimeoutMs: getInteger('REDIS_CONNECT_TIMEOUT_MS', isTest ? 100 : 3000),
    };

    this.ldap = {
      enabled: getBoolean('ENABLE_LDAP'),
      serverUrl: getOptionalString('LDAP_SERVER_URL'),
      base: getOptionalString('LDAP_BASE'),
      userBase: getOptionalString('LDAP_USER_BASE'),
      userFilter: getOptionalString('LDAP_USER_FILTER'),
      bindUser: getOptionalString('LDAP_BIND_USER'),
      bindPassword: getOptionalString('LDAP_BIND_PW'),
      sharedAccountFilter: getOptionalString('LDAP_SHARED_ACCOUNT_FILTER'),
      roleFilter: getOptionalString('LDAP_ROLE_FILTER'),
      serviceAccountFilter: getOptionalString('LDAP_SERVICE_ACCOUNT_FILTER'),
    };

    const missingLdapVariables = REQUIRED_LDAP_VARIABLES.filter((name) => getOptionalString(name) == null);
    if (this.ldap.enabled && missingLdapVariables.length > 0) {
      const logger = log4js.getLogger('Config');
      logger.level = this.app.logLevel;
      logger.warn('config.ldap_variables_missing', { missingKeys: missingLdapVariables });
    }

    const stripeKeys = {
      publicKey: getOptionalString('STRIPE_PUBLIC_KEY'),
      privateKey: getOptionalString('STRIPE_PRIVATE_KEY'),
      returnUrl: getOptionalString('STRIPE_RETURN_URL'),
      webhookSecret: getOptionalString('STRIPE_WEBHOOK_SECRET'),
    };
    this.stripe = {
      enabled: Object.values(stripeKeys).every((value) => value != null),
      ...stripeKeys,
      minTopupAmount: getInteger('MIN_TOPUP', 1000),
      maxBalanceAmount: getInteger('MAX_BALANCE', 15000),
    };

    const smtpServer = {
      from: getOptionalString('SMTP_FROM'),
      host: getOptionalString('SMTP_HOST'),
      port: getOptionalString('SMTP_PORT') == null ? undefined : getInteger('SMTP_PORT', 587),
    };
    this.smtp = {
      enabled: Object.values(smtpServer).every((value) => value != null),
      ...smtpServer,
      tls: getBoolean('SMTP_TLS'),
      username: getOptionalString('SMTP_USERNAME'),
      password: getOptionalString('SMTP_PASSWORD'),
      maxConnections: getInteger('SMTP_MAX_CONNECTIONS', 0) || undefined,
    };

    this.pdf = {
      htmlPdfGeneratorUrl: getOptionalString('HTML_PDF_GEN_URL') ?? 'http://pdf-compiler:80/api/v1',
    };

    this.gewis = {
      gewiswebPublicToken: getOptionalString('GEWISWEB_PUBLIC_TOKEN'),
      gewiswebJwtSecret: getOptionalString('GEWISWEB_JWT_SECRET'),
      gewisdbApiKey: getOptionalString('GEWISDB_API_KEY'),
      gewisdbApiUrl: getOptionalString('GEWISDB_API_URL'),
    };

    this.pagination = {
      defaultTake: getInteger('PAGINATION_DEFAULT', 25),
      maxTake: getInteger('PAGINATION_MAX', 500),
    };

    this.mail = {
      financialResponsible: getOptionalString('FINANCIAL_RESPONSIBLE'),
    };

    this.websocket = {
      port: getInteger('WEBSOCKET_PORT', 8080),
    };

    this.files = {
      storageMethod: getOneOf('FILE_STORAGE_METHOD', STORAGE_METHODS, 'disk'),
    };

    this.wrapped = {
      year: getInteger('WRAPPED_YEAR', undefined),
    };
  }

  public static get(): Config {
    if (this.instance == null) {
      this.instance = new Config();
    }

    return this.instance;
  }

  public static reset(): void {
    this.instance = undefined;
  }
}
