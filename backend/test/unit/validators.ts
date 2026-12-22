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

import { expect } from 'chai';
import { BaseTransactionResponse } from '../../src/controller/response/transaction-response';
import { BaseUserResponse, UserResponse } from '../../src/controller/response/user-response';
import { BasePointOfSaleResponse } from '../../src/controller/response/point-of-sale-response';
import { validateSchema } from '../helpers/schema-helpers';

export function verifyBaseUserResponse(
  userResponse: BaseUserResponse,
): void {
  const validation = validateSchema(BaseUserResponse, userResponse, { allowBlank: true, allowExtraProperties: true });
  expect(validation.valid).to.be.true;
  expect(userResponse.id).to.be.at.least(0);
  expect(userResponse.firstName).to.be.not.empty;
  expect(userResponse.lastName).to.be.not.undefined;
  expect(userResponse.lastName).to.be.not.null;
  expect(userResponse.nickname).to.satisfy((nick: string) => nick == null || nick.length >= 1);
}

export function verifyUserResponse(
  userResponse: UserResponse, canBeDeleted?: boolean,
): void {
  const validation = validateSchema(UserResponse, userResponse, { allowBlank: true, allowExtraProperties: true });
  expect(validation.valid).to.be.true;
  expect(userResponse.id).to.be.at.least(0);
  expect(userResponse.firstName).to.be.not.empty;
  expect(userResponse.lastName).to.be.not.undefined;
  expect(userResponse.lastName).to.be.not.null;
  expect(userResponse.nickname).to.satisfy((nick: string) => nick == null || nick.length >= 1);
  expect(userResponse.active).to.not.be.null;
  if (canBeDeleted) {
    expect(userResponse.deleted).to.be.a('boolean');
  } else {
    expect(userResponse.deleted).to.be.false;
  }
}

export function verifyBasePOSResponse(
  posResponse: BasePointOfSaleResponse,
): void {
  const validation = validateSchema(BasePointOfSaleResponse, posResponse);
  expect(validation.valid).to.be.true;

  expect(posResponse.id).to.be.at.least(0);
  expect(posResponse.name).to.be.not.empty;
}

export function verifyBaseTransactionEntity(
  baseTransaction: BaseTransactionResponse,
): void {
  const validation = validateSchema(BaseTransactionResponse, baseTransaction, { allowBlank: true });
  expect(validation.valid).to.be.true;

  expect(baseTransaction.id).to.be.greaterThan(-1);
  expect(baseTransaction.value.amount).to.be.at.least(0);
  expect(baseTransaction.createdAt).to.be.not.undefined;
  expect(baseTransaction.createdAt).to.be.not.null;
  verifyBaseUserResponse(baseTransaction.from);
  verifyBaseUserResponse(baseTransaction.createdBy);
  verifyBasePOSResponse(baseTransaction.pointOfSale);
}
