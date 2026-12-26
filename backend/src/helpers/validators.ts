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
 * @module helpers
 */

import { InvoiceState } from '../entity/invoices/invoice-status';
import { UserType } from '../entity/user/user';
import { Dinero } from 'dinero.js';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import { ReturnFileType } from './pdf';
import { InvalidInputError } from '../errors';

/**
 * Returns whether the value is a finite number or a canonical numeric string.
 * @param number - The value to check
 * @param canBeUndefined - Whether number is also allowed to be undefined
 */
export function isNumber(number: any, canBeUndefined?: boolean): boolean {
  if (canBeUndefined && number === undefined) return true;

  // If the object is of type number, ensure it is finite (not NaN or Infinity)
  if (typeof number === 'number') return Number.isFinite(number);
  if (typeof number !== 'string') return false;

  const p = Number(number);
  if (!Number.isFinite(p)) return false;
  // Rejects non-canonical strings such as '1e3', ' 1' or '01' that Number would otherwise accept.
  return p.toString().length === number.length;
}

/**
 * Returns whether the value is a valid date accepted by the `Date` constructor.
 * @param date - Any value that the `Date` constructor accepts
 * @param canBeUndefined - Whether date is also allowed to be undefined
 */
export function isDate(date: any, canBeUndefined?: boolean): boolean {
  if (canBeUndefined && date === undefined) return true;
  return !Number.isNaN(new Date(date).getTime());
}

/**
 * Converts the input to a string.
 * @returns The string value, or undefined if omitted or empty.
 * @throws InvalidInputError when the input is not a string.
 */
export function asString(input: any): string | undefined {
  if (input === undefined || input === '') return undefined;
  if (typeof input !== 'string') throw new InvalidInputError(`Input '${input}' is not a string.`);
  return input;
}

/**
 * Converts the input to a number.
 * @returns The parsed number, or `undefined` if no input is given.
 * @throws InvalidInputError when the input is not a valid number.
 */
export function asNumber(input: any): number | undefined {
  if (!isNumber(input, true)) throw new InvalidInputError(`Input '${input}' is not a number.`);
  return (input !== undefined ? Number(input) : undefined);
}

/**
 * Converts the input to a Dinero object.
 * @returns The parsed `Dinero` object, or `undefined` if no input is given.
 * @throws InvalidInputError when the input is not a valid number or not a safe integer.
 */
export function asDinero(input: any): Dinero | undefined {
  const parsed = asNumber(input);
  if (parsed === undefined) return undefined;
  if (!Number.isSafeInteger(parsed)) {
    throw new InvalidInputError(`Input '${input}' is not a valid integer.`);
  }
  return DineroTransformer.Instance.from(parsed);
}

/**
 * Converts the input to a boolean.
 * @returns `true` for 'true' (case-insensitive), a non-zero numeric string or a truthy non-string.
 * `undefined` if omitted, otherwise `false`.
 */
export function asBoolean(input: any): boolean | undefined {
  if (input === undefined) return undefined;
  if (typeof input === 'string') {
    return input.toLowerCase() === 'true' || !!+input;
  }
  return !!input;
}

/**
 * Converts the input to a boolean, refusing anything other than 'true' or 'false' (case-insensitive).
 * Use it where {@link asBoolean} would turn a typo into `false`.
 * @param input - The raw value.
 * @param name - Name of the parameter, for the error message.
 * @returns The boolean, or `undefined` if omitted.
 * @throws InvalidInputError when the input is not a boolean.
 */
export function asStrictBoolean(input: unknown, name: string): boolean | undefined {
  if (input === undefined) return undefined;
  if (typeof input === 'boolean') return input;
  if (typeof input === 'string') {
    const normalized = input.toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  throw new InvalidInputError(`${name} must be a boolean.`);
}

/**
 * Converts the input to a Date object.
 * @returns The parsed Date object.
 * @throws InvalidInputError when the input is not a valid date.
 */
export function asDate(input: any): Date | undefined {
  if (!isDate(input, true)) throw new InvalidInputError(`Input '${input}' is not a date.`);
  return (input ? new Date(input) : undefined);
}

/**
 * Converts the input to an `InvoiceState`.
 * @param input - The name or the (stringified) number of the state.
 * @returns The parsed `InvoiceState`, or `undefined` if the input is empty.
 * @throws InvalidInputError when the input is not a valid `InvoiceState`.
 */
export function asInvoiceState(input: any): InvoiceState | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  if (typeof input !== 'string' && typeof input !== 'number') {
    throw new InvalidInputError(`Input '${input}' is not a valid InvoiceState.`);
  }
  // InvoiceState is a numeric enum, so InvoiceState['1'] is the name 'CREATED' instead of a state.
  const state = isNumber(input) ? Number(input) : InvoiceState[input as keyof typeof InvoiceState];
  if (typeof state !== 'number' || !Object.values(InvoiceState).includes(state)) {
    throw new InvalidInputError(`Input '${input}' is not a valid InvoiceState.`);
  }
  return state;
}

