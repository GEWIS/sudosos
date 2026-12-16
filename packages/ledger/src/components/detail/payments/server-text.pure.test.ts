import { describe, expect, it } from 'vitest';
import { isServerTemplate, writtenDescription } from './server-text.pure';

describe('isServerTemplate', () => {
  it.each([
    ['a Stripe payment intent id', 'pi_3QabcDEF123456789'],
    ['a terminal payment', 'Terminal Payment for transaction "412"'],
    ['an invoice deletion', 'Deletion of Invoice'],
    ['a payout request', 'Payout Request'],
    ['an invoice transfer', 'Invoice Transfer'],
    ['waived fines', 'Waived fines'],
    ['a write-off', 'Write off'],
    ['an inactivity fee', 'InactiveAdministrativeCost Transfer'],
    ['a seller payout', 'Seller payout: SP-2026-11'],
    [
      'a payment request marked paid by an admin',
      'PaymentRequest 0f8fad5b-d9cb-469f-a165-70867728950e fulfilled externally by 12: paid by bank transfer',
    ],
    ['a template with stray whitespace', '  Payout Request\n'],
  ])('hides %s', (_, description) => {
    expect(isServerTemplate(description)).toBe(true);
  });

  it.each([
    ['a Dutch note', 'Terugbetaling voor de pizza van de BAC-borrel'],
    ['an English note', 'Thanks for the drinks'],
    ['a note that mentions a template word', 'Payout Request for the trip, see email'],
    ['a note that quotes a terminal payment', 'Refund of Terminal Payment for transaction "12" (double charge)'],
    ['a payment request audit text without a UUID', 'PaymentRequest 1 fulfilled externally by 12: cash'],
    ['a word starting with pi_', 'pi_day snacks!'],
  ])('keeps %s', (_, description) => {
    expect(isServerTemplate(description)).toBe(false);
  });
});

describe('writtenDescription', () => {
  it('returns text an admin wrote unchanged', () => {
    expect(writtenDescription('  Lunch money\nfor two  ')).toBe('  Lunch money\nfor two  ');
  });

  it.each([undefined, null, '', '   '])('omits an empty description (%j)', (description) => {
    expect(writtenDescription(description)).toBeUndefined();
  });

  it('omits a server template', () => {
    expect(writtenDescription('Invoice Transfer')).toBeUndefined();
  });
});
