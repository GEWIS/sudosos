import type { EmailPreferences } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { emailSwitches, type EmailSave } from './email-switches.pure';

const preference = (id: number, type: string, enabled: boolean) => ({ id, type, channel: 'EMAIL', enabled, isMandatory: false });
const both = (own: boolean, chargedByOther = false): EmailPreferences => ({
  own: preference(11, 'TransactionNotificationSelf', own),
  chargedByOther: preference(12, 'TransactionNotificationChargedByOther', chargedByOther),
});
const save = (status: EmailSave['status'], enabled: boolean, previous: boolean, at = 200): EmailSave => ({
  status,
  enabled,
  previous,
  at,
});
const checked = (...args: Parameters<typeof emailSwitches>) => emailSwitches(...args).map((item) => item.checked);

describe('emailSwitches', () => {
  it('gives a switch only to the receipt types that have a row', () => {
    expect(emailSwitches(undefined, {}, 0)).toEqual([]);
    expect(emailSwitches({ chargedByOther: both(false).chargedByOther }, {}, 100)).toEqual([
      { type: 'chargedByOther', checked: false, pending: false, failed: false },
    ]);
  });

  it('shows the stored values when nothing was changed', () => {
    expect(checked(both(true, false), {}, 100)).toEqual([true, false]);
  });

  it('shows the new value while it saves', () => {
    expect(emailSwitches(both(false), { own: save('pending', true, false) }, 300)[0]).toEqual({
      type: 'own',
      checked: true,
      pending: true,
      failed: false,
    });
  });

  it('keeps a saved value until a list read after the save arrives', () => {
    expect(checked(both(false), { own: save('saved', true, false, 200) }, 100)).toEqual([true, false]);
    expect(checked(both(true), { own: save('saved', true, false, 200) }, 300)).toEqual([true, false]);
  });

  it('lets a later change on the server win over an older save', () => {
    expect(checked(both(false), { own: save('saved', true, false, 200) }, 300)).toEqual([false, false]);
  });

  it('rolls a failed save back to the value it had before, even when the list is not read again yet', () => {
    const second = emailSwitches(both(false), { own: save('failed', false, true, 200) }, 100)[0];
    expect(second).toEqual({ type: 'own', checked: true, pending: false, failed: true });
    expect(checked(both(false), { own: save('failed', true, false, 200) }, 100)).toEqual([false, false]);
  });

  it('shows the server value after a failed save once the list is read again', () => {
    expect(checked(both(true), { own: save('failed', false, false, 200) }, 300)).toEqual([true, false]);
  });
});
