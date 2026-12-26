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

import { EntityManager } from 'typeorm';
import { Client } from 'ldapts';
import log4js, { Logger } from 'log4js';
import User from '../entity/user/user';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import Config from '../config';
import { applyConfiguredLogLevel } from './logging';

/**
 * Wrapper for the LDAP environment variables.
 */
export function getLDAPSettings() {
  const config = Config.get();
  return {
    url: config.ldap.serverUrl,
    reader: config.ldap.bindUser,
    readerPassword: config.ldap.bindPassword,
    base: config.ldap.base,
    userFilter: config.ldap.userFilter,
  };
}

export interface LDAPResponse {
  objectGUID: Buffer,
  whenChanged: string,
}

export interface LDAPGroup extends LDAPResponse {
  displayName: string,
  dn: string,
  cn: string,
}

export interface LDAPUser {
  dn: string,
  whenChanged: string,
  memberOfFlattened: string[],
  givenName: string,
  sn: string,
  objectGUID: Buffer,
  mail: string,
  displayName: string,
  mNumber: number | undefined;
}

/**
 * Binds an AD user response to an existing User so the AD user can authenticate
 * as that user.
 * @param manager - Transaction manager.
 * @param ADUser - The AD user to bind.
 * @param user - The User to bind to.
 */
export async function bindUser(manager: EntityManager,
  ADUser: { objectGUID: Buffer }, user: User): Promise<LDAPAuthenticator> {
  return manager.save(LDAPAuthenticator, {
    user: user,
    UUID: ADUser.objectGUID,
  });
}

/**
 * Creates an LDAP client bound as the configured reader, or returns `undefined`
 * when LDAP is disabled or the reader bind fails.
 */
export async function getLDAPConnection(timeout?: number): Promise<Client | undefined> {
  const logger: Logger = log4js.getLogger('LDAPConnection');
  applyConfiguredLogLevel(logger);

  if (!Config.get().ldap.enabled) {
    logger.trace('ldap.disabled');
    return undefined;
  }

  const ldapSettings = getLDAPSettings();

  const client = new Client({
    url: ldapSettings.url,
    ...(timeout && { timeout, connectTimeout: timeout }),
  });

  try {
    await client.bind(ldapSettings.reader, ldapSettings.readerPassword);
  } catch {
    logger.error('ldap.bind_reader.failed');
    // A rejected bind leaves the socket open.
    await client.unbind();
    return undefined;
  }

  return client;
}

export interface LDAPResult {
  dn: string,
  whenChanged: string,
  memberOfFlattened: string[],
  givenName: string,
  sn: string,
  objectGUID: Buffer,
  mail: string,
  displayName: string,
  employeeNumber: number | undefined;
}

/**
 * Maps an LDAP result to a user, renaming `employeeNumber` to `mNumber`.
 * @param ldapResult - Search result to map
 */
export function userFromLDAP(ldapResult: LDAPResult): LDAPUser {
  const {
    dn, memberOfFlattened, givenName, sn, displayName,
    objectGUID, mail, employeeNumber, whenChanged,
  } = ldapResult;
  return {
    whenChanged,
    dn,
    memberOfFlattened,
    givenName,
    sn,
    objectGUID,
    mail,
    displayName,
    mNumber: employeeNumber,
  };
}
