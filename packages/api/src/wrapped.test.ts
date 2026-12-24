import { afterEach, describe, expect, it, vi } from 'vitest';
import { setConsentOptions } from './domains/profile';
import { forgetWrapped, myWrappedOptions, myWrappedQueryKey, wrappedOfYearOptions, wrappedPreviewOptions, wrappedPreviewQueryKey } from './domains/wrapped';
import * as sdk from './generated/sdk.gen';
import { createSudososQueryClient } from './query-client';
import { isSessionScopedQuery } from './session-queries';

const wrapped = { userId: 7, year: 2027 };
const noWrapped = { code: 'WRAPPED_NOT_FOUND', message: 'Wrapped not found for user.' };

const answer = (status: number, body: { data?: unknown; error?: unknown }) =>
  ({ ...body, request: new Request('http://localhost'), response: new Response(null, { status }) }) as never;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Wrapped queries', () => {
  it('makes a Wrapped with a POST and hands it to the preview on the home', async () => {
    const client = createSudososQueryClient();
    client.setQueryData(wrappedPreviewQueryKey(7), { ...wrapped, year: 2026 } as never);
    const post = vi.spyOn(sdk, 'updateWrapped').mockResolvedValue(answer(200, { data: wrapped }));
    const get = vi.spyOn(sdk, 'getWrapped');
    await expect(client.fetchQuery(myWrappedOptions(client, 7))).resolves.toEqual(wrapped);
    expect(post).toHaveBeenCalledOnce();
    expect(get).not.toHaveBeenCalled();
    expect(client.getQueryData(wrappedPreviewQueryKey(7))).toEqual(wrapped);
  });

  it('never makes one for the preview', async () => {
    const client = createSudososQueryClient();
    const post = vi.spyOn(sdk, 'updateWrapped');
    vi.spyOn(sdk, 'getWrapped').mockResolvedValue(answer(200, { data: wrapped }));
    await expect(client.fetchQuery(wrappedPreviewOptions(7))).resolves.toEqual(wrapped);
    expect(post).not.toHaveBeenCalled();
  });

  it('reads another year without making it, and without retrying', async () => {
    const client = createSudososQueryClient();
    const get = vi.spyOn(sdk, 'getWrapped').mockResolvedValue(answer(404, { error: noWrapped }));
    await expect(client.fetchQuery(wrappedOfYearOptions(7, 2026))).resolves.toBeNull();
    expect(get).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: { id: 7 }, query: { year: 2026 } }));
    expect(wrappedOfYearOptions(7, 2026).retry).toBe(false);
  });

  it('answers null when there is none, and keeps every other error', async () => {
    const client = createSudososQueryClient();
    const get = vi.spyOn(sdk, 'getWrapped').mockResolvedValue(answer(404, { error: noWrapped }));
    vi.spyOn(sdk, 'updateWrapped').mockResolvedValue(answer(404, { error: noWrapped }));
    await expect(client.fetchQuery(wrappedPreviewOptions(7))).resolves.toBeNull();
    await expect(client.fetchQuery(myWrappedOptions(client, 7))).resolves.toBeNull();
    get.mockResolvedValue(answer(404, { error: { code: 'USER_NOT_FOUND', message: 'Unknown user.' } }));
    await expect(client.fetchQuery(wrappedPreviewOptions(8))).rejects.toMatchObject({ status: 404 });
    get.mockResolvedValue(answer(500, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Oops' } }));
    await expect(client.fetchQuery({ ...wrappedPreviewOptions(9), retry: false })).rejects.toMatchObject({ status: 500 });
  });

  it('belongs to the session, so signing out drops it', () => {
    expect(isSessionScopedQuery(myWrappedQueryKey(7))).toBe(true);
    expect(isSessionScopedQuery(wrappedPreviewQueryKey(7))).toBe(true);
  });

  it('drops only the Wrapped of this account', async () => {
    const client = createSudososQueryClient();
    for (const id of [7, 8]) {
      client.setQueryData(wrappedPreviewQueryKey(id), wrapped as never);
      client.setQueryData(myWrappedQueryKey(id), wrapped);
      client.setQueryData(wrappedOfYearOptions(id, 2026).queryKey, wrapped as never);
    }
    await forgetWrapped(client, 7);
    expect(client.getQueryData(wrappedPreviewQueryKey(7))).toBeUndefined();
    expect(client.getQueryData(myWrappedQueryKey(7))).toBeUndefined();
    expect(client.getQueryData(wrappedOfYearOptions(7, 2026).queryKey)).toBeUndefined();
    expect(client.getQueryData(wrappedOfYearOptions(8, 2026).queryKey)).toEqual(wrapped);
    expect(client.getQueryData(wrappedPreviewQueryKey(8))).toEqual(wrapped);
    expect(client.getQueryData(myWrappedQueryKey(8))).toEqual(wrapped);
  });

  it('is gone as soon as a change of consent is saved', async () => {
    const client = createSudososQueryClient();
    client.setQueryData(wrappedPreviewQueryKey(7), wrapped as never);
    client.setQueryData(myWrappedQueryKey(7), wrapped);
    const saved = setConsentOptions(client, { updateSessionClaims: vi.fn() }, 7).onSuccess();
    expect(client.getQueryData(wrappedPreviewQueryKey(7))).toBeUndefined();
    expect(client.getQueryData(myWrappedQueryKey(7))).toBeUndefined();
    await saved;
  });
});
