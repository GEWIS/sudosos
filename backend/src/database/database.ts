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
 * @module internal/database
 */

import {
  DataSource,
} from 'typeorm';
import fs from 'fs';
import { AppDataSource, setAppDataSource } from './app-data-source';
import User from '../entity/user/user';
import Product from '../entity/product/product';
import SubTransaction from '../entity/transactions/sub-transaction';
import Transaction from '../entity/transactions/transaction';
import TransactionIdempotencyKey from '../entity/transactions/transaction-idempotency-key';
import ProductCategory from '../entity/product/product-category';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import Container from '../entity/container/container';
import LocalUser from '../entity/user/local-user';
import MemberUser from '../entity/user/member-user';
import EanAuthenticator from '../entity/authenticator/ean-authenticator';
import OrganMembership from '../entity/organ/organ-membership';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import Banner from '../entity/banner';
import Transfer from '../entity/transactions/transfer';
import ProductRevision from '../entity/product/product-revision';
import ContainerRevision from '../entity/container/container-revision';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import ProductOrdering from '../entity/point-of-sale/product-ordering';
import QuickBuySpot from '../entity/point-of-sale/quick-buy-spot';
import BalancePeriod from '../entity/transactions/balance-period';
import BalancePeriodState from '../entity/transactions/balance-period-state';
import InvoiceUser from '../entity/user/invoice-user';
import Invoice from '../entity/invoices/invoice';
import InvoiceStatus from '../entity/invoices/invoice-status';
import DeletedInvoiceEntry from '../entity/invoices/deleted-invoice-entry';
import BaseFile from '../entity/file/base-file';
import ProductImage from '../entity/file/product-image';
import BannerImage from '../entity/file/banner-image';
import StripeDeposit from '../entity/stripe/stripe-deposit';
import StripePaymentIntentStatus from '../entity/stripe/stripe-payment-intent-status';
import PayoutRequest from '../entity/transactions/payout/payout-request';
import PayoutRequestStatus from '../entity/transactions/payout/payout-request-status';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import AssignedRole from '../entity/rbac/assigned-role';
import VatGroup from '../entity/vat-group';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import ResetToken from '../entity/authenticator/reset-token';
import { DataSourceOptions } from 'typeorm/data-source/DataSourceOptions';
import { beginSqliteTransactionsImmediately } from '../helpers/database';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import Fine from '../entity/fine/fine';
import FineHandoutEvent from '../entity/fine/fineHandoutEvent';
import UserFineGroup from '../entity/fine/userFineGroup';
import { AfterCommitSubscriber, TransactionSubscriber, TransferSubscriber } from '../subscriber';
import InvoicePdf from '../entity/file/invoice-pdf';
import PayoutRequestPdf from '../entity/file/payout-request-pdf';
import Role from '../entity/rbac/role';
import Permission from '../entity/rbac/permission';
import RoleUserType from '../entity/rbac/role-user-type';
import WriteOff from '../entity/transactions/write-off';
import ServerSetting from '../entity/server-setting';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import SellerPayout from '../entity/transactions/payout/seller-payout';
import SellerPayoutPdf from '../entity/file/seller-payout-pdf';
import { InitialSQLMigration1743601882766 } from '../migrations/1743601882766-initial-database';
import WriteOffPdf from '../entity/file/write-off-pdf';
import QRAuthenticator from '../entity/authenticator/qr-authenticator';
import TillPairingSession from '../entity/authenticator/till-pairing-session';
import TerminalReaderClaim from '../entity/transactions/terminal/terminal-reader-claim';
import { QrAuthenticator1743601882766 } from '../migrations/1743601882766-qr-authenticator';
import { MemberAuthenticator1761324427011 } from '../migrations/1761324427011-member-authenticator';
import { AddOrganMembershipIndex1761328648026 } from '../migrations/1761328648026-add-organ-membership-index';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import {
  UserAdministrativeCost1761845457283,
} from '../migrations/1761845457283-user-administrative-cost';
import NotificationLog from '../entity/notifications/notification-log';
import UserNotificationPreference from '../entity/notifications/user-notification-preference';
import { RenameGewisToExternal1763399087409 } from '../migrations/1763399087409-rename-gewis-to-external';
import { UserNotificationPreference1764615514906 } from '../migrations/1764615514906-user-notification-preference';
import Wrapped from '../entity/wrapped';
import WrappedOrganMember from '../entity/wrapped/wrapped-organ-member';
import { AddWrappedTable1764842063654 } from '../migrations/1764842063654-add-wrapped-table';
import { AddWrappedOrganMember1765826596888 } from '../migrations/1765826596888-add-wrapped-organ-member';
import UserSetting from '../entity/user-setting';
import OrganSetting from '../entity/organ-setting';
import { UserSetting1768697568707 } from '../migrations/1768697568707-user-setting';
import {
  RemoveCreditTransferFromInactiveAdministrativeCost1769005123365,
} from '../migrations/1769005123365-remove-credit-transfer-from-inactive-administrative-cost';
import { AddLastSeenToUser1769000095806 } from '../migrations/1769000095806-add-last-seen-to-user';
import PaymentRequest from '../entity/payment-request/payment-request';
import PaymentRequestAttempt from '../entity/payment-request/payment-request-attempt';
import { PaymentRequest1777010230727 } from '../migrations/1777010230727-payment-request';
import {
  StripePaymentIntentPaymentRequest1777010230751,
} from '../migrations/1777010230751-stripe-payment-intent-payment-request';
import Config from '../config';
import { AddExpiryToUser1778681972323 } from '../migrations/1778681972323-add-expiry-to-user';
import TermsOfServiceAcceptance from '../entity/user/terms-of-service-acceptance';
import log4js, { Logger } from 'log4js';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { TermsOfServiceVersioning1781691836923 } from '../migrations/1781691836923-terms-of-service-versioning';
import { TerminalPayment1782294145719 } from '../migrations/1782294145719-terminal-payment';
import TerminalPayment from '../entity/transactions/terminal/terminal-payment';
import TmpSubTransaction from '../entity/transactions/terminal/tmp-sub-transaction';
import TmpTransaction from '../entity/transactions/terminal/tmp-transaction';
import TmpSubTransactionRow from '../entity/transactions/terminal/tmp-sub-transaction-row';
import { PaymentRequestAttempt1784877357000 } from '../migrations/1784877357000-payment-request-attempt';
import {
  AddProductSelfServiceToUser1785401380818,
} from '../migrations/1785401380818-add-product-self-service-to-user';
import { RemoveEvents1793530550381 } from '../migrations/1793530550381-remove-events';
import { AddYearToWrapped1794863168963 } from '../migrations/1794863168963-add-year-to-wrapped';
import {
  AddPurchaseStatisticsToWrapped1794863989728,
} from '../migrations/1794863989728-add-purchase-statistics-to-wrapped';
import { AddHighlightsToWrapped1794864319826 } from '../migrations/1794864319826-add-highlights-to-wrapped';
import AuditLogEntry from '../entity/audit/audit-log-entry';
import { AuditLog1796569110701 } from '../migrations/1796569110701-audit-log';
import {
  RemovePolishLanguageSetting1796824946966,
} from '../migrations/1796824946966-remove-polish-language-setting';
import { QrAuthenticatorPointOfSale1796883099000 } from '../migrations/1796883099000-qr-authenticator-point-of-sale';
import { PaymentRequestTransfer1797000000000 } from '../migrations/1797000000000-payment-request-transfer';
import { OrganSetting1797100000000 } from '../migrations/1797100000000-organ-setting';
import { SeedOrganThemes1797100000001 } from '../migrations/1797100000001-seed-organ-themes';
import { MultipleResetTokens1797689082478 } from '../migrations/1797689082478-multiple-reset-tokens';
import { DropVoucherTables1797700000000 } from '../migrations/1797700000000-drop-voucher-tables';
import { FineReferenceBalance1797900000000 } from '../migrations/1797900000000-fine-reference-balance';
import { StripeDepositIdempotencyKey1798000000000 } from '../migrations/1798000000000-stripe-deposit-idempotency-key';
import { DropProductCategoryClosure1798100000000 } from '../migrations/1798100000000-drop-product-category-closure';
import { RoleLdapGroup1798200000000 } from '../migrations/1798200000000-role-ldap-group';
import { ProductCategorySoftDelete1798300000000 } from '../migrations/1798300000000-product-category-soft-delete';
import {
  StripePaymentIntentStatusUnique1798400000000,
} from '../migrations/1798400000000-stripe-payment-intent-status-unique';
import { DeletedInvoiceEntry1798500000000 } from '../migrations/1798500000000-deleted-invoice-entry';
import {
  DeletedInvoiceEntryTransactionId1798600000000,
} from '../migrations/1798600000000-deleted-invoice-entry-transaction-id';
import {
  CloseDeletedPointOfSaleUsers1798700000000,
} from '../migrations/1798700000000-close-deleted-point-of-sale-users';
import { PdfVersions1798800000000 } from '../migrations/1798800000000-pdf-versions';
import {
  SubTransactionSellerPayout1798810000000,
} from '../migrations/1798810000000-sub-transaction-seller-payout';
import { TransferReversesId1798900000000 } from '../migrations/1798900000000-transfer-reverses-id';
import {
  InactiveNotificationSentAt1798900000001,
} from '../migrations/1798900000001-inactive-notification-sent-at';
import { AuditLogSystemActor1798900000002 } from '../migrations/1798900000002-audit-log-system-actor';
import { FineReports1798900000003 } from '../migrations/1798900000003-fine-reports';
import {
  PayoutRequestStatusChangedBy1798900000004,
} from '../migrations/1798900000004-payout-request-status-changed-by';
import { InactiveCostReports1798900000005 } from '../migrations/1798900000005-inactive-cost-reports';
import {
  StripeSettlementFailedAt1798900000006,
} from '../migrations/1798900000006-stripe-settlement-failed-at';
import {
  PointOfSaleTokenVersion1798900000007,
} from '../migrations/1798900000007-point-of-sale-token-version';
import {
  TillPairingSession1798900000008,
} from '../migrations/1798900000008-till-pairing-session';
import {
  RemoveDeletedUserNfcCards1798900000009,
} from '../migrations/1798900000009-remove-deleted-user-nfc-cards';
import {
  TransactionIdempotencyKey1798900000012,
} from '../migrations/1798900000012-transaction-idempotency-key';
import {
  TerminalReaderClaim1798900000013,
} from '../migrations/1798900000013-terminal-reader-claim';
import {
  TerminalPaymentFrom1798900000014,
} from '../migrations/1798900000014-terminal-payment-from';
import {
  PayoutRequestRequesterWasActive1798900000015,
} from '../migrations/1798900000015-payout-request-requester-was-active';
import {
  PayoutRequestCloseAccount1798900000016,
} from '../migrations/1798900000016-payout-request-close-account';
import { LinkWriteOffTransfers1798900000017 } from '../migrations/1798900000017-link-write-off-transfers';
import {
  FineHandoutCreatedByNotNull1798900000018,
} from '../migrations/1798900000018-fine-handout-created-by-not-null';
import Task from '../entity/task';
import { TaskQueue1798900000020 } from '../migrations/1798900000020-task-queue';
import { PointOfSaleThemeOverride1798900000019 } from '../migrations/1798900000019-point-of-sale-theme-override';
import { BalancePeriods1798900000021 } from '../migrations/1798900000021-balance-periods';
import ApiKey from '../entity/api-key';
import { ApiKey1798900000022 } from '../migrations/1798900000022-api-key';
import { QuickBuySpots1798900000023 } from '../migrations/1798900000023-quick-buy-spots';
import { ApiKeyIntegrations1798900000025 } from '../migrations/1798900000025-api-key-integrations';
import FineReport from '../entity/report/fine-report';
import FineReportPdf from '../entity/file/fine-report-pdf';
import InactiveAdministrativeCostReport from '../entity/report/inactive-administrative-cost-report';
import InactiveAdministrativeCostReportPdf from '../entity/file/inactive-administrative-cost-report-pdf';

