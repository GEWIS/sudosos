// @vitest-environment happy-dom
import { ApiError } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory } from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWalletRouter } from '../../../router';
import type { PairableTill } from '../hooks/till-groups.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PairTill } from './PairView';

const hooks = vi.hoisted(() => ({ tills: vi.fn(), pair: vi.fn(), refetch: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  usePairableTills: hooks.tills,
  usePairTill: () => ({ mutateAsync: hooks.pair }),
}));

const i18n = createSudososI18n({ en: { pair: en }, nl: { pair: nl } });
const borrel: PairableTill = { id: 7, name: 'Borrel', useAuthentication: false, owner: { id: 1, firstName: 'BAC' } };
const terrace: PairableTill = { ...borrel, id: 8, name: 'Terrace', useAuthentication: true };
const refusal = (status: number, code: string) => new ApiError(status, code, { code });

let host: HTMLDivElement;
let root: Root;

const listed = (tills: PairableTill[] | undefined, isError = false) => ({
  tills,
  isError,
  isFetching: false,
  refetch: hooks.refetch,
});
const render = (sessionId?: string) =>
  act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <PairTill sessionId={sessionId} />
      </I18nextProvider>,
    ),
  );
const codeField = () => host.querySelector<HTMLInputElement>('input[type="text"]')!;
const radio = (id: number) => host.querySelector<HTMLInputElement>(`input[value="${id}"]`)!;

async function submitCode(code: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(codeField(), code);
    codeField().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hooks.tills.mockReturnValue(listed([borrel, terrace]));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('approving a till', () => {
  it.each([
    ['ended', 410, 'SESSION_EXPIRED', ''],
    ['was already approved', 409, 'SESSION_ALREADY_APPROVED', 'k7m-4px'],
  ])('leaves out the linked session after it %s, and keeps the chosen till', async (_, status, code, kept) => {
    hooks.pair.mockRejectedValueOnce(refusal(status, code)).mockResolvedValueOnce(undefined);
    await render('old-session');
    await act(async () => radio(8).click());
    await submitCode('k7m-4px');
    expect(hooks.pair).toHaveBeenLastCalledWith({ code: 'K7M4PX', pointOfSaleId: 8, sessionId: 'old-session' });
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(codeField().value).toBe(kept);
    expect(radio(8).checked).toBe(true);

    await submitCode('ABC-DEF');
    expect(hooks.pair).toHaveBeenLastCalledWith({ code: 'ABCDEF', pointOfSaleId: 8 });
    expect(host.textContent).toContain('Terrace is approved. Check that the till shows it.');
    expect(host.querySelector('form')).toBeNull();
  });

  it('keeps the linked session and the typed code after a wrong code', async () => {
    hooks.pair.mockRejectedValue(refusal(400, 'INVALID_CODE'));
    await render('session');
    await act(async () => radio(7).click());
    await submitCode('k7m-4px');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.failure.wrongCode);
    expect(codeField().value).toBe('k7m-4px');
    await submitCode('ABC-DEF');
    expect(hooks.pair).toHaveBeenLastCalledWith({ code: 'ABCDEF', pointOfSaleId: 7, sessionId: 'session' });
  });

  it('works without a linked session, preselects the only till, and tells a staffed till to sign in', async () => {
    hooks.pair.mockResolvedValue(undefined);
    hooks.tills.mockReturnValue(listed([borrel]));
    await render();
    await submitCode('k7m-4px');
    expect(hooks.pair).toHaveBeenCalledWith({ code: 'K7M4PX', pointOfSaleId: 7 });
    expect(host.textContent).toContain('Borrel is approved. Now sign in on the till to open it.');
  });

  it('reloads the tills when the chosen one is gone, and asks for another', async () => {
    hooks.pair.mockRejectedValue(refusal(404, 'POS_NOT_FOUND'));
    await render();
    await act(async () => radio(8).click());
    await submitCode('k7m-4px');
    expect(hooks.refetch).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.failure.tillNotFound);

    hooks.tills.mockReturnValue(listed([borrel]));
    await render();
    await submitCode('k7m-4px');
    expect(hooks.pair).toHaveBeenCalledOnce();
    expect(host.textContent).toContain(en.tillRequired);
  });
});

describe('listing tills', () => {
  it('shows loading, failed and empty apart', async () => {
    hooks.tills.mockReturnValue(listed(undefined));
    await render();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(en.loading);
    hooks.tills.mockReturnValue(listed(undefined, true));
    await render();
    expect(host.textContent).toContain(en.loadFailed);
    hooks.tills.mockReturnValue(listed([]));
    await render();
    expect(host.textContent).toContain(en.empty.title);
  });
});

describe('opening /pair', () => {
  it.each([
    ['/pair?session=a-b', '/login?next=%2Fpair%3Fsession%3Da-b'],
    ['/pair', '/login?next=%2Fpair'],
  ])('keeps %s through sign-in', async (href, target) => {
    localStorage.clear();
    const router = createWalletRouter({ history: createMemoryHistory({ initialEntries: [href] }) });
    await router.load();
    expect(router.state.location.href).toBe(target);
  });
});
