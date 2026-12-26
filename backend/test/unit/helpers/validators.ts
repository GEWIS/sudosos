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

import { asArrayOfInvoiceStates, asArrayOfUserTypes, asFromAndTillDate, asInvoiceState, asNumber, asReturnFileType, asString, asUserType, isNumber } from '../../../src/helpers/validators';
import { ReturnFileType } from '../../../src/helpers/pdf';
import { expect } from 'chai';
import { UserType } from '../../../src/entity/user/user';
import { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import { InvalidInputError } from '../../../src/errors';

describe('Validators', (): void => {
  describe('isNumber / asNumber', (): void => {
    it('should reject non-finite numbers such as Infinity and NaN', () => {
      expect(isNumber('Infinity')).to.be.false;
      expect(isNumber('-Infinity')).to.be.false;
      expect(isNumber(Infinity)).to.be.false;
      expect(isNumber(-Infinity)).to.be.false;
      expect(isNumber(NaN)).to.be.false;
      expect(() => asNumber('Infinity')).to.throw(InvalidInputError);
      expect(() => asNumber('-Infinity')).to.throw(InvalidInputError);
    });
  });
  describe('asString', (): void => {
    it('should return undefined when omitted or empty', () => {
      expect(asString(undefined)).to.be.undefined;
      expect(asString('')).to.be.undefined;
    });
    it('should return string inputs as-is', () => {
      expect(asString('Beer')).to.equal('Beer');
    });
    it('should throw InvalidInputError for non-string inputs', () => {
      expect(() => asString(['a', 'b'])).to.throw(InvalidInputError);
      expect(() => asString(123)).to.throw(InvalidInputError);
      expect(() => asString({ a: '1' })).to.throw(InvalidInputError);
    });
  });
  describe('asUserType', (): void => {
    it('should accept string inputs', async () => {
      const valid = asUserType('MEMBER');
      expect(valid).to.not.be.undefined;
      expect(valid).to.equal(UserType.MEMBER);
    });
    it('should throw erorr if number', () => {
      expect(() => asUserType(1)).to.throw();
    });
    it('should throw error for bad input', async () => {
      expect(() => asUserType('TEST')).to.throw();
      expect(() => asUserType(-1)).to.throw();
    });
  });
  describe('asArrayOfUserTypes', (): void => {
    it('should accept string input', () => {
      const valid = asArrayOfUserTypes('MEMBER');
      expect(valid).to.not.be.undefined;
      expect(valid).to.deep.equalInAnyOrder([UserType.MEMBER]);
    });
    it('should accept string inputs', () => {
      const valid = asArrayOfUserTypes(['MEMBER', 'LOCAL_ADMIN']);
      expect(valid).to.not.be.undefined;
      expect(valid).to.deep.equalInAnyOrder([UserType.MEMBER, UserType.LOCAL_ADMIN]);
    });
    it('should throw if number input', () => {
      expect(() => asArrayOfUserTypes(1)).to.throw();
    });
    it('should throw if multiple number inputs', () => {
      expect(() => asArrayOfUserTypes([1, 2])).to.throw();
    });
    it('should throw if combination of string and number inputs', () => {
      expect(() => asArrayOfUserTypes([1, UserType.MEMBER])).to.throw();
    });
    it('should throw if invalid userType', () => {
      expect(() => asArrayOfUserTypes('TEST')).to.throw();
    });
    it('should throw if one invalid userType', () => {
      expect(() => asArrayOfUserTypes([UserType.MEMBER, 'TEST'])).to.throw();
    });
  });
  describe('asInvoiceState', (): void => {
    it('should accept names and numbers', () => {
      expect(asInvoiceState('PAID')).to.equal(InvoiceState.PAID);
      expect(asInvoiceState('3')).to.equal(InvoiceState.PAID);
      expect(asInvoiceState(InvoiceState.PAID)).to.equal(InvoiceState.PAID);
      expect(asInvoiceState(undefined)).to.be.undefined;
    });
    it('should throw InvalidInputError for anything else', () => {
      ['paid', '0', 0, false, '5', 5, 'toString', ['1'], {}].forEach((input) => {
        expect(() => asInvoiceState(input), `${String(input)}`).to.throw(InvalidInputError);
      });
    });
  });
  describe('asArrayOfInvoiceStates', (): void => {
    it('should accept a single state and a list of states', () => {
      expect(asArrayOfInvoiceStates('SENT')).to.deep.equal([InvoiceState.SENT]);
      expect(asArrayOfInvoiceStates(['CREATED', '2'])).to.deep.equal([InvoiceState.CREATED, InvoiceState.SENT]);
      expect(asArrayOfInvoiceStates(undefined)).to.be.undefined;
    });
    it('should throw InvalidInputError when any state is invalid or empty', () => {
      expect(() => asArrayOfInvoiceStates(['SENT', 'UNKNOWN'])).to.throw(InvalidInputError);
      expect(() => asArrayOfInvoiceStates(['SENT', ''])).to.throw(InvalidInputError);
    });
  });
  describe('asReturnFileType', (): void => {
    it('should default to PDF when no input is given', () => {
      expect(asReturnFileType(undefined)).to.equal(ReturnFileType.PDF);
      expect(asReturnFileType('')).to.equal(ReturnFileType.PDF);
    });
    it('should accept file types case-insensitively', () => {
      expect(asReturnFileType('pdf')).to.equal(ReturnFileType.PDF);
      expect(asReturnFileType('HTML')).to.equal(ReturnFileType.HTML);
    });
    it('should throw for invalid input', () => {
      expect(() => asReturnFileType('DOCX')).to.throw(InvalidInputError);
      expect(() => asReturnFileType('TEX')).to.throw(InvalidInputError);
      expect(() => asReturnFileType(1)).to.throw(InvalidInputError);
      expect(() => asReturnFileType(['PDF'])).to.throw(InvalidInputError);
    });
  });
  describe('asFromAndTillDate', (): void => {
    it('should parse a valid date range', () => {
      const from = '2026-01-01T00:00:00.000Z';
      const till = '2026-02-01T00:00:00.000Z';
      const result = asFromAndTillDate(from, till);
      expect(result.fromDate).to.deep.equal(new Date(from));
      expect(result.tillDate).to.deep.equal(new Date(till));
    });
    it('should throw InvalidInputError when either date is missing', () => {
      const date = '2026-01-01T00:00:00.000Z';
      expect(() => asFromAndTillDate(undefined, undefined)).to.throw(InvalidInputError, 'fromDate and tillDate are required.');
      expect(() => asFromAndTillDate(date, undefined)).to.throw(InvalidInputError, 'fromDate and tillDate are required.');
      expect(() => asFromAndTillDate(undefined, date)).to.throw(InvalidInputError, 'fromDate and tillDate are required.');
    });
    it('should throw InvalidInputError when tillDate is not after fromDate', () => {
      const date = '2026-01-01T00:00:00.000Z';
      expect(() => asFromAndTillDate(date, date)).to.throw(InvalidInputError);
      expect(() => asFromAndTillDate('2026-02-01T00:00:00.000Z', date)).to.throw(InvalidInputError);
    });
  });
});
