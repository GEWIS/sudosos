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

import { EventEmitter } from 'events';
import { expect } from 'chai';
import sinon from 'sinon';
import log4js from 'log4js';
import {
  registerShutdownHandlers,
  SHUTDOWN_TIMEOUT_MS,
  ShutdownProcess,
} from '../../../src/helpers/graceful-shutdown';

describe('registerShutdownHandlers', () => {
  let proc: EventEmitter & { exit: sinon.SinonStub };
  const logger = log4js.getLogger('graceful-shutdown-test');

  beforeEach(() => {
    proc = Object.assign(new EventEmitter(), { exit: sinon.stub() });
  });

  afterEach(() => {
    sinon.restore();
  });

  const register = (stop: () => Promise<void>) => {
    registerShutdownHandlers(stop, logger, proc as unknown as ShutdownProcess);
  };

  /** Lets the async shutdown handler run to completion. */
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  it('stops and exits with code 0 on SIGTERM', async () => {
    const stop = sinon.stub().resolves();
    register(stop);

    proc.emit('SIGTERM');
    await flush();

    expect(stop).to.be.calledOnce;
    expect(proc.exit).to.be.calledOnceWith(0);
  });

  it('stops and exits with code 0 on SIGINT', async () => {
    const stop = sinon.stub().resolves();
    register(stop);

    proc.emit('SIGINT');
    await flush();

    expect(stop).to.be.calledOnce;
    expect(proc.exit).to.be.calledOnceWith(0);
  });

  it('stops and exits with code 1 on an unhandled rejection', async () => {
    const stop = sinon.stub().resolves();
    register(stop);

    proc.emit('unhandledRejection', new Error('boom'), Promise.resolve());
    await flush();

    expect(stop).to.be.calledOnce;
    expect(proc.exit).to.be.calledOnceWith(1);
  });

  it('stops and exits with code 1 on an uncaught exception', async () => {
    const stop = sinon.stub().resolves();
    register(stop);

    proc.emit('uncaughtException', new Error('boom'));
    await flush();

    expect(stop).to.be.calledOnce;
    expect(proc.exit).to.be.calledOnceWith(1);
  });

  it('exits with code 1 when stopping fails', async () => {
    const stop = sinon.stub().rejects(new Error('close failed'));
    register(stop);

    proc.emit('SIGTERM');
    await flush();

    expect(proc.exit).to.be.calledOnceWith(1);
  });

  it('only stops once when several signals arrive', async () => {
    const stop = sinon.stub().resolves();
    register(stop);

    proc.emit('SIGTERM');
    proc.emit('uncaughtException', new Error('boom'));
    await flush();

    expect(stop).to.be.calledOnce;
    expect(proc.exit).to.be.calledOnceWith(0);
  });

  it('exits with code 1 when stopping takes too long', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    register(() => new Promise<void>(() => undefined));

    proc.emit('SIGTERM');
    await clock.tickAsync(SHUTDOWN_TIMEOUT_MS);

    expect(proc.exit).to.be.calledOnceWith(1);
  });
});