/**
 * Converts the input to a list of `InvoiceState` values.
 * @param input - A single state or a list of states, each as accepted by {@link asInvoiceState}.
 * @throws InvalidInputError when the input contains an invalid or empty `InvoiceState`.
 */
export function asArrayOfInvoiceStates(input: any): InvoiceState[] | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  const states = (Array.isArray(input) ? input : [input]).map((i: any) => asInvoiceState(i));
  if (states.includes(undefined)) throw new InvalidInputError('Array contains an empty InvoiceState.');
  return states;
}

/**
 * Converts the input to a `UserType`.
 * @returns The matching `UserType`, or `undefined` if the input is `undefined` or `null`.
 * @throws InvalidInputError when the input is not a valid `UserType`.
 */
export function asUserType(input: any): UserType | undefined {
  if (input === undefined || input === null) return undefined;

  // `UserType` values are strings, so stringify other input before the lookup.
  if (typeof input !== 'string') {
    input = input.toString();
  }

  if (!Object.values(UserType).includes(input)) {
    throw new InvalidInputError(`Input '${input}' is not a valid UserType.`);
  }

  return input;
}

/**
 * Converts the input to a list of `UserType` values.
 * @param input - One value or an array of values
 * @throws InvalidInputError when an element other than `null` or `undefined` is not a valid `UserType`.
 */
export function asArrayOfUserTypes(input: any): UserType[] | undefined {
  if (!input) return undefined;
  let arr = input;
  if (!Array.isArray(input)) arr = [input];
  return arr.map((i: any) => asUserType(i));
}

/**
 * Converts the input to a list of numbers.
 * @param input - The raw array. Anything else gives `undefined`, also a single number.
 */
export function asArrayOfNumbers(input: any): number[] | undefined {
  if (!input) return undefined;
  if (!Array.isArray(input)) return undefined;
  return input.map((i) => asNumber(i));
}

/**
 * Converts the input to a list of dates.
 * @param input - One value or an array of values
 * @throws InvalidInputError when an element is an invalid or `undefined` date.
 */
export function asArrayOfDates(input: any): Date[] | undefined {
  if (!input) return undefined;
  if (!Array.isArray(input)) input = [input];
  const dates = input.map((i: any[]) => asDate(i));
  if (dates.some((d: (Date | undefined)[]) => d === undefined)) throw new InvalidInputError('Array contains invalid date');
  return dates;
}

/**
 * Converts the inputs to a from and till date. Both are required.
 * @throws InvalidInputError when a date is missing, or when `tillDate` is before or equal to `fromDate`.
 * @throws InvalidInputError when `asDate` rejects either input.
 */
export function asFromAndTillDate(fromDate: any, tillDate: any): { fromDate: Date, tillDate: Date } {
  const filters = {
    fromDate: asDate(fromDate),
    tillDate: asDate(tillDate),
  };
  if (filters.fromDate === undefined || filters.tillDate === undefined) {
    throw new InvalidInputError('fromDate and tillDate are required.');
  }
  if (filters.fromDate >= filters.tillDate) {
    throw new InvalidInputError('tillDate must be after fromDate');
  }

  return filters;
}

/**
 * Converts the input to a ReturnFileType. Defaults to PDF when no input is
 * given.
 * @returns The parsed `ReturnFileType`.
 * @throws InvalidInputError when a non-empty input is not a valid `ReturnFileType`.
 */
export function asReturnFileType(input: any): ReturnFileType {
  if (input === undefined || input === null || input === '') return ReturnFileType.PDF;
  if (typeof input !== 'string') throw new InvalidInputError(`Input '${input}' is not a valid ReturnFileType.`);
  const upper = input.toUpperCase();
  if (Object.values(ReturnFileType).includes(upper as ReturnFileType)) {
    return upper as ReturnFileType;
  }
  throw new InvalidInputError(`Input '${input}' is not a valid ReturnFileType.`);
}
