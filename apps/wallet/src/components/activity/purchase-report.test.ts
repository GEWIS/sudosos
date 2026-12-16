import { describe, expect, it } from 'vitest';
import { purchaseReportHref } from './purchase-report.pure';

describe('purchase report email', () => {
  it('encodes the address and each field without changing the receipt text', () => {
    const report = new URL(purchaseReportHref(
      ' treasurer+wallet@example.test ',
      '[FLAGGED TRANSACTION] Purchase #12\r\n&bcc=other@example.test',
      ['Purchase at A&B + C', '2 × Cola\nCherry — €3.00', '', 'Add details here'],
    )!);

    expect(report.pathname).toBe('treasurer%2Bwallet@example.test');
    expect([...report.searchParams.keys()]).toEqual(['subject', 'body']);
    expect(report.searchParams.get('subject')).toBe('[FLAGGED TRANSACTION] Purchase #12 &bcc=other@example.test');
    expect(report.searchParams.get('body')).toBe(
      'Purchase at A&B + C\r\n2 × Cola\r\nCherry — €3.00\r\n\r\nAdd details here',
    );
  });

  it.each([
    undefined,
    '',
    '   ',
    'treasurer@example.test?bcc=other@example.test',
    'treasurer@example.test,other@example.test',
    'treasurer@example.test\r\nBcc: other@example.test',
    'treasurer%0D%0A@example.test',
  ])('does not make a draft link for recipient %s', (email) => {
    expect(purchaseReportHref(email, 'Purchase #12', ['Receipt #12'])).toBeUndefined();
  });
});
