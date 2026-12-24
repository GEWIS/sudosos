import type { WrappedResponse } from '@sudosos/api';
import { isQuietYear } from './wrapped.pure';

export type WrappedPart = 'setting' | 'wrapped' | 'account';

export type WrappedPageState =
  | { kind: 'checking' | 'preparing' | 'off' | 'inactive' | 'needsConsent' }
  | { kind: 'failed'; retry: WrappedPart }
  | { kind: 'deck'; wrapped: WrappedResponse; yearBefore: WrappedResponse | null }
  | { kind: 'quiet'; wrapped: WrappedResponse };

interface Loadable<T> {
  data: T | undefined;
  isError: boolean;
}

export const NO_YEAR_BEFORE: Loadable<null> = { data: null, isError: false };

export interface WrappedPageInput {
  mayOpen: boolean;
  setting: Loadable<{ enabled: boolean }>;
  wrapped: Loadable<WrappedResponse | null>;
  yearBefore: Loadable<WrappedResponse | null>;
  account: Loadable<{ active?: boolean; extensiveDataProcessing?: boolean }>;
}

export function wrappedPageState({ mayOpen, setting, wrapped, yearBefore, account }: WrappedPageInput): WrappedPageState {
  if (!mayOpen) return { kind: 'off' };
  if (!setting.data) return setting.isError ? { kind: 'failed', retry: 'setting' } : { kind: 'checking' };
  if (!setting.data.enabled) return { kind: 'off' };
  if (wrapped.data === undefined) return wrapped.isError ? { kind: 'failed', retry: 'wrapped' } : { kind: 'preparing' };
  if (wrapped.data) {
    if (isQuietYear(wrapped.data)) return { kind: 'quiet', wrapped: wrapped.data };
    if (yearBefore.data === undefined && !yearBefore.isError) return { kind: 'preparing' };
    return { kind: 'deck', wrapped: wrapped.data, yearBefore: yearBefore.data ?? null };
  }
  if (!account.data) return account.isError ? { kind: 'failed', retry: 'account' } : { kind: 'checking' };
  if (!account.data.active) return { kind: 'inactive' };
  if (!account.data.extensiveDataProcessing) return { kind: 'needsConsent' };
  return { kind: 'failed', retry: 'wrapped' };
}