function getDataSourceOptions(): DataSourceOptions {
  const config = Config.get();

  if (config.app.isTest) {
    const logger: Logger = log4js.getLogger('Database');
    applyConfiguredLogLevel(logger);
    logger.info('database.connection_type', { connection: config.database.connection });
  }

  const options = {
    host: config.database.host,
    port: config.database.port,
    database: config.database.database,
    type: config.database.connection,
    username: config.database.username,
    password: config.database.password,
    ...(config.database.sslEnabled ? {
      ssl: {
        ca: fs.readFileSync(config.database.sslCaCertsPath),
      },
    } : {}),
    ...(config.database.isSqlite ? { prepareDatabase: beginSqliteTransactionsImmediately } : {}),
    synchronize: config.database.synchronize,
    logging: config.database.logging,
    // TypeORM 1.0 changed the default of `invalidWhereValuesBehavior` from
    // "silently skip" to "throw". Two patterns in this codebase rely on the
    // older behavior:
    //  - `undefined`: services like QueryFilter.createFilterWhereDate return
    //    undefined when a date param is absent, and the resulting key is
    //    expected to be ignored.
    //  - `null` (-> `sql-null`): TypeORM's own internal soft-delete handling
    //    generates `deletedAt: null` predicates on relations to entities with
    //    @DeleteDateColumn; under the new default these throw. Translating
    //    null to SQL IS NULL preserves the original filtering semantics.
    invalidWhereValuesBehavior: { undefined: 'ignore', null: 'sql-null' },
    migrations: [
      InitialSQLMigration1743601882766,
      QrAuthenticator1743601882766,
      MemberAuthenticator1761324427011,
      AddOrganMembershipIndex1761328648026,
      UserAdministrativeCost1761845457283,
      RenameGewisToExternal1763399087409,
      UserNotificationPreference1764615514906,
      AddWrappedTable1764842063654,
      AddWrappedOrganMember1765826596888,
      UserSetting1768697568707,
      RemoveCreditTransferFromInactiveAdministrativeCost1769005123365,
      AddLastSeenToUser1769000095806,
      PaymentRequest1777010230727,
      StripePaymentIntentPaymentRequest1777010230751,
      AddExpiryToUser1778681972323,
      TermsOfServiceVersioning1781691836923,
      TerminalPayment1782294145719,
      PaymentRequestAttempt1784877357000,
      AddProductSelfServiceToUser1785401380818,
      RemoveEvents1793530550381,
      AddYearToWrapped1794863168963,
      AddPurchaseStatisticsToWrapped1794863989728,
      AddHighlightsToWrapped1794864319826,
      AuditLog1796569110701,
      RemovePolishLanguageSetting1796824946966,
      QrAuthenticatorPointOfSale1796883099000,
      PaymentRequestTransfer1797000000000,
      OrganSetting1797100000000,
      SeedOrganThemes1797100000001,
      MultipleResetTokens1797689082478,
      DropVoucherTables1797700000000,
      FineReferenceBalance1797900000000,
      StripeDepositIdempotencyKey1798000000000,
      DropProductCategoryClosure1798100000000,
      RoleLdapGroup1798200000000,
      ProductCategorySoftDelete1798300000000,
      StripePaymentIntentStatusUnique1798400000000,
      DeletedInvoiceEntry1798500000000,
      DeletedInvoiceEntryTransactionId1798600000000,
      CloseDeletedPointOfSaleUsers1798700000000,
      PdfVersions1798800000000,
      SubTransactionSellerPayout1798810000000,
      TransferReversesId1798900000000,
      InactiveNotificationSentAt1798900000001,
      AuditLogSystemActor1798900000002,
      FineReports1798900000003,
      PayoutRequestStatusChangedBy1798900000004,
      InactiveCostReports1798900000005,
      StripeSettlementFailedAt1798900000006,
      PointOfSaleTokenVersion1798900000007,
      TillPairingSession1798900000008,
      RemoveDeletedUserNfcCards1798900000009,
      TransactionIdempotencyKey1798900000012,
      TerminalReaderClaim1798900000013,
      TerminalPaymentFrom1798900000014,
      PayoutRequestRequesterWasActive1798900000015,
      PayoutRequestCloseAccount1798900000016,
      LinkWriteOffTransfers1798900000017,
      FineHandoutCreatedByNotNull1798900000018,
      PointOfSaleThemeOverride1798900000019,
      TaskQueue1798900000020,
      BalancePeriods1798900000021,
      ApiKey1798900000022,
      QuickBuySpots1798900000023,
      ApiKeyIntegrations1798900000025,
    ],
    extra: {
      authPlugins: {
        mysql_clear_password: () => () => Buffer.from(`${config.database.password ?? ''}\0`),
      },
    },
    poolSize: 4,
    entities: [
      ServerSetting,
      ProductCategory,
      VatGroup,
      Product,
      ProductRevision,
      Container,
      ContainerRevision,
      PointOfSale,
      PointOfSaleRevision,
      Transfer,
      InactiveAdministrativeCost,
      StripeDeposit,
      StripePaymentIntent,
      StripePaymentIntentStatus,
      TerminalPayment,
      TmpTransaction,
      TmpSubTransaction,
      TmpSubTransactionRow,
      PayoutRequest,
      PayoutRequestPdf,
      PayoutRequestStatus,
      SellerPayout,
      SellerPayoutPdf,
      Fine,
      FineHandoutEvent,
      UserFineGroup,
      FineReport,
      FineReportPdf,
      InactiveAdministrativeCostReport,
      InactiveAdministrativeCostReportPdf,
      Transaction,
      TransactionIdempotencyKey,
      SubTransaction,
      SubTransactionRow,
      User,
      LocalUser,
      MemberUser,
      EanAuthenticator,
      OrganMembership,
      NfcAuthenticator,
      KeyAuthenticator,
      PinAuthenticator,
      LocalAuthenticator,
      LDAPAuthenticator,
      Banner,
      ProductOrdering,
      QuickBuySpot,
      BalancePeriod,
      BalancePeriodState,
      InvoiceUser,
      Invoice,
      InvoiceStatus,
      DeletedInvoiceEntry,
      InvoicePdf,
      BaseFile,
      ProductImage,
      BannerImage,
      Role,
      RoleUserType,
      Permission,
      AssignedRole,
      ResetToken,
      Wrapped,
      WrappedOrganMember,
      WriteOff,
      WriteOffPdf,
      QRAuthenticator,
      TillPairingSession,
      TerminalReaderClaim,
      NotificationLog,
      UserNotificationPreference,
      UserSetting,
      OrganSetting,
      PaymentRequest,
      PaymentRequestAttempt,
      TermsOfServiceAcceptance,
      AuditLogEntry,
      Task,
      ApiKey,
    ],
    subscribers: [
      AfterCommitSubscriber,
      TransactionSubscriber,
      TransferSubscriber,
    ],
  };

  return options as DataSourceOptions;
}

const Database = {
  initialize: async () => {
    if (AppDataSource.isInitialized) return AppDataSource;
    setAppDataSource(new DataSource(getDataSourceOptions()));
    return AppDataSource.initialize();
  },
};

export default Database;
