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

import type { AddressInfo } from 'net';

/**
 * Returns the host to use for a request to a local test server, for use in a URL.
 *
 * A server started with `listen(port)` binds to all interfaces, which is `::` (IPv6)
 * on most machines. Sending its requests to 127.0.0.1 is not safe when test files run
 * in parallel: on macOS another process can hold the same port on 127.0.0.1, and the
 * request then reaches that process. The loopback address of the family the server is
 * bound to always reaches this server.
 *
 * @param address - The address the server is bound to, from `server.address()`.
 */
export function loopbackHost(address: AddressInfo): string {
  if (address.address === '::') return '[::1]';
  if (address.address === '0.0.0.0') return '127.0.0.1';
  return address.family === 'IPv6' ? `[${address.address}]` : address.address;
}
