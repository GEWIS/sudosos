import type { QueryClient } from '@sudosos/api';

export interface DetailLoaderInput<TParam extends string> {
  cause: 'preload' | 'enter' | 'stay';
  context: { queryClient: QueryClient };
  params: Record<TParam, string>;
}

export function preloadDetail<const TParam extends string>(
  param: TParam,
  prefetch: (client: QueryClient, id: number) => Promise<void>,
) {
  return ({ cause, context, params }: DetailLoaderInput<TParam>): void => {
    if (cause !== 'preload') return;
    const id = Number(params[param]);
    if (Number.isSafeInteger(id) && id > 0) void prefetch(context.queryClient, id);
  };
}
