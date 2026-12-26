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
import dinero from 'dinero.js';
import InactiveAdministrativeCostReportPdfService from '../../../../src/service/pdf/inactive-administrative-cost-report-pdf-service';
import { InactiveAdministrativeCostReport } from '../../../../src/entity/report/inactive-administrative-cost-report';
import User from '../../../../src/entity/user/user';

describe('InactiveAdministrativeCostReportPdfService', () => {
  // March 2026 in Amsterdam time; the clock moves to summer time on 29 March.
  const fromDate = new Date('2026-03-01T00:00:00+01:00');
  const toDate = new Date('2026-04-01T00:00:00+02:00');
  const reference = 'Q1 costs';
  const totalInclVat = dinero({ amount: 12100 });
  const totalExclVat = dinero({ amount: 10000 });
  const vatAmount = dinero({ amount: 2100 });

  const makeReport = () => Object.assign(new InactiveAdministrativeCostReport(), {
    id: 7,
    reference,
    createdBy: new User(),
    fromDate,
    toDate,
    totalInclVat,
    totalExclVat,
    vatAmount,
    vatPercentage: 21,
    count: 7,
  });

  let originalFR: string | undefined;
  beforeAll(() => { originalFR = process.env.FINANCIAL_RESPONSIBLE; });
  afterAll(() => {
    if (originalFR === undefined) delete process.env.FINANCIAL_RESPONSIBLE;
    else process.env.FINANCIAL_RESPONSIBLE = originalFR;
  });

  describe('getParameters', () => {
    it('formats every numeric field through Dinero and returns the entity data verbatim', async () => {
      const report = makeReport();
      const service = new InactiveAdministrativeCostReportPdfService();
      const params = await service.getParameters(report);

      expect(params.number).to.equal('SDS-IC-0007');
      expect(params.reference).to.equal(reference);
      expect(params.fromDate).to.equal('1-3-2026');
      expect(params.toDate).to.equal('31-3-2026');
      expect(params.totalAmountInclVat).to.equal(totalInclVat.toFormat());
      expect(params.totalAmountExclVat).to.equal(totalExclVat.toFormat());
      expect(params.vatAmount).to.equal(vatAmount.toFormat());
      expect(params.vatPercentage).to.equal(21);
      expect(params.count).to.equal(7);
    });

    it('stamps CANCELLED on a cancelled report and keeps the printed figures', async () => {
      const service = new InactiveAdministrativeCostReportPdfService();
      const active = await service.getParameters(makeReport());
      const cancelled = await service.getParameters(
        Object.assign(makeReport(), { cancelledAt: new Date('2026-02-02') }),
      );

      expect(active.watermark).to.be.undefined;
      expect(cancelled).to.deep.equal({ ...active, watermark: 'CANCELLED' });
    });
  });

  describe('render', () => {
    it('produces a HTML string from the parameters', async () => {
      const service = new InactiveAdministrativeCostReportPdfService();
      const params = await service.getParameters(makeReport());
      const html = service.render(params);
      expect(html).to.be.a('string');
      expect(html).to.include(params.number);
      expect(html).to.include(params.reference);
      expect(html).to.include(params.totalAmountInclVat);
      expect(html).to.include(`${params.vatPercentage}%`);
    });
  });

  describe('html', () => {
    it('returns a Buffer with HTML bytes for the supplied entity', async () => {
      const service = new InactiveAdministrativeCostReportPdfService();
      const buffer = await service.html(makeReport());
      expect(buffer).to.be.instanceOf(Buffer);
      const text = buffer.toString('utf-8');
      expect(text).to.include('SDS-IC-0007');
      expect(text).to.include(reference);
      expect(text).to.include(totalInclVat.toFormat());
      expect(text).to.include('21%');
    });
  });

  it('is issued', () => {
    const service = new InactiveAdministrativeCostReportPdfService();
    expect(service.isIssued()).to.be.true;
  });
});
