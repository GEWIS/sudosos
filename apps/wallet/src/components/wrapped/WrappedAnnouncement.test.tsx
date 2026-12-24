// @vitest-environment happy-dom
import { act } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { host, mock, render } from '../../../test/activity-harness';
import { WrappedAnnouncement } from './WrappedAnnouncement';

beforeEach(() => {
  localStorage.clear();
  mock.enabled.mockReturnValue({ data: { enabled: true } });
  mock.preview.mockReturnValue({ data: { year: 2027 } });
  signIn(1);
});

function signIn(id: number) {
  mock.session.mockReturnValue({
    user: { id, type: 'MEMBER', active: true },
    token: `e30.${btoa('{}')}.sig`,
    status: 'authenticated',
    hydrated: true,
    can: () => true,
  });
}

const announcement = () => host.querySelector('[data-collapse="open"] a[href="/wrapped"]');

function dismiss() {
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click());
}

it('stays dismissed for this account and this year only', () => {
  render(<WrappedAnnouncement key="first" userId={1} />);
  expect(announcement()).not.toBeNull();
  dismiss();
  expect(announcement()).toBeNull();

  render(<WrappedAnnouncement key="reloaded" userId={1} />);
  expect(announcement()).toBeNull();

  signIn(2);
  render(<WrappedAnnouncement key="someone else" userId={2} />);
  expect(announcement()).not.toBeNull();

  signIn(1);
  mock.preview.mockReturnValue({ data: { year: 2028 } });
  render(<WrappedAnnouncement key="next year" userId={1} />);
  expect(announcement()).not.toBeNull();
});

it('asks for the Wrapped only once the switch is known to be on', () => {
  mock.enabled.mockReturnValue({ data: undefined });
  render(<WrappedAnnouncement key="loading" userId={1} />);
  expect(mock.preview).toHaveBeenLastCalledWith(1, { enabled: false });
  mock.enabled.mockReturnValue({ data: { enabled: false } });
  render(<WrappedAnnouncement key="off" userId={1} />);
  expect(mock.preview).toHaveBeenLastCalledWith(1, { enabled: false });
  expect(announcement()).toBeNull();
  mock.enabled.mockReturnValue({ data: { enabled: true } });
  render(<WrappedAnnouncement key="on" userId={1} />);
  expect(mock.preview).toHaveBeenLastCalledWith(1, { enabled: true });
});
