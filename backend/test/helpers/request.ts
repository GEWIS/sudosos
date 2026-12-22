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

import http from 'http';
import { request as chaiHttpRequest } from 'chai-http';
import { loopbackHost } from './network-helpers';

// chai-http starts a server for each request(app) and agent(app), and sends requests to 127.0.0.1.
// With test files running in parallel, that can reach another worker's server (see loopbackHost).
// Report the loopback address the server is bound to, so chai-http sends the request there instead.
const listenOnLoopback = (app: unknown): unknown => {
  if (typeof app !== 'function') return app;
  const server = http.createServer(app as http.RequestListener).listen(0);
  const address = server.address.bind(server);
  server.address = () => {
    const bound = address();
    return bound && typeof bound === 'object' ? { ...bound, address: loopbackHost(bound) } : bound;
  };
  return server;
};

export const request = Object.assign(
  (app: unknown) => chaiHttpRequest.execute(listenOnLoopback(app)),
  {
    agent: (app: unknown) => chaiHttpRequest.agent(listenOnLoopback(app)),
  },
);
