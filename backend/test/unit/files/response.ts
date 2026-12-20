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
import sinon from 'sinon';
import { Response } from 'express';
import putFileInResponse, { attachmentDisposition } from '../../../src/files/response';
import BaseFile from '../../../src/entity/file/base-file';

describe('putFileInResponse', () => {
  let res: {
    setHeader: sinon.SinonStub;
    status: sinon.SinonStub;
    send: sinon.SinonStub;
  };

  beforeEach(() => {
    res = {
      setHeader: sinon.stub(),
      status: sinon.stub(),
      send: sinon.stub(),
    };
  });

  it('should set Content-Type, Content-Length, Content-Disposition and status, then send the data', () => {
    const data = Buffer.from('hello world', 'utf-8');
    const file = {
      location: 'invoices/receipt.pdf',
      downloadName: 'receipt.pdf',
    } as BaseFile;

    putFileInResponse(res as unknown as Response, file, data);

    expect(res.setHeader.calledWith('Content-Type', 'application/pdf')).to.be.true;
    expect(res.setHeader.calledWith('Content-Length', String(data.byteLength))).to.be.true;
    expect(res.setHeader.calledWith(
      'Content-Disposition', 'attachment; filename="receipt.pdf"; filename*=UTF-8\'\'receipt.pdf',
    )).to.be.true;
    expect(res.status.calledOnceWith(200)).to.be.true;
    expect(res.send.calledOnceWith(data)).to.be.true;
  });

  it('should fall back to a binary content type for an unknown extension', () => {
    const data = Buffer.from([0, 1, 2, 3]);
    const file = {
      location: 'unknown/file.bogus-extension-no-mime',
      downloadName: 'file.bogus-extension-no-mime',
    } as BaseFile;

    putFileInResponse(res as unknown as Response, file, data);

    expect(res.setHeader.firstCall.args[0]).to.equal('Content-Type');
    expect(res.setHeader.firstCall.args[1]).to.equal('application/octet-stream');
    expect(res.send.calledOnceWith(data)).to.be.true;
  });

  describe('attachmentDisposition', () => {
    it('should keep quotes and line breaks in a file name from changing the header', () => {
      const header = attachmentDisposition('a"; filename="evil.html\r\nSet-Cookie: x=1.pdf');
      expect(header).to.not.match(/[\r\n]/);
      expect(header.match(/"/g)).to.have.length(2);
      expect(header).to.equal(
        'attachment; filename="a_; filename=_evil.html__Set-Cookie: x=1.pdf"; '
        + 'filename*=UTF-8\'\'a%22%3B%20filename%3D%22evil.html%0D%0ASet-Cookie%3A%20x%3D1.pdf',
      );
    });

    it('should keep the exact name of a non-ASCII file name in filename*', () => {
      expect(attachmentDisposition('café (1).pdf')).to.equal(
        'attachment; filename="caf_ (1).pdf"; filename*=UTF-8\'\'caf%C3%A9%20%281%29.pdf',
      );
    });
  });
});
