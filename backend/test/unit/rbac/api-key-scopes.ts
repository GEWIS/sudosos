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
import { API_KEY_SCOPES } from '../../../src/rbac/api-key-scopes';
import { PERMISSION_VOCABULARY } from '../../../src/rbac/permission-vocabulary';

/**
 * Every permission an API key can never have. A new permission fails the test below until it is
 * added here or to `src/rbac/api-key-scopes.ts`, so that someone decides about it.
 */
const WITHHELD: Record<string, string[]> = {
  // Give or take away access, which would outlive the key.
  ApiKey: ['create', 'delete', 'get', 'update'],
  Authenticator: ['delete', 'update'],
  Permission: ['create', 'delete'],
  PointOfSale: ['create', 'delete', 'update'],
  Role: ['create', 'delete', 'update'],
  Roles: ['create', 'delete'],
  User: ['acceptToS', 'authenticate', 'create', 'delete', 'update'],
  // Belong to whoever is signed in.
  StripeDeposit: ['create'],
  TerminalPayment: ['create'],
  Transaction: ['create'],
  // Only exists in development.
  SimpleFile: ['create', 'delete', 'get'],
};

describe('API key scopes', () => {
  it('should offer or withhold every permission on purpose', () => {
    const offered = API_KEY_SCOPES.map(({ entity, action }) => `${entity}:${action}`);
    const withheld = Object.entries(WITHHELD).flatMap(([entity, actions]) => actions.map((a) => `${entity}:${a}`));

    expect([...offered, ...withheld]).to.have.members(PERMISSION_VOCABULARY.map((e) => `${e.entity}:${e.action}`));
  });

  it('should never offer all fields of a user', () => {
    const scope = API_KEY_SCOPES.find((s) => s.entity === 'User');
    expect(scope).to.deep.include({
      action: 'get', attributes: ['id', 'firstName', 'lastName'], optionalAttributes: ['email'],
    });
  });
});
