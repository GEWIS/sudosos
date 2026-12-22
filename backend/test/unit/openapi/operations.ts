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
import express from 'express';
import sinon from 'sinon';
import createApp, { Application } from '../../../src';
import BaseController from '../../../src/controller/base-controller';
import { BodyValidator, Method } from '../../../src/controller/policy';
import { operations } from '../../../src/openapi/operation';

/**
 * A route is written down twice: `getPolicy()` serves it and `@Operation` documents it.
 * These tests fail when the two disagree.
 */
describe('Documented operations', () => {
  const STRIPE_KEYS = ['STRIPE_PUBLIC_KEY', 'STRIPE_PRIVATE_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_RETURN_URL'];

  let app: Application;
  let environment: Record<string, string | undefined>;
  // The body validator of every route that the application serves, by `METHOD /path`.
  const served = new Map<string, BodyValidator | undefined>();
  const documented = new Map(operations.map((doc) => [`${doc.method.toUpperCase()} ${doc.path}`, doc]));

  beforeAll(async () => {
    environment = Object.fromEntries(['NODE_ENV', ...STRIPE_KEYS].map((key) => [key, process.env[key]]));
    // Some controllers are only mounted in development or with Stripe, but are always documented.
    process.env.NODE_ENV = 'development';
    STRIPE_KEYS.forEach((key) => { process.env[key] ??= 'test'; });

    const getRouter = sinon.spy(BaseController.prototype, 'getRouter');
    const use = sinon.spy(express.application, 'use');
    app = await createApp();

    getRouter.getCalls().forEach(({ thisValue: controller, returnValue: router }) => {
      const mount = use.getCalls().find(({ args }) => (args as unknown[]).includes(router)).args[0] as unknown as string;
      Object.entries((controller as BaseController).getPolicy()).forEach(([route, methods]) => {
        const path = `${mount}${route}`
          .replace(/^\/v1/, '')
          .replace(/\([^)]*\)/g, '')
          .replace(/:(\w+)/g, '{$1}')
          .replace(/(?<=.)\/$/, '');
        (Object.keys(methods) as Method[]).forEach((method) => {
          served.set(`${method} ${path}`, methods[method].body);
        });
      });
    });
  });

  afterAll(async () => {
    sinon.restore();
    await app.stop();
    Object.entries(environment).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  });

  it('should document every route that is served', () => {
    expect([...served.keys()].filter((route) => !documented.has(route))).to.deep.equal([]);
  });

  it('should serve every route that is documented', () => {
    expect([...documented.keys()].filter((route) => !served.has(route))).to.deep.equal([]);
  });

  it('should validate the body with the documented schema', () => {
    const different = [...documented].filter(([route, { body }]) => {
      // Uploads are parsed by express-fileupload, and validated by the handler.
      if (body?.contentType === 'multipart/form-data') return false;
      return served.get(route)?.schema !== body?.schema;
    });
    expect(different.map(([route]) => route)).to.deep.equal([]);
  });

  it('should accept an empty body exactly when it is documented as optional', () => {
    const different = [...documented].filter(([route, { body }]) => (
      (served.get(route)?.allowBlank ?? false) !== (body?.required === false)));
    expect(different.map(([route]) => route)).to.deep.equal([]);
  });
});
