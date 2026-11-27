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

import { FindOptionsRelations, In } from 'typeorm';
import {
  BaseInvoice, CreateInvoiceParams, UpdateInvoiceParams,
} from '../invoice-request';
import {
  Specification,
  toFail,
  toPass,
  ValidationError,
} from '../../../helpers/specification-validation';
import Transaction from '../../../entity/transactions/transaction';
import stringSpec, { maxLength } from './string-spec';
import { validOrUndefinedDate } from './duration-spec';
import { userMustExist } from './general-validators';
import {
  INVALID_INVOICE_ID,
  INVALID_TRANSACTION_IDS,
  INVALID_TRANSACTION_OWNER,
  INVOICE_IS_DELETED, INVOICE_IS_PAID, NO_TRANSACTION_IDS, NULL_VALUE,
  SAME_INVOICE_STATE, SUBTRANSACTION_ALREADY_INVOICED, UNCONVERTED_TAB_USER,
} from './validation-errors';
import { InvoiceState } from '../../../entity/invoices/invoice-status';
import Invoice from '../../../entity/invoices/invoice';
import InvoiceService from '../../../service/invoice-service';
import User, { UserType } from '../../../entity/user/user';
import UserService from '../../../service/user-service';

/**
 * Checks whether all the transactions exists and are credited to the debtor or sold in case of credit Invoice.
 */
async function validTransactionIds<T extends BaseInvoice>(p: T) {
  if (p.transactionIDs.length === 0) return toFail(NO_TRANSACTION_IDS());

  const relations: FindOptionsRelations<Transaction> = {
    from: true,
    subTransactions: {
      subTransactionRows: {
        invoice: true,
      },
      to: true,
    },
  };
  const transactions = await Transaction.find({ where: { id: In(p.transactionIDs) },
    relations });
  let notOwnedByUser = [];
  notOwnedByUser.push(...transactions.filter((t) => t.from.id !== p.forId));
  if (notOwnedByUser.length !== 0) return toFail(INVALID_TRANSACTION_OWNER());
  if (transactions.length !== p.transactionIDs.length) return toFail(INVALID_TRANSACTION_IDS());

  const alreadyInvoiced: number[] = [];
  transactions.forEach((t) => {
    t.subTransactions.forEach((tSub) => {
      tSub.subTransactionRows.forEach((tSubRow) => {
        if (tSubRow.invoice !== null) alreadyInvoiced.push(tSubRow.id);
      });
    });
  });
  if (alreadyInvoiced.length !== 0) return toFail(SUBTRANSACTION_ALREADY_INVOICED(alreadyInvoiced));
  return toPass(p);
}

/**
 * Validates that the Invoice exists, that the update changes its state (if it sets one),
 * and that the Invoice is not PAID or DELETED.
 * @param p
 */
async function existsAndUpdatable<T extends UpdateInvoiceParams>(p: T) {
  const base: Invoice = await Invoice.findOne({ where: { id: p.invoiceId }, relations: {
    invoiceStatus: true,
  } });

  if (!base) return toFail(INVALID_INVOICE_ID());
  const { state: current } = InvoiceService.getLatestInvoiceStatus(base.invoiceStatus);
  if (p.state && current === p.state) {
    return toFail(SAME_INVOICE_STATE());
  }
  if (current === InvoiceState.DELETED) {
    return toFail(INVOICE_IS_DELETED());
  }
  if (current === InvoiceState.PAID) {
    return toFail(INVOICE_IS_PAID());
  }

  return toPass(p);
}

/**
 * Refuses the user of a tab that was not converted to an invoice account.
 * Crediting it directly would skip the tab's lock and status checks: an
 * invoice for a tab that is being paid on a card reader would make the group
 * pay twice. Converting the tab first makes its user an `INVOICE` user.
 */
const notTabUser = async (p: number) => {
  const user = await User.findOne(UserService.getOptions({ id: p, allowDeleted: true }));
  if (user?.type === UserType.TAB) return toFail(UNCONVERTED_TAB_USER());
  return toPass(p);
};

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

/**
 * Specification for an optional update of a NOT NULL varchar(255) column.
 */
function requiredColumnSpec(): Specification<string, ValidationError> {
  return [notNull, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Specification for an InvoiceRequest
 */
function baseInvoiceRequestSpec<T extends BaseInvoice>(): Specification<T, ValidationError> {
  return [
    [[userMustExist, notTabUser], 'forId', new ValidationError('forId:')],
    validTransactionIds,
  ];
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
    [[maxLength(255)], 'attention', new ValidationError('attention:')],
    [[...stringSpec(), maxLength(255)], 'description', new ValidationError('description:')],
    [[validOrUndefinedDate], 'date', new ValidationError('date:')],
    existsAndUpdatable,
  ];
}

/**
 * Specification for a CreateInvoiceRequest.
 * Registered with the async validator middleware; runs against req.body before
 * the handler. byId is validated only if provided (the handler defaults it
 * from the token).
 */
export function createInvoiceRequestSpec(): Specification<CreateInvoiceParams, ValidationError> {
  return [
    ...baseInvoiceRequestSpec<CreateInvoiceParams>(),
    [[userMustExistIfProvided], 'byId', new ValidationError('byId:')],
    [stringSpec(), 'street', new ValidationError('street:')],
    [stringSpec(), 'postalCode', new ValidationError('postalCode:')],
    [stringSpec(), 'city', new ValidationError('city:')],
    [stringSpec(), 'country', new ValidationError('country:')],
    [stringSpec(), 'reference', new ValidationError('reference:')],
    [stringSpec(), 'description', new ValidationError('description:')],
  ];
}
