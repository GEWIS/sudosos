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
import { TemplateOptions } from './notification-types';
import { Dinero } from 'dinero.js';
import { ResetTokenInfo } from '../service/authentication-service';
import { TransactionResponse } from '../controller/response/transaction-response';

export class UserWillGetFinedOptions extends TemplateOptions {
  constructor(
    public referenceDate: Date,
    public fine: Dinero,
    public balance: Dinero,
  ) {
    super();
  }
}

export class ChangedEmailOptions extends TemplateOptions {
}

export class ChangedPinOptions extends TemplateOptions {
}

export class HelloWorldOptions extends TemplateOptions {
  constructor(
    public name: string,
  ) {
    super();
  }
}

export class InactiveAdministrativeCostNotificationOptions extends TemplateOptions {
  /**
   * @param administrativeCostValue - The configured administrative cost value.
   * @param currentUserBalance - The balance that the cost will be deducted from.
   * @param accountActive - Whether the user can still buy and top up to avoid the cost.
   */
  constructor(
    public administrativeCostValue: Dinero,
    public currentUserBalance: Dinero,
    public accountActive: boolean,
  ) {
    super();
  }
}

export class MembershipExpiryNotificationOptions extends TemplateOptions {
  constructor(
    public balance: Dinero,
  ) {
    super();
  }
}

export class WelcomeWithResetOptions extends TemplateOptions {
  constructor(
    public email: string,
    public resetTokenInfo: ResetTokenInfo,
    public url?: string,
  ) {
    super();
  }
}

export class UserTypeUpdatedWithResetOptions extends TemplateOptions {
  /**
   * @param email - The user's email address.
   * @param fromType - The old user type.
   * @param toType - The new user type.
   * @param url - Optional password reset URL.
   */
  constructor(
    public email: string,
    public fromType: string,
    public toType: string,
    public url?: string,
  ) {
    super();
  }
}

export class UserTypeUpdatedOptions extends TemplateOptions {
  /**
   * @param fromType - The old user type.
   * @param toType - The new user type.
   */
  constructor(
    public fromType: string,
    public toType: string,
  ) {
    super();
  }
}

export class UserDebtNotificationOptions extends TemplateOptions {
  /**
   * @param url - URL to resolve or pay the debt.
   * @param balance - The current debt balance.
   */
  constructor(
    public url: string,
    public balance: Dinero,
  ) {
    super();
  }
}

/**
 * Reminder that a user's balance is negative, without any mention of fines.
 */
export class UserDebtReminderOptions extends TemplateOptions {
  /**
   * @param url - URL to top up the balance.
   * @param balance - The current (negative) balance.
   */
  constructor(
    public url: string,
    public balance: Dinero,
  ) {
    super();
  }
}

export class UserGotFinedOptions extends TemplateOptions {
  /**
   * @param referenceDate - The date the fine is based on.
   * @param fine - The fine amount.
   * @param totalFine - Total accumulated fine amount.
   * @param balance - The user's balance on the reference date.
   */
  constructor(
    public referenceDate: Date,
    public fine: Dinero,
    public totalFine: Dinero,
    public balance: Dinero,
  ) {
    super();
  }
}

export class UserGotInactiveAdministrativeCostOptions extends TemplateOptions {
  /**
   * @param amount - The cost that was deducted.
   * @param currentUserBalance - The balance after the deduction.
   * @param accountActive - Whether the user can still buy and top up to avoid the next cost.
   */
  constructor(
    public amount: Dinero,
    public currentUserBalance: Dinero,
    public accountActive: boolean,
  ) {
    super();
  }
}

export class WelcomeToSudososOptions extends TemplateOptions {
  /**
   * @param url - Optional onboarding URL.
   */
  constructor(
    public url?: string,
  ) {
    super();
  }
}

// We make it a type to use Dinero itself for declarations
type DineroObject = Dinero.Dinero;

export class TransactionNotificationOptions extends TemplateOptions {
  constructor(
    public transaction: TransactionResponse,
    public balance: DineroObject,
  ) {
    super();
  }
}

export class PaymentRequestCreatedOptions extends TemplateOptions {
  /**
   * @param url - The public link where the request can be paid.
   * @param amount - The amount to pay.
   * @param expiresAt - When the request stops accepting payments.
   * @param description - What the request is for, if its creator said so.
   */
  constructor(
    public url: string,
    public amount: DineroObject,
    public expiresAt: Date,
    public description: string | null,
  ) {
    super();
  }
}

export class PayoutRequestApprovedOptions extends TemplateOptions {
  /**
   * @param amount - The amount that was taken off the balance.
   * @param accountClosed - Whether the approval also closed the account of the requester.
   */
  constructor(
    public amount: DineroObject,
    public accountClosed: boolean,
  ) {
    super();
  }
}

export class PayoutRequestDeniedOptions extends TemplateOptions {
}

export class UserNearExpirationOptions extends TemplateOptions {
  constructor(
    public expiryDate: Date,
  ) {
    super();
  }
}

export class UserAccountExpiredOptions extends TemplateOptions {
  constructor(
    public expiryDate: Date,
  ) {
    super();
  }
}
