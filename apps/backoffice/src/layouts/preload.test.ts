import { createSudososQueryClient } from '@sudosos/api';
import { describe, expect, it, vi } from 'vitest';
import { preloadDetail } from './preload.pure';

describe('preloadDetail', () => {
  const context = { queryClient: createSudososQueryClient() };

  it('fetches the record when a link to it is about to be used', () => {
    const prefetch = vi.fn(async () => undefined);
    preloadDetail('userId', prefetch)({ cause: 'preload', context, params: { userId: '12' } });
    expect(prefetch).toHaveBeenCalledExactlyOnceWith(context.queryClient, 12);
  });

  it('leaves opened pages to their own queries and ignores malformed ids', () => {
    const prefetch = vi.fn(async () => undefined);
    const load = preloadDetail('userId', prefetch);
    load({ cause: 'enter', context, params: { userId: '12' } });
    load({ cause: 'stay', context, params: { userId: '12' } });
    load({ cause: 'preload', context, params: { userId: 'abc' } });
    load({ cause: 'preload', context, params: { userId: '0' } });
    expect(prefetch).not.toHaveBeenCalled();
  });
});
