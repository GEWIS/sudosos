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

import sinon from 'sinon';
import nodemailer, { Transporter } from 'nodemailer';
import Mailer from '../src/mailer/mailer';
import { drainBackgroundTasks } from '../src/helpers/background-tasks';

export let sendMail: sinon.SinonStub;
let transport: sinon.SinonStub;

beforeEach(() => {
  sendMail = sinon.stub().resolves();
  transport = sinon.stub(nodemailer, 'createTransport').returns({
    sendMail, close: sinon.stub(),
  } as unknown as Transporter);
});

afterEach(async () => {
  await drainBackgroundTasks();
  Mailer.close();
  transport.restore();
});

// Test files share one process (`isolate: false`), so undo global state a file may have left behind.
afterAll(() => {
  sinon.restore();
  vi.unstubAllEnvs();
});
