// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it } from 'vitest';
import { button, render, session } from '../../test/activity-harness';
import { WalletMenu } from './WalletMenu';

it.each([
  ['MEMBER', '', {}, true],
  ['ORGAN', '', {}, false],
  ['MEMBER', 'Transaction', {}, false],
  ['MEMBER', '', { posId: 3 }, false],
] as const)('gates the activity menu item for %s / %s / %j', async (type, denied, claims, visible) => {
  session(type, denied, claims);
  render(<WalletMenu user={{ id: 1, type, firstName: 'Member' }} />);
  await act(async () => {
    button('Member').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(document.querySelector('[role=menu]')).not.toBeNull();
  expect(document.querySelector('a[href="/profile"]')).not.toBeNull();
  expect(document.querySelector('a[href="/activity"]') !== null).toBe(visible);
});
