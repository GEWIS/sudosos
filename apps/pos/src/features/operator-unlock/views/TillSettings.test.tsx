// @vitest-environment happy-dom
import {
  ApiError,
  type CardReader,
  type HomeTillInfo,
  type PointOfSaleResponse,
  type PointOfSaleWithContainersResponse,
  type PosSession,
  type TillCredentials,
  type TillPerson,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIsCovered } from '../../../layouts/covered';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillHomeView } from './TillHomeView';

const hooks = vi.hoisted(() => ({
  posSession: vi.fn<() => PosSession>(),
  pointOfSale: vi.fn<() => PointOfSaleWithContainersResponse | null | undefined>(),
  person: vi.fn<() => TillPerson | null>(),
  enter: vi.fn(),
  leave: vi.fn(),
  unpair: vi.fn(),
  signIn: vi.fn<(posId: number, credentials: TillCredentials) => Promise<TillPerson>>(),
  associates: vi.fn(),
  ownTills: vi.fn<
    (person: TillPerson) => {
      tills: PointOfSaleResponse[] | undefined;
      isError: boolean;
      refetch: () => void;
    }
  >(),
  switchTill: vi.fn<(posId: number) => Promise<void>>(),
  linkCard: vi.fn<(code: string) => Promise<void>>(),
  linkCardReset: vi.fn(),
  staffedPerson: vi.fn<() => TillPerson | null>(),
  staffedEnter: vi.fn(),
  staffedLeave: vi.fn(),
  work: vi.fn<() => 'none' | 'order' | 'sale'>(),
  cardReaders: vi.fn<() => CardReader[]>(),
  savedReader: vi.fn<() => string | null>(),
  saveReader: vi.fn<(id: string) => void>(),
  homeTill: vi.fn<() => HomeTillInfo | null>(),
  returnToHomeTill: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('@sudosos/api', async (original) => {
  const actual = await original<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useTill: () => {
      const posSession = hooks.posSession();
      const overridePos = hooks.pointOfSale();
      return {
        posSession,
        pointOfSale:
          overridePos !== undefined
            ? overridePos
            : posSession.state === 'paired'
              ? posSession.pointOfSale
              : null,
        unpair: hooks.unpair,
        person: hooks.person(),
        visitId: 'visit-1',
        enter: hooks.enter,
        leave: hooks.leave,
        work: hooks.work(),
        homeTill: hooks.homeTill(),
        setCurrentAsHomeTill: vi.fn(() => true),
        clearHomeTill: vi.fn(),
        returnToHomeTill: hooks.returnToHomeTill,
      };
    },
    useTillSignIn: (posId: number) => ({
      signIn: (credentials: TillCredentials) => hooks.signIn(posId, credentials),
    }),
    useTillAssociates: () => ({ load: hooks.associates }),
    useOwnTills: (person: TillPerson) => hooks.ownTills(person),
    useSwitchTill: () => ({ mutateAsync: hooks.switchTill }),
    useLinkCard: () => ({ mutateAsync: hooks.linkCard, reset: hooks.linkCardReset }),
    usePublicBanners: () => ({ data: undefined }),
    useCardReaders: (enabled: boolean) => ({
      readers: enabled ? hooks.cardReaders() : [],
      isLoading: false,
      refetch: vi.fn(),
    }),
    readSavedCardReader: () => hooks.savedReader(),
    saveCardReader: (id: string) => hooks.saveReader(id),
    useTillPerson: (options: { lifetime: 'idle' | 'renewed'; onIdle?: () => void }) => {
      const [local, setLocal] = useState<TillPerson | null>(() => hooks.staffedPerson());
      actual.useIdleTimer({
        enabled: local !== null && options.lifetime === 'idle',
        endsAt: local?.endsAt,
        onIdle: () => {
          hooks.staffedLeave();
          setLocal(null);
          options.onIdle?.();
        },
      });
      return {
        person: local,
        enter: (next: TillPerson) => {
          hooks.staffedEnter(next);
          setLocal(next);
        },
        leave: () => {
          hooks.staffedLeave();
          setLocal(null);
        },
      };
    },
  };
});

const i18n = createSudososI18n({
  en: { 'operator-unlock': en },
  nl: { 'operator-unlock': nl },
});

const NOW = new Date('2026-12-24T12:00:00Z');

function makePerson(input: {
  id?: number;
  organs?: Array<{ id: number; deleted?: boolean }>;
  admin?: boolean;
  active?: boolean;
} = {}): TillPerson {
  const { id = 9, organs = [{ id: 1, deleted: false }], admin = false, active = true } = input;
  return {
    token: `token-${id}`,
    user: { id, firstName: 'Anna', lastName: 'Member', active },
    organs,
    permissions: admin
      ? [{ action: 'authenticate', relation: 'all', resource: 'User', attributes: ['pointOfSale'] }]
      : [{ action: 'authenticate', relation: 'organ', resource: 'User', attributes: ['pointOfSale'] }],
    acceptedToS: 'ACCEPTED',
    endsAt: Date.now() + 3_600_000,
  } as unknown as TillPerson;
}

function makePos(useAuthentication: boolean, ownerId = 1): PosSession {
  return {
    state: 'paired',
    pointOfSale: {
      id: 5,
      name: 'Bar',
      useAuthentication,
      owner: { id: ownerId, firstName: 'Borrelcommissie', lastName: '' },
    },
  } as PosSession;
}

const barTill = {
  id: 5,
  name: 'Bar',
  useAuthentication: true,
  owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
} as PointOfSaleResponse;
const terraceTill = {
  id: 7,
  name: 'Terrace',
  useAuthentication: false,
  owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
} as PointOfSaleResponse;

function DialogButtons({ openSettings, openLinkCard, requestSignIn }: TillWorkspaceProps) {
  const covered = useIsCovered();
  return (
    <main data-sudosos-till-card={covered ? undefined : ''}>
      <div data-sudosos-till-pane={covered ? undefined : ''}>
        <p>This till is open</p>
        <button aria-label="Settings" onClick={openSettings} type="button" />
        <button aria-label="Link card" onClick={openLinkCard} type="button" />
        <button aria-label="Request sign in" onClick={requestSignIn} type="button" />
      </div>
      <aside data-sudosos-till-rail={covered ? undefined : ''} />
    </main>
  );
}

let host: HTMLDivElement;
let root: Root;

function render(
  posSession: PosSession,
  person: TillPerson | null,
  pointOfSaleOverride?: PointOfSaleWithContainersResponse | null,
) {
  hooks.posSession.mockReturnValue(posSession);
  hooks.pointOfSale.mockReturnValue(pointOfSaleOverride);
  hooks.person.mockReturnValue(person);
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <TillHomeView Workspace={DialogButtons} />
      </I18nextProvider>,
    );
  });
}

