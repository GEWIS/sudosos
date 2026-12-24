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
 * @module internal/helpers
 */

import { Request } from 'express';
import { isIPv4, isIPv6 } from 'node:net';
import Config from '../config';

function expandGroups(part: string): string[] {
  if (part === '') return [];
  const groups = part.split(':');
  const last = groups[groups.length - 1];
  if (!isIPv4(last)) return groups;

  const octets = last.split('.').map((octet) => parseInt(octet, 10));
  const high = (octets[0] * 256 + octets[1]).toString(16);
  const low = (octets[2] * 256 + octets[3]).toString(16);
  return [...groups.slice(0, -1), high, low];
}

/**
 * Returns the /64 network of an IPv6 address, written the same way for every notation of it.
 */
function networkOf(address: string): string {
  const [head, tail] = address.split('%')[0].split('::');
  const before = expandGroups(head);
  const after = tail == null ? [] : expandGroups(tail);
  const zeros = new Array<string>(Math.max(0, 8 - before.length - after.length)).fill('0');
  const network = [...before, ...zeros, ...after].slice(0, 4);
  return `${network.map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

/**
 * Returns the key that per-address limits count on, or `undefined` when the address of the
 * caller is not known and the limit must be skipped. Behind the ingress that is the case until
 * `TRUST_PROXY_HOPS` is set: every caller then has the address of the ingress, so one of them
 * could lock out everyone.
 *
 * IPv6 callers count per /64 network, because one client can use every address in it.
 */
export function limitableAddress(req: Request): string | undefined {
  const { isProduction, trustProxyHops } = Config.get().app;
  if (isProduction && trustProxyHops == null) return undefined;

  const address = req.ip?.replace(/^::ffff:(?=\d+\.)/i, '');
  if (address == null) return undefined;
  if (isIPv4(address)) return address;
  return isIPv6(address) ? networkOf(address) : undefined;
}
