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
import {
  ChangedEmailOptions,
  ChangedPinOptions,
  HelloWorldOptions,
  InactiveAdministrativeCostNotificationOptions,
  MembershipExpiryNotificationOptions,
  PaymentRequestCreatedOptions,
  PayoutRequestApprovedOptions,
  PayoutRequestDeniedOptions,
  TransactionNotificationOptions,
  UserDebtNotificationOptions,
  UserDebtReminderOptions,
  UserGotFinedOptions,
  UserGotInactiveAdministrativeCostOptions,
  UserNearExpirationOptions,
  UserAccountExpiredOptions,
  UserTypeUpdatedOptions,
  UserTypeUpdatedWithResetOptions,
  UserWillGetFinedOptions,
  WelcomeToSudososOptions,
  WelcomeWithResetOptions,
} from '../notification-options';
import UserWillGetFined from '../../mailer/messages/user-will-get-fined';
import { EmailTemplate } from '../notification-types';
import ChangedEmail from '../../mailer/messages/changed-email';
import ChangedPin from '../../mailer/messages/changed-pin';
import HelloWorld from '../../mailer/messages/hello-world';
import MembershipExpiryNotification from '../../mailer/messages/membership-expiry-notification';
import WelcomeWithReset from '../../mailer/messages/welcome-with-reset';
import UserDebtNotification from '../../mailer/messages/user-debt-notification';
import UserDebtReminder from '../../mailer/messages/user-debt-reminder';
import UserGotInactiveAdministrativeCost from '../../mailer/messages/user-got-inactive-administrative-cost';
import WelcomeToSudosos from '../../mailer/messages/welcome-to-sudosos';
import InactiveAdministrativeCostNotification from '../../mailer/messages/inactive-administrative-cost-notification';
import UserGotFined from '../../mailer/messages/user-got-fined';
import TransactionNotification from '../../mailer/messages/transaction-notification';
import UserTypeUpdated from '../../mailer/messages/user-type-updated';
import UserTypeUpdatedWithReset from '../../mailer/messages/user-type-updated-with-reset';
import UserNearExpiration from '../../mailer/messages/user-near-expiration';
import UserAccountExpired from '../../mailer/messages/user-account-expired';
import PaymentRequestCreated from '../../mailer/messages/payment-request-created';
import PayoutRequestApproved from '../../mailer/messages/payout-request-approved';
import PayoutRequestDenied from '../../mailer/messages/payout-request-denied';

export const ChangedEmailTemplate = new EmailTemplate(
  (params: ChangedEmailOptions) => new ChangedEmail(params),
);

export const ChangedPinTemplate = new EmailTemplate(
  (params: ChangedPinOptions) => new ChangedPin(params),
);

export const HelloWorldTemplate = new EmailTemplate(
  (params: HelloWorldOptions) => new HelloWorld(params),
);

export const InactiveAdministrativeCostNotificationTemplate = new EmailTemplate(
  (params: InactiveAdministrativeCostNotificationOptions) => new InactiveAdministrativeCostNotification(params),
);

export const MembershipExpiryNotificationTemplate = new EmailTemplate(
  (params: MembershipExpiryNotificationOptions) => new MembershipExpiryNotification(params),
);

export const PasswordResetTemplate = new EmailTemplate(
  (params: WelcomeWithResetOptions) => new WelcomeWithReset(params),
);

export const PaymentRequestCreatedTemplate = new EmailTemplate(
  (params: PaymentRequestCreatedOptions) => new PaymentRequestCreated(params),
);

export const PayoutRequestApprovedTemplate = new EmailTemplate(
  (params: PayoutRequestApprovedOptions) => new PayoutRequestApproved(params),
);

export const PayoutRequestDeniedTemplate = new EmailTemplate(
  (params: PayoutRequestDeniedOptions) => new PayoutRequestDenied(params),
);

export const UserDebtNotificationTemplate = new EmailTemplate(
  (params: UserDebtNotificationOptions) => new UserDebtNotification(params),
);

export const UserDebtReminderTemplate = new EmailTemplate(
  (params: UserDebtReminderOptions) => new UserDebtReminder(params),
);

export const UserGotFinedTemplate = new EmailTemplate(
  (params: UserGotFinedOptions) => new UserGotFined(params),
);

export const UserGotInactiveAdministrativeCostTemplate = new EmailTemplate(
  (params: UserGotInactiveAdministrativeCostOptions) => new UserGotInactiveAdministrativeCost(params),
);

export const UserWillGetFinedTemplate = new EmailTemplate(
  (params: UserWillGetFinedOptions) => new UserWillGetFined(params),
);

export const WelcomeToSudososTemplate = new EmailTemplate(
  (params: WelcomeToSudososOptions) => new WelcomeToSudosos(params),
);

export const WelcomeWithResetTemplate = new EmailTemplate(
  (params: WelcomeWithResetOptions) => new WelcomeWithReset(params),
);

export const TransactionNotificationTemplate = new EmailTemplate(
  (params: TransactionNotificationOptions) => new TransactionNotification(params),
);

export const UserTypeUpdatedTemplate = new EmailTemplate(
  (params: UserTypeUpdatedOptions) => new UserTypeUpdated(params),
);

export const UserTypeUpdatedWithResetTemplate = new EmailTemplate(
  (params: UserTypeUpdatedWithResetOptions) => new UserTypeUpdatedWithReset(params),
);

export const UserNearExpirationTemplate = new EmailTemplate(
  (params: UserNearExpirationOptions) => new UserNearExpiration(params),
);

export const UserAccountExpiredTemplate = new EmailTemplate(
  (params: UserAccountExpiredOptions) => new UserAccountExpired(params),
);

