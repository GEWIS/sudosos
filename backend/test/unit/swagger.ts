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

import chai from 'chai';

import createApp, { Application } from '../../src';

const { expect, request } = chai;

describe('Swagger', (): void => {
  let ctx: {
    app: Application,
  };

  beforeAll(async () => {
    process.env.ENABLE_LDAP = undefined;
    ctx = {
      app: await createApp(),
    };
  });

  afterAll(async () => {
    await ctx.app.stop();
    // Verify webSocketService was closed
    expect(ctx.app.webSocketService).to.not.be.undefined;
    expect(ctx.app.webSocketService.server.listening).to.be.false;
  });

  it('should serve JSON spec', async (): Promise<void> => {
    const res = await request(ctx.app.app)
      .get('/api-docs.json');
    expect(res).to.be.json;
  });

  it('should serve HTML interface', async (): Promise<void> => {
    const res = await request(ctx.app.app)
      .get('/api-docs/');
    expect(res).to.be.html;
  });

  it('should document every operation with a unique id and only existing schemas', async (): Promise<void> => {
    const { body: specification } = await request(ctx.app.app)
      .get('/api-docs.json');

    const operationIds = Object.values<Record<string, { operationId: string }>>(specification.paths)
      .flatMap((methods) => Object.values(methods).map(({ operationId }) => operationId));
    expect(operationIds).to.not.be.empty;
    expect(new Set(operationIds).size).to.equal(operationIds.length);

    const references = JSON.stringify(specification).match(/#\/components\/schemas\/\w+/g);
    const schemas = Object.keys(specification.components.schemas);
    expect(schemas).to.include.members(references.map((reference) => reference.split('/').pop()));
  });
});
