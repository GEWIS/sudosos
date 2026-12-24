import { useMyWrapped, useProfile, useSession, useWrappedEnabled, useWrappedOfYear } from '@sudosos/api';
import { wrappedPermissions } from '../../../components/wrapped/wrapped-access.pure';
import { NO_YEAR_BEFORE, wrappedPageState, type WrappedPageState } from './page-state.pure';

export interface WrappedPageData {
  state: WrappedPageState;
  retrying: boolean;
  onRetry: () => void;
}

export function useWrappedPage(id: number): WrappedPageData {
  const session = useSession();
  const { open: mayOpen, preview: mayRead } = wrappedPermissions(session);
  const setting = useWrappedEnabled({ enabled: mayOpen });
  const wrapped = useMyWrapped(id, { enabled: mayOpen && setting.data?.enabled === true });
  const yearBefore = useWrappedOfYear(id, (wrapped.data?.year ?? 0) - 1, { enabled: mayRead && Boolean(wrapped.data) });
  const account = useProfile(id, { enabled: wrapped.data === null });
  const queries = { setting, wrapped, account };
  const state: WrappedPageState = session.hydrated
    ? wrappedPageState({ mayOpen, ...queries, yearBefore: mayRead ? yearBefore : NO_YEAR_BEFORE })
    : { kind: 'checking' };
  const failed = state.kind === 'failed' ? queries[state.retry] : null;
  return {
    state,
    retrying: failed?.isFetching ?? false,
    onRetry: () => void failed?.refetch(),
  };
}
