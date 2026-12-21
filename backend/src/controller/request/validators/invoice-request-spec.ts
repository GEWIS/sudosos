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
 * This is the module page of the invoice-request-spec.
 *
 * @module internal/spec/invoice-request-spec
 */

import {
  CreateInvoiceRequest, UpdateInvoiceParams,
} from '../invoice-request';
import { UpdateInvoiceUserRequest } from '../user-request';
import {
  Specification,
  toFail,
  toPass,
  ValidationError,
} from '../../../helpers/specification-validation';
import { maxLength } from './string-spec';
import { getLatestStatus } from '../../../helpers/latest-status';
import { validOrUndefinedDate } from './duration-spec';
import { userMustExist } from './general-validators';
import {
  INVALID_INVOICE_AMOUNT,
  INVALID_INVOICE_STATE_TRANSITION,
  INVALID_INVOICE_USER_TYPE,
  INVALID_TRANSACTION_IDS,
  INVALID_TRANSACTION_OWNER,
  INVALID_USER_ID,
  INVOICE_IS_DELETED, INVOICE_IS_PAID, NO_TRANSACTION_IDS, NULL_VALUE,
  REQUIRED_VALUE,
  SAME_INVOICE_STATE, SUBTRANSACTION_ALREADY_INVOICED,
  TRANSACTION_PAID_BY_TERMINAL,
  ZERO_LENGTH_STRING,
} from './validation-errors';
import { InvoiceState } from '../../../entity/invoices/invoice-status';
import InvoiceService, { INVOICABLE_USER_TYPES } from '../../../service/invoice-service';
import TransactionService from '../../../service/transaction-service';
import UserService from '../../../service/user-service';

/**
 * Checks whether the recipient can be invoiced.
 */
async function validInvoiceRecipient(p: number) {
  if (typeof p !== 'number' || Number.isNaN(p)) return toFail(INVALID_USER_ID());
  const user = await new UserService().getSingleUser(p);
  if (!user) return toFail(INVALID_USER_ID());
  if (!INVOICABLE_USER_TYPES.includes(user.type)) return toFail(INVALID_INVOICE_USER_TYPE());
  return toPass(p);
}

/**
 * Checks whether all the transactions exist, belong to the debtor, are not
 * already invoiced or paid by terminal, and match the requested amount.
 */
async function validTransactionIds<T extends CreateInvoiceRequest>(p: T) {
  if (!Array.isArray(p.transactionIDs) || p.transactionIDs.length === 0) {
    return toFail(NO_TRANSACTION_IDS());
  }

  const transactionService = new TransactionService();
  const transactions = await transactionService.getTransactionsForInvoiceValidation(p.transactionIDs);
  const notOwnedByUser = transactions.filter((t) => t.from.id !== p.forId);
  if (notOwnedByUser.length !== 0) return toFail(INVALID_TRANSACTION_OWNER());
  if (transactions.length !== p.transactionIDs.length) return toFail(INVALID_TRANSACTION_IDS());

  const alreadyInvoiced: number[] = [];
  transactions.forEach((t) => {
    t.subTransactions.forEach((tSub) => {
      tSub.subTransactionRows.forEach((tSubRow) => {
        if (tSubRow.invoice != null) alreadyInvoiced.push(tSubRow.id);
      });
    });
  });
  if (alreadyInvoiced.length !== 0) return toFail(SUBTRANSACTION_ALREADY_INVOICED(alreadyInvoiced));

  const paidByTerminal = await transactionService.getTransactionsPaidByTerminal(p.transactionIDs);
  if (paidByTerminal.size !== 0) {
    return toFail(TRANSACTION_PAID_BY_TERMINAL([...paidByTerminal]));
  }

  const total = InvoiceService.calculateTransactionsTotal(transactions);
  if (!InvoiceService.amountMatchesTotal(p.amount, total)) return toFail(INVALID_INVOICE_AMOUNT());

  return toPass(p);
}

/**
 * Validates that the Invoice exists, that the update changes its state forward when it sets one,
 * and that the Invoice is not PAID or DELETED.
 * @param p
 */
async function existsAndUpdatable<T extends UpdateInvoiceParams>(p: T) {
  const base = await new InvoiceService().getSingleInvoice(p.invoiceId);

  // A missing invoice is answered as a 404 by the controller.
  if (!base) return toPass(p);
  const { state: current } = getLatestStatus(base.invoiceStatus);
  if (p.state && current === p.state) {
    return toFail(SAME_INVOICE_STATE());
  }
  if (current === InvoiceState.DELETED) {
    return toFail(INVOICE_IS_DELETED());
  }
  if (current === InvoiceState.PAID) {
    return toFail(INVOICE_IS_PAID());
  }
  if (p.state && p.state < current) {
    return toFail(INVALID_INVOICE_STATE_TRANSITION());
  }

  return toPass(p);
}

