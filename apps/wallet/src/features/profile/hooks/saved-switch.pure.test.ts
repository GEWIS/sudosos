import { describe, expect, it } from 'vitest';
import { savedSwitch } from './saved-switch.pure';

describe('savedSwitch', () => {
  it('shows the stored value when nothing was saved', () => {
    expect(savedSwitch(true, undefined, 1)).toEqual({ checked: true, pending: false, failed: false });
  });

  it('shows the new value while it saves and until a newer read arrives', () => {
    const pending = { enabled: false, previous: true, status: 'pending' as const, at: 10 };
    expect(savedSwitch(true, pending, 20)).toEqual({ checked: false, pending: true, failed: false });
    expect(savedSwitch(true, { ...pending, status: 'saved' }, 5)).toMatchObject({ checked: false, pending: false });
    expect(savedSwitch(true, { ...pending, status: 'saved' }, 20)).toMatchObject({ checked: true });
  });

  it('rolls a failed save back to the value shown before it', () => {
    expect(savedSwitch(true, { enabled: false, previous: true, status: 'failed', at: 10 }, 5)).toEqual({
      checked: true,
      pending: false,
      failed: true,
    });
  });
});