function buttonByText(text: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((btn) => btn.textContent?.includes(text));
}

function keyButton(key: string): HTMLButtonElement {
  const match = document.querySelector<HTMLButtonElement>(`button[data-key="${key}"]`);
  if (!match) throw new Error(`No keypad button "${key}"`);
  return match;
}

function tapKeys(keys: string) {
  for (const key of keys) {
    act(() => {
      const target = keyButton(key);
      target.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
      target.click();
    });
  }
}

function tapCard(code: string) {
  act(() => {
    for (const key of ['n', 'f', 'c', ...code, 'Enter']) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }
  });
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hooks.staffedPerson.mockReturnValue(null);
  hooks.work.mockReturnValue('none');
  hooks.ownTills.mockReturnValue({
    tills: [barTill, terraceTill],
    isError: false,
    refetch: vi.fn(),
  });
  hooks.switchTill.mockResolvedValue(undefined);
  hooks.linkCard.mockResolvedValue(undefined);
  hooks.cardReaders.mockReturnValue([]);
  hooks.savedReader.mockReturnValue(null);
  hooks.homeTill.mockReturnValue(null);
  hooks.returnToHomeTill.mockResolvedValue(true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Settings and linking a card', () => {
  it('marks the current till on a self-service till and switches without confirmation, ignoring double taps', async () => {
    let finishSwitch!: () => void;
    hooks.switchTill.mockReturnValue(
      new Promise<void>((resolve) => {
        finishSwitch = resolve;
      }),
    );

    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });

    const currentBtn = buttonByText('Bar')!;
    expect(currentBtn.disabled).toBe(true);
    expect(currentBtn.getAttribute('aria-current')).toBe('true');

    const terraceBtn = buttonByText('Terrace')!;
    expect(terraceBtn.disabled).toBe(false);
    act(() => {
      terraceBtn.click();
      terraceBtn.click();
    });
    expect(hooks.switchTill).toHaveBeenCalledTimes(1);
    expect(hooks.switchTill).toHaveBeenCalledWith(7);

    await act(async () => {
      finishSwitch();
    });
    expect(hooks.leave).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows a failure message and keeps the dialog open when switching fails', async () => {
    hooks.switchTill.mockRejectedValue(new ApiError(500, 'Boom'));
    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    act(() => {
      buttonByText('Terrace')!.click();
    });
    await flush();
    expect(document.body.textContent).toContain('Could not switch till. Try again.');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(hooks.leave).not.toHaveBeenCalled();
  });

  it('shows an empty message for someone in no organ who cannot unpair', () => {
    hooks.ownTills.mockReturnValue({ tills: [], isError: false, refetch: vi.fn() });
    render(makePos(true, 99), makePerson({ organs: [] }));
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('You have no tills to manage');
    expect(buttonByText('Unpair this till')).toBeUndefined();
  });

  it('offers only Unpair this till for an admin in no organ', () => {
    hooks.ownTills.mockReturnValue({ tills: [], isError: false, refetch: vi.fn() });
    render(makePos(true, 99), makePerson({ organs: [], admin: true }));
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).not.toContain('Switch till');
    expect(buttonByText('Unpair this till')).toBeDefined();
  });

  it('asks for confirmation before unpairing, supports Cancel, and unpairs on confirm', () => {
    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    act(() => {
      buttonByText('Unpair this till')!.click();
    });
    expect(document.body.textContent).toContain(
      'This till stops working until someone pairs it again with a phone.',
    );

    act(() => {
      buttonByText('Cancel')!.click();
    });
    expect(hooks.unpair).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Switch till');

    act(() => {
      buttonByText('Unpair this till')!.click();
    });
    act(() => {
      buttonByText('Unpair this till')!.click();
    });
    expect(hooks.unpair).toHaveBeenCalledTimes(1);
  });

  it('shows Try again when loading tills fails while still offering unpairing', () => {
    const refetch = vi.fn();
    hooks.ownTills.mockReturnValue({ tills: undefined, isError: true, refetch });
    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('Could not load your tills.');
    expect(buttonByText('Unpair this till')).toBeDefined();
    act(() => {
      buttonByText('Try again')!.click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('asks for a sign-in on a staffed till and closes Settings after 30 s idle without closing the till', async () => {
    const anna = makePerson();
    hooks.signIn.mockResolvedValue(anna);
    render(makePos(false), anna);

    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('Sign in for settings');

    tapCard('card123');
    await flush();
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'card', code: 'card123' });
    expect(document.body.textContent).toContain('Switch till');

    await flush(30_000);
    expect(hooks.staffedLeave).toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hooks.leave).not.toHaveBeenCalled();
    expect(host.textContent).toContain('This till is open');
  });

  it('links a card, ignores taps while linking, reports duplicate cards, accepts a second card afterwards, and closes', async () => {
    let finishFirst!: (error: unknown) => void;
    hooks.linkCard
      .mockReturnValueOnce(
        new Promise<void>((_, reject) => {
          finishFirst = reject;
        }),
      )
      .mockResolvedValueOnce(undefined);

    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Link card"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain(
      'Tap your new card. A card you linked before stops working.',
    );

    tapCard('dup01');
    expect(document.body.textContent).toContain('One moment.');
    tapCard('ignored');
    expect(hooks.linkCard).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishFirst(new ApiError(409, 'Conflict', { code: 'NFC_ALREADY_IN_USE' }));
    });
    expect(document.body.textContent).toContain('This card is already in use.');
    expect(hooks.linkCardReset).toHaveBeenCalledTimes(1);

    tapCard('new02');
    await flush();
    expect(document.body.textContent).toContain('Card linked');
    expect(hooks.linkCard).toHaveBeenNthCalledWith(2, 'new02');
    expect(hooks.linkCardReset).toHaveBeenCalledTimes(2);

    act(() => {
      buttonByText('Close')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows loading skeletons while tills load and an empty list when an organ member has no tills', () => {
    hooks.ownTills.mockReturnValue({ tills: undefined, isError: false, refetch: vi.fn() });
    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('Loading tills');

    hooks.ownTills.mockReturnValue({ tills: [], isError: false, refetch: vi.fn() });
    render(makePos(true), makePerson());
    expect(document.body.textContent).toContain('You have no tills to manage');
    expect(buttonByText('Unpair this till')).toBeDefined();
  });

  it('auto-progresses four-digit and five-digit member numbers, supports E mode, shows errors, and closes via the dialog Close button', async () => {
    const anna = makePerson();
    let finishPending!: (value: TillPerson) => void;
    hooks.signIn
      .mockRejectedValueOnce(new ApiError(401, 'Invalid', { code: 'INVALID_CREDENTIALS' }))
      .mockReturnValueOnce(
        new Promise<TillPerson>((resolve) => {
          finishPending = resolve;
        }),
      );

    render(makePos(false), anna);
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });

    expect(document.body.textContent).toContain('Sign in for settings');
    expect(document.querySelector('[data-testid="keypad"]')).not.toBeNull();
    const numberField = () =>
      document.querySelector<HTMLButtonElement>('[data-testid="number-field"]')!;
    const pinField = () =>
      document.querySelector<HTMLButtonElement>('[data-testid="pin-field"]')!;

    expect(numberField().getAttribute('aria-pressed')).toBe('true');
    tapKeys('4567');
    expect(document.querySelector('[data-testid="number-value"]')?.textContent).toBe('4567');
    expect(numberField().getAttribute('aria-pressed')).toBe('false');
    expect(pinField().getAttribute('aria-pressed')).toBe('true');

    tapKeys('1111');
    await flush();
    expect(hooks.signIn).toHaveBeenNthCalledWith(1, 5, {
      method: 'member-pin',
      memberId: 4567,
      pin: '1111',
    });
    expect(document.body.textContent).toContain('Number or PIN is wrong');

    act(() => {
      numberField().click();
    });
    expect(numberField().getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).not.toContain('Number or PIN is wrong');

    act(() => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hooks.leave).not.toHaveBeenCalled();

    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    tapKeys('20010');
    expect(pinField().getAttribute('aria-pressed')).toBe('true');
    tapKeys('2468');
    expect(document.body.textContent).toContain('One moment.');
    expect(hooks.signIn).toHaveBeenNthCalledWith(2, 5, {
      method: 'member-pin',
      memberId: 20010,
      pin: '2468',
    });

    await act(async () => {
      finishPending(anna);
    });
    expect(document.body.textContent).toContain('Switch till');
  });

  it('supports E external user-id mode and shows refusal notices in the compact staffed sign-in dialog', async () => {
    const anna = makePerson();
    hooks.signIn.mockResolvedValueOnce(makePerson({ active: false })).mockResolvedValueOnce(anna);

    render(makePos(false), anna);
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });

    tapKeys('E42');
    expect(document.querySelector('[data-testid="number-value"]')?.textContent).toBe('E42');
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="pin-field"]')!.click();
    });
    tapKeys('2468');
    await flush();
    expect(hooks.signIn).toHaveBeenNthCalledWith(1, 5, {
      method: 'user-pin',
      userId: 42,
      pin: '2468',
    });
    expect(document.body.textContent).toContain(
      'Your account is not active, so you cannot buy here.',
    );

    act(() => {
      buttonByText('Close')!.click();
    });
    expect(document.body.textContent).not.toContain('Your account is not active');
  });

  it('keeps at most one view-transition marker per till layer across locked, unlocked, and kept-order states and handles unpaired tills', () => {
    render({ state: 'unpaired', lostPairing: false } as PosSession, null);
    expect(host.innerHTML).toBe('');

    const pos = makePos(false);
    render(pos, null);
    expect(host.querySelectorAll('[data-sudosos-till-card]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-lock-pad]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-pane]').length).toBe(0);
    expect(host.querySelectorAll('[data-sudosos-till-rail]').length).toBe(0);

    const anna = makePerson();
    hooks.work.mockReturnValue('order');
    render(pos, anna);
    expect(host.querySelectorAll('[data-sudosos-till-card]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-lock-pad]').length).toBe(0);
    expect(host.querySelectorAll('[data-sudosos-till-pane]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-rail]').length).toBe(1);

    render(pos, null);
    expect(host.querySelectorAll('[data-sudosos-till-card]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-lock-pad]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-pane]').length).toBe(0);
    expect(host.querySelectorAll('[data-sudosos-till-rail]').length).toBe(0);
    expect(host.querySelector('[data-testid="number-field"]')).not.toBeNull();
  });

  it('classifies lock and unlock view transitions when the browser supports view transition types', () => {
    const started: string[][] = [];
    let pendingUpdate: (() => void) | null = null;
    const originalCss = window.CSS;
    const originalStart = document.startViewTransition;
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: () => true },
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (options: { update: () => void; types?: string[] }) => {
        started.push(options.types ?? []);
        pendingUpdate = options.update;
        return {
          updateCallbackDone: Promise.resolve(),
          ready: Promise.resolve(),
          finished: Promise.resolve(),
          skipTransition: () => {},
        };
      },
    });

    try {
      const pos = makePos(false);
      const anna = makePerson();

      render({ state: 'unpaired', lostPairing: false } as PosSession, null);
      render(pos, null);
      expect(started).toEqual([]);

      render(pos, anna);
      expect(started).toEqual([['till-unlock']]);
      expect(host.querySelector('[data-testid="number-field"]')).not.toBeNull();
      act(() => {
        pendingUpdate?.();
      });
      expect(host.textContent).toContain('This till is open');

      hooks.work.mockReturnValue('order');
      render(pos, anna);
      expect(started).toEqual([['till-unlock']]);

      render(pos, null);
      expect(started).toEqual([['till-unlock'], ['till-lock']]);
      act(() => {
        pendingUpdate?.();
      });
      expect(host.querySelector('[data-testid="number-field"]')).not.toBeNull();

      render({ state: 'unpaired', lostPairing: false } as PosSession, null);
      expect(started).toEqual([['till-unlock'], ['till-lock']]);
      expect(host.innerHTML).toBe('');
    } finally {
      Object.defineProperty(window, 'CSS', { configurable: true, value: originalCss });
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: originalStart,
      });
    }
  });

  it('closes open dialogs when the till locks or goes offline, and forwards requestSignIn to leave', () => {
    const pos = makePos(true);
    const anna = makePerson();
    render(pos, anna);

    act(() => {
      (document.querySelector('button[aria-label="Request sign in"]') as HTMLButtonElement).click();
    });
    expect(hooks.leave).toHaveBeenCalledTimes(1);

    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    render(
      { state: 'offline' } as PosSession,
      anna,
      pos.state === 'paired' ? pos.pointOfSale : null,
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    render(pos, anna);
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    render(pos, null);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('[data-testid="number-field"]')).not.toBeNull();
  });

  it('lets an operator switch the saved card reader on a staffed till with multiple readers', () => {
    const anna = makePerson();
    hooks.staffedPerson.mockReturnValue(anna);
    hooks.savedReader.mockReturnValue('tmr_bar');
    hooks.cardReaders.mockReturnValue([
      {
        id: 'tmr_bar',
        name: 'Bar reader',
        lastSeenAt: '2026-12-24T12:00:00Z',
        available: true,
      },
      {
        id: 'tmr_terrace',
        name: 'Terrace reader',
        lastSeenAt: '2026-12-24T12:00:00Z',
        available: true,
      },
    ]);

    render(makePos(false), anna);
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });

    const area = document.querySelector('[data-testid="settings-readers-area"]');
    expect(area).not.toBeNull();
    expect(area?.textContent).toContain('Bar reader');
    expect(area?.textContent).toContain('Selected');
    expect(area?.textContent).toContain('Terrace reader');

    act(() => {
      buttonByText('Terrace reader')!.click();
    });
    expect(hooks.saveReader).toHaveBeenCalledWith('tmr_terrace');
  });

  it('shows the Return to home till banner only when overridden and handles success, failure, and double taps', async () => {
    hooks.homeTill.mockReturnValue(null);
    render(makePos(true), makePerson());
    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[data-testid="settings-home-till"]')).toBeNull();

    hooks.homeTill.mockReturnValue({
      id: 5,
      name: 'Bar',
      expiresAtSeconds: Math.floor(NOW.getTime() / 1000) + 86_400,
      isActive: true,
      nextResetAtMs: null,
    });
    render(makePos(true), makePerson());
    expect(document.querySelector('[data-testid="settings-home-till"]')).toBeNull();

    let finishReturn!: (ok: boolean) => void;
    hooks.returnToHomeTill
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          finishReturn = resolve;
        }),
      )
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('network'));

    hooks.homeTill.mockReturnValue({
      id: 9,
      name: 'Main Bar',
      expiresAtSeconds: Math.floor(NOW.getTime() / 1000) + 86_400,
      isActive: false,
      nextResetAtMs: NOW.getTime() + 12 * 3_600_000,
    });
    render(makePos(true), makePerson());

    const banner = document.querySelector('[data-testid="settings-home-till"]')!;
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain('Home till: Main Bar');
    expect(banner.textContent).toContain('Returns at 05:00');

    const returnBtn = buttonByText('Return to Main Bar')!;
    expect(returnBtn.disabled).toBe(false);
    act(() => {
      returnBtn.click();
      returnBtn.click();
    });
    expect(returnBtn.disabled).toBe(true);
    expect(hooks.returnToHomeTill).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishReturn(true);
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      (document.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click();
    });
    act(() => {
      buttonByText('Return to Main Bar')!.click();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="settings-home-till"]')!.textContent).toContain(
      'Home till pairing expired',
    );

    act(() => {
      buttonByText('Return to Main Bar')!.click();
    });
    await flush();
    expect(document.querySelector('[data-testid="settings-home-till"]')!.textContent).toContain(
      'Home till pairing expired',
    );
  });
});
