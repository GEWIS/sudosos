import type { EmailPreferences } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { emailSwitches, type EmailSave, type EmailSwitch } from './email-switches.pure';
import {
  acknowledgeFailures,
  receiptsAnswer,
  receiptsChanges,
  receiptsSetting,
  type ReceiptsAnswer,
} from './receipts.pure';

const row = (own: boolean, chargedByOther: boolean): EmailSwitch[] => [
  { type: 'own', checked: own, pending: false, failed: false },
  { type: 'chargedByOther', checked: chargedByOther, pending: false, failed: false },
];
const preference = (id: number, type: string, enabled: boolean) => ({ id, type, channel: 'EMAIL', enabled, isMandatory: false });
const stored = (own: boolean, chargedByOther: boolean): EmailPreferences => ({
  own: preference(11, 'TransactionNotificationSelf', own),
  chargedByOther: preference(12, 'TransactionNotificationChargedByOther', chargedByOther),
});
const save = (status: EmailSave['status'], enabled: boolean, previous: boolean, at = 200): EmailSave => ({
  status,
  enabled,
  previous,
  at,
});

describe('receiptsAnswer', () => {
  it.each([
    [false, false, 'never'],
    [false, true, 'chargedByOther'],
    [true, false, 'own'],
    [true, true, 'always'],
  ] as const)('reads own %s and charged by someone else %s as %s', (own, chargedByOther, answer) => {
    expect(receiptsAnswer(own, chargedByOther)).toBe(answer);
  });
});

describe('receiptsSetting', () => {
  it('offers all four answers when both rows exist', () => {
    expect(receiptsSetting(row(true, false))).toEqual({
      answer: 'own',
      answers: ['never', 'chargedByOther', 'own', 'always'],
      pending: false,
      failed: false,
    });
  });

  it('leaves out the answers that need a missing row', () => {
    expect(receiptsSetting(row(true, false).slice(0, 1)).answers).toEqual(['never', 'own']);
    expect(receiptsSetting(row(false, true).slice(1)).answers).toEqual(['never', 'chargedByOther']);
    expect(receiptsSetting([])).toMatchObject({ answer: 'never', answers: ['never'] });
  });

  it('is pending while either row saves and failed when either save failed', () => {
    const [own, other] = row(true, true);
    expect(receiptsSetting([{ ...own!, pending: true }, other!]).pending).toBe(true);
    expect(receiptsSetting([own!, { ...other!, failed: true }]).failed).toBe(true);
  });
});

describe('receiptsChanges', () => {
  it.each<[boolean, boolean, ReceiptsAnswer, { type: string; enabled: boolean }[]]>([
    [false, false, 'always', [{ type: 'own', enabled: true }, { type: 'chargedByOther', enabled: true }]],
    [true, false, 'always', [{ type: 'chargedByOther', enabled: true }]],
    [true, false, 'chargedByOther', [{ type: 'own', enabled: false }, { type: 'chargedByOther', enabled: true }]],
    [true, true, 'never', [{ type: 'own', enabled: false }, { type: 'chargedByOther', enabled: false }]],
    [true, false, 'own', []],
  ])('from own %s and charged %s, %s patches only the rows that change', (own, chargedByOther, answer, changes) => {
    expect(receiptsChanges(row(own, chargedByOther), answer)).toEqual(changes);
  });

  it('never patches a row that does not exist', () => {
    expect(receiptsChanges(row(false, false).slice(0, 1), 'always')).toEqual([{ type: 'own', enabled: true }]);
  });
});

describe('a receipts choice saved through both rows', () => {
  it('shows the chosen answer while both rows save', () => {
    const switches = emailSwitches(
      stored(false, false),
      { own: save('pending', true, false), chargedByOther: save('pending', true, false) },
      100,
    );
    expect(receiptsSetting(switches)).toMatchObject({ answer: 'always', pending: true, failed: false });
  });

  it('shows the in-between answer the server holds when one of two saves fails', () => {
    const switches = emailSwitches(
      stored(false, false),
      { own: save('saved', true, false), chargedByOther: save('failed', true, false) },
      100,
    );
    expect(receiptsSetting(switches)).toMatchObject({ answer: 'own', pending: false, failed: true });
  });

  it('shows the old answer when every save fails', () => {
    const switches = emailSwitches(
      stored(true, false),
      { own: save('failed', false, true), chargedByOther: save('failed', true, false) },
      100,
    );
    expect(receiptsSetting(switches)).toMatchObject({ answer: 'own', failed: true });
  });

  it('follows the server once a newer list read arrives', () => {
    const switches = emailSwitches(
      stored(true, false),
      { own: save('saved', true, false), chargedByOther: save('failed', true, false) },
      300,
    );
    expect(receiptsSetting(switches)).toMatchObject({ answer: 'own', failed: true });
  });
});

describe('acknowledgeFailures', () => {
  it('clears the failure of a row the next choice leaves alone, keeping what it shows', () => {
    const switches = emailSwitches(
      stored(false, false),
      { own: save('saved', true, false), chargedByOther: save('failed', true, false) },
      100,
    );
    const next = acknowledgeFailures(
      { own: save('saved', true, false), chargedByOther: save('failed', true, false) },
      switches,
      [{ type: 'own', enabled: false }],
      400,
    );
    expect(next.chargedByOther).toEqual({ enabled: false, previous: false, status: 'saved', at: 400 });
    expect(next.own).toEqual(save('saved', true, false));
    expect(receiptsSetting(emailSwitches(stored(false, false), next, 100))).toMatchObject({ answer: 'own', failed: false });
  });

  it('leaves the failure of a row the next choice changes to that save', () => {
    const saves = { chargedByOther: save('failed', true, false) };
    const switches = emailSwitches(stored(false, false), saves, 100);
    expect(acknowledgeFailures(saves, switches, [{ type: 'chargedByOther', enabled: true }], 400)).toEqual(saves);
  });
});
