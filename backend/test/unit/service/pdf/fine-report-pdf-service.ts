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
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import FineReportPdfService from '../../../../src/service/pdf/fine-report-pdf-service';
import FineReport from '../../../../src/entity/report/fine-report';

describe('FineReportPdfService', () => {
  // March 2026 in Amsterdam time; the clock moves to summer time on 29 March.
  const fromDate = new Date('2026-03-01T00:00:00+01:00');
  const toDate = new Date('2026-04-01T00:00:00+02:00');
  const reference = 'Q4 reconciliation';

  const makeReport = (init?: Partial<FineReport>) => Object.assign(new FineReport(), {
    id: 12,
    fromDate,
    toDate,
    reference,
    vatPercentage: 21,
    count: 10,
    handedOut: DineroTransformer.Instance.from(200),
    waivedCount: 5,
    waivedAmount: DineroTransformer.Instance.from(100),
    totalInclVat: DineroTransformer.Instance.from(100),
    totalExclVat: DineroTransformer.Instance.from(83),
    vatAmount: DineroTransformer.Instance.from(17),
    ...init,
  });

  describe('getParameters', () => {
    it('formats the stored report figures, number and reference', async () => {
      const report = makeReport();
      const service = new FineReportPdfService();
      const params = await service.getParameters(report);

      expect(params.number).to.equal('SDS-FR-0012');
      expect(params.reference).to.equal(reference);
      expect(params.fromDate).to.equal('1-3-2026');
      expect(params.toDate).to.equal('31-3-2026');
      expect(params.count).to.equal(10);
      expect(params.waivedCount).to.equal(5);
      expect(params.handedOut).to.equal(report.handedOut.toFormat());
      expect(params.waivedAmount).to.equal(report.waivedAmount.toFormat());
      expect(params.totalInclVat).to.equal(report.totalInclVat.toFormat());
      expect(params.totalExclVat).to.equal(report.totalExclVat.toFormat());
      expect(params.vatAmount).to.equal(report.vatAmount.toFormat());
      expect(params.vatPercentage).to.equal(21);
    });

    it('prints the end day itself when the period ends during that day', async () => {
      const report = makeReport({ toDate: new Date('2026-03-31T12:00:00+02:00') });
      const params = await new FineReportPdfService().getParameters(report);

      expect(params.toDate).to.equal('31-3-2026');
    });

    it('prints the stored VAT rate and split without recalculating them', async () => {
      const report = makeReport({
        id: 12345,
        vatPercentage: 9,
        totalInclVat: DineroTransformer.Instance.from(-100),
        totalExclVat: DineroTransformer.Instance.from(-92),
        vatAmount: DineroTransformer.Instance.from(-8),
      });
      const params = await new FineReportPdfService().getParameters(report);

      expect(params.number).to.equal('SDS-FR-12345');
      expect(params.vatPercentage).to.equal(9);
      expect(params.totalInclVat).to.equal(DineroTransformer.Instance.from(-100).toFormat());
      expect(params.totalExclVat).to.equal(DineroTransformer.Instance.from(-92).toFormat());
      expect(params.vatAmount).to.equal(DineroTransformer.Instance.from(-8).toFormat());
    });

    it('returns stored zero totals when handed out equals waived', async () => {
      const report = makeReport({
        waivedCount: 10,
        handedOut: DineroTransformer.Instance.from(100),
        waivedAmount: DineroTransformer.Instance.from(100),
        totalInclVat: DineroTransformer.Instance.from(0),
        totalExclVat: DineroTransformer.Instance.from(0),
        vatAmount: DineroTransformer.Instance.from(0),
      });
      const service = new FineReportPdfService();
      const params = await service.getParameters(report);

      expect(params.totalInclVat).to.equal(DineroTransformer.Instance.from(0).toFormat());
      expect(params.totalExclVat).to.equal(DineroTransformer.Instance.from(0).toFormat());
      expect(params.vatAmount).to.equal(DineroTransformer.Instance.from(0).toFormat());
    });

    it('stamps CANCELLED on a cancelled report and keeps the printed figures', async () => {
      const service = new FineReportPdfService();
      const active = await service.getParameters(makeReport());
      const cancelled = await service.getParameters(makeReport({ cancelledAt: new Date('2026-01-02') }));

      expect(active.watermark).to.be.undefined;
      expect(cancelled.watermark).to.equal('CANCELLED');
      expect(cancelled).to.deep.equal({ ...active, watermark: 'CANCELLED' });
    });

    it('omits the waived row when there are no waived fines', async () => {
      const report = makeReport({
        waivedCount: 0,
        handedOut: DineroTransformer.Instance.from(100),
        waivedAmount: DineroTransformer.Instance.from(0),
      });
      const service = new FineReportPdfService();
      const params = await service.getParameters(report);
      expect(params.waivedCount).to.equal(0);

      const html = await service.html(report);
      expect(html.toString('utf-8')).to.not.include('Waived');
    });
  });

  describe('render', () => {
    it('produces a HTML string from the parameters', async () => {
      const service = new FineReportPdfService();
      const params = await service.getParameters(makeReport());
      const html = service.render(params);
      expect(html).to.be.a('string');
      expect(html).to.include(params.number);
      expect(html).to.include(params.reference);
      expect(html).to.include(params.totalInclVat);
      expect(html).to.include(`${params.vatPercentage}%`);
    });
  });

  describe('html', () => {
    it('returns a Buffer with HTML bytes for the supplied entity', async () => {
      const report = makeReport();
      const service = new FineReportPdfService();
      const buffer = await service.html(report);
      expect(buffer).to.be.instanceOf(Buffer);
      const text = buffer.toString('utf-8');
      expect(text).to.include(report.handedOut.toFormat());
      expect(text).to.include(`${report.vatPercentage}%`);
      expect(text).to.include(reference);
      expect(text).to.include('SDS-FR-0012');
    });
  });
});