/**
 * Validates that the user exists, but only if the value is provided.
 * Skips validation when the field is undefined (the handler will default it from the token).
 */
const userMustExistIfProvided = async (p: number | undefined) => {
  if (p === undefined || p === null) return toPass(p);
  return userMustExist(p);
};

const notNull = (p: string) => {
  if (p === null) return toFail(NULL_VALUE());
  return toPass(p);
};

const notBlank = (p: string) => {
  if (typeof p === 'string' && p.trim() === '') return toFail(ZERO_LENGTH_STRING());
  return toPass(p);
};

const notUndefined = (p: string) => {
  if (p === undefined) return toFail(REQUIRED_VALUE());
  return toPass(p);
};

/**
 * Specification for an optional update of a non-empty varchar(255) column.
 */
function requiredColumnSpec(): Specification<string, ValidationError> {
  return [notNull, notBlank, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Specification for an optional update of a nullable varchar(255) column.
 */
function nullableColumnSpec(): Specification<string, ValidationError> {
  return [notNull, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Specification for a required, non-empty NOT NULL varchar(255) column.
 */
function requiredNonEmptyColumnSpec(): Specification<string, ValidationError> {
  return [notNull, notBlank, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Specification for a required non-empty varchar(255) column on create.
 */
function requiredCreateColumnSpec(): Specification<string, ValidationError> {
  return [notUndefined, notNull, notBlank, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Specification for an UpdateInvoiceParams.
 * Registered with the async validator middleware using a buildTarget that
 * merges route params (invoiceId) and token defaults (byId) into the
 * validation target.
 */
export function updateInvoiceRequestSpec(): Specification<UpdateInvoiceParams, ValidationError> {
  return [
    [[userMustExistIfProvided], 'byId', new ValidationError('byId:')],
    [requiredColumnSpec(), 'addressee', new ValidationError('addressee:')],
    [requiredColumnSpec(), 'street', new ValidationError('street:')],
    [requiredColumnSpec(), 'postalCode', new ValidationError('postalCode:')],
    [requiredColumnSpec(), 'city', new ValidationError('city:')],
    [requiredColumnSpec(), 'country', new ValidationError('country:')],
    [requiredColumnSpec(), 'reference', new ValidationError('reference:')],
    [nullableColumnSpec(), 'attention', new ValidationError('attention:')],
    [nullableColumnSpec(), 'description', new ValidationError('description:')],
    [[notNull, validOrUndefinedDate], 'date', new ValidationError('date:')],
    existsAndUpdatable,
  ];
}

/**
 * Specification for a CreateInvoiceRequest.
 * Registered with the async validator middleware; runs against the body with
 * the recipient's invoice defaults merged in. byId is validated only if
 * provided (the handler defaults it from the token).
 */
export function createInvoiceRequestSpec(): Specification<CreateInvoiceRequest, ValidationError> {
  return [
    [[validInvoiceRecipient], 'forId', new ValidationError('forId:')],
    [[userMustExistIfProvided], 'byId', new ValidationError('byId:')],
    [requiredCreateColumnSpec(), 'addressee', new ValidationError('addressee:')],
    [requiredCreateColumnSpec(), 'street', new ValidationError('street:')],
    [requiredCreateColumnSpec(), 'postalCode', new ValidationError('postalCode:')],
    [requiredCreateColumnSpec(), 'city', new ValidationError('city:')],
    [requiredCreateColumnSpec(), 'country', new ValidationError('country:')],
    [requiredCreateColumnSpec(), 'reference', new ValidationError('reference:')],
    [requiredCreateColumnSpec(), 'description', new ValidationError('description:')],
    [nullableColumnSpec(), 'attention', new ValidationError('attention:')],
    [[notNull, validOrUndefinedDate], 'date', new ValidationError('date:')],
    validTransactionIds,
  ];
}

/**
 * Specification for an UpdateInvoiceUserRequest.
 * Registered with the async validator middleware; validates the billing address
 * defaults against the non-empty varchar(255) columns of InvoiceUser.
 */
export function updateInvoiceUserRequestSpec(): Specification<UpdateInvoiceUserRequest, ValidationError> {
  return [
    [requiredNonEmptyColumnSpec(), 'street', new ValidationError('street:')],
    [requiredNonEmptyColumnSpec(), 'postalCode', new ValidationError('postalCode:')],
    [requiredNonEmptyColumnSpec(), 'city', new ValidationError('city:')],
    [requiredNonEmptyColumnSpec(), 'country', new ValidationError('country:')],
  ];
}
