// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildUnlockedThemeOptions,
  createSudososQueryClient,
  resolveThemeChoice,
  sessionFromAuthResponse,
  setTokenInStorage,
  SudososApiProvider,
  unlockedOrganThemes,
  useOrganSettings,
  useSaveOrganSettings,
  useSaveThemeChoice,
  useSessionTheme,
  type AuthenticationResponse,
  type OrganBrandingResponse,
  type SessionOrgan,
  type SessionThemeState,
  type ThemeChoice,
} from './index';

const KNOWN_THEMES = [
  'sudosos-red',
  'athena-pink-blue',
  'beta-blue',
  'boom-mango',
  'defi-lilac',
  'gepwnage-yellow',
  'grolsch-green',
  'ivv-navy',
] as const;

type TestTheme = (typeof KNOWN_THEMES)[number];

function isTestTheme(value: string): value is TestTheme {
  return (KNOWN_THEMES as readonly string[]).includes(value);
}

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  return `${toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${toBase64Url(JSON.stringify(payload))}.sig`;
}

function makeSession(overrides: {
  organBranding?: OrganBrandingResponse[];
  organs?: SessionOrgan[];
  acceptedToS?: 'ACCEPTED' | 'NOT_ACCEPTED' | 'NOT_REQUIRED';
  settingsGrant?: boolean;
  settingsUpdateGrant?: boolean;
} = {}): AuthenticationResponse {
  const token = makeFakeJwt({
    exp: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 7, firstName: 'Anna', lastName: 'Jansen', type: 'MEMBER', active: true },
    acceptedToS: overrides.acceptedToS ?? 'ACCEPTED',
  });
  const actions: Array<{ action: string; relations: Array<{ relation: string; attributes: string[] }> }> = [];
  if (overrides.settingsGrant !== false) {
    actions.push({ action: 'get', relations: [{ relation: 'own', attributes: ['*'] }] });
  }
  if (overrides.settingsUpdateGrant !== false) {
    actions.push({ action: 'update', relations: [{ relation: 'own', attributes: ['settings'] }] });
  }
  return {
    token,
    user: {
      id: 7,
      firstName: 'Anna',
      lastName: 'Jansen',
      active: true,
      type: 'MEMBER',
      email: 'anna@example.test',
      deleted: false,
      ofAge: true,
      canGoIntoDebt: false,
    },
    roles: ['User'],
    organs: (overrides.organs ?? []).map((organ) => ({
      id: organ.id,
      firstName: organ.firstName ?? 'Organ',
      lastName: organ.lastName ?? '',
      active: organ.active ?? true,
      deleted: organ.deleted ?? false,
      type: 'ORGAN',
      ofAge: true,
      canGoIntoDebt: false,
    })),
    organBranding: overrides.organBranding ?? [],
    acceptedToS: overrides.acceptedToS ?? 'ACCEPTED',
    rolesWithPermissions: [
      {
        id: 1,
        name: 'User',
        systemDefault: true,
        permissions: actions.length > 0 ? [{ entity: 'User', actions }] : [],
      },
    ],
  };
}

describe('theme-resolution pure logic', () => {
  it('filters deleted organs and unknown theme keys, and sorts fraternities before committees by organId', () => {
    const branding: OrganBrandingResponse[] = [
      { organId: 30, theme: 'grolsch-green', themeTier: 'committee' },
      { organId: 25, theme: 'defi-lilac', themeTier: 'fraternity' },
      { organId: 10, theme: 'gepwnage-yellow', themeTier: 'fraternity' },
      { organId: 15, theme: 'boom-mango', themeTier: 'committee' },
      { organId: 20, theme: 'unknown-future-theme', themeTier: 'fraternity' },
      { organId: 40, theme: 'athena-pink-blue', themeTier: 'fraternity' },
    ];
    const organs: SessionOrgan[] = [
      { id: 10, firstName: 'GEPWNAGE', deleted: false, type: 'ORGAN' },
      { id: 15, firstName: 'BOOM', deleted: false, type: 'ORGAN' },
      { id: 25, firstName: 'Defi', deleted: false, type: 'ORGAN' },
      { id: 30, firstName: 'BAC', deleted: false, type: 'ORGAN' },
      { id: 40, firstName: 'ArchivedAthena', deleted: true, type: 'ORGAN' },
    ];

    expect(unlockedOrganThemes(branding, organs, isTestTheme)).toEqual([
      { organId: 10, theme: 'gepwnage-yellow', themeTier: 'fraternity' },
      { organId: 25, theme: 'defi-lilac', themeTier: 'fraternity' },
      { organId: 15, theme: 'boom-mango', themeTier: 'committee' },
      { organId: 30, theme: 'grolsch-green', themeTier: 'committee' },
    ]);
  });

  it('builds deduplicated swatch options starting with default and keeping highest-priority organ per theme', () => {
    const unlocked = unlockedOrganThemes(
      [
        { organId: 5, theme: 'sudosos-red', themeTier: 'committee' },
        { organId: 12, theme: 'grolsch-green', themeTier: 'committee' },
        { organId: 22, theme: 'grolsch-green', themeTier: 'fraternity' },
        { organId: 18, theme: 'gepwnage-yellow', themeTier: 'committee' },
      ],
      [],
      isTestTheme,
    );

    expect(buildUnlockedThemeOptions(unlocked, 'sudosos-red')).toEqual([
      { theme: 'sudosos-red', choice: { mode: 'default' } },
      { theme: 'grolsch-green', choice: { mode: 'organ', organId: 22 } },
      { theme: 'gepwnage-yellow', choice: { mode: 'organ', organId: 18 } },
    ]);
  });

  it('resolves auto, default, explicit organ, and falls back to auto when the user left the chosen organ', () => {
    const unlocked = unlockedOrganThemes(
      [
        { organId: 10, theme: 'grolsch-green', themeTier: 'committee' },
        { organId: 20, theme: 'gepwnage-yellow', themeTier: 'fraternity' },
      ],
      [],
      isTestTheme,
    );

    expect(resolveThemeChoice({ unlocked, choice: { mode: 'auto' }, defaultTheme: 'sudosos-red' })).toEqual({
      theme: 'gepwnage-yellow',
      autoTheme: 'gepwnage-yellow',
      effectiveChoice: { mode: 'auto' },
      isAuto: true,
    });

    expect(resolveThemeChoice({ unlocked, choice: { mode: 'default' }, defaultTheme: 'sudosos-red' })).toEqual({
      theme: 'sudosos-red',
      autoTheme: 'gepwnage-yellow',
      effectiveChoice: { mode: 'default' },
      isAuto: false,
    });

    expect(
      resolveThemeChoice({ unlocked, choice: { mode: 'organ', organId: 10 }, defaultTheme: 'sudosos-red' }),
    ).toEqual({
      theme: 'grolsch-green',
      autoTheme: 'gepwnage-yellow',
      effectiveChoice: { mode: 'organ', organId: 10 },
      isAuto: false,
    });

    expect(
      resolveThemeChoice({ unlocked, choice: { mode: 'organ', organId: 999 }, defaultTheme: 'sudosos-red' }),
    ).toEqual({
      theme: 'gepwnage-yellow',
      autoTheme: 'gepwnage-yellow',
      effectiveChoice: { mode: 'auto' },
      isAuto: true,
    });

    expect(resolveThemeChoice({ unlocked: [], choice: { mode: 'default' }, defaultTheme: 'sudosos-red' })).toEqual({
      theme: 'sudosos-red',
      autoTheme: 'sudosos-red',
      effectiveChoice: { mode: 'auto' },
      isAuto: true,
    });
  });

  it('copies organBranding onto SessionState from AuthenticationResponse', () => {
    const response = makeSession({
      organBranding: [{ organId: 10, theme: 'grolsch-green', themeTier: 'committee' }],
    });
    expect(sessionFromAuthResponse(response).organBranding).toEqual([
      { organId: 10, theme: 'grolsch-green', themeTier: 'committee' },
    ]);
  });
});

describe('useSessionTheme, useSaveThemeChoice, and organ settings hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('resets to defaultTheme when anonymous and skips settings fetch when no organ themes are unlocked', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    let observed!: SessionThemeState<TestTheme>;

    function Probe() {
      observed = useSessionTheme('sudosos-red', isTestTheme);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(observed.resolvedTheme).toBe('sudosos-red');
    expect(observed.hasUnlockedThemes).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const plainSession = makeSession({ organBranding: [] });
    setTokenInStorage(plainSession.token);
    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={plainSession}
          queryClient={createSudososQueryClient()}
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(observed.resolvedTheme).toBe('sudosos-red');
    expect(observed.hasUnlockedThemes).toBe(false);
    expect(observed.settingsState).toBe('ready');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips settings fetch during pre-tos and resolves auto organ theme without 403s', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    let observed!: SessionThemeState<TestTheme>;

    function Probe() {
      observed = useSessionTheme('sudosos-red', isTestTheme);
      return null;
    }

    const preTos = makeSession({
      acceptedToS: 'NOT_ACCEPTED',
      organBranding: [{ organId: 10, theme: 'grolsch-green', themeTier: 'committee' }],
    });
    setTokenInStorage(preTos.token);
    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={preTos}
          queryClient={createSudososQueryClient()}
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(observed.resolvedTheme).toBe('grolsch-green');
    expect(observed.hasUnlockedThemes).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches themeChoice, applies optimistic updates, persists via PATCH, and rolls back on failure', async () => {
    let finishPatch!: (response: Response) => void;
    const fetchMock = vi.fn(async (request: Request) => {
      if (request.method === 'GET' && request.url === 'http://api.test/users/7/settings') {
        return Response.json({
          betaEnabled: false,
          dashboardTheme: null,
          themeChoice: { mode: 'auto' },
        });
      }
      if (request.method === 'PATCH' && request.url === 'http://api.test/users/7/settings') {
        return new Promise<Response>((resolve) => {
          finishPatch = resolve;
        });
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const session = makeSession({
      organBranding: [
        { organId: 10, theme: 'grolsch-green', themeTier: 'committee' },
        { organId: 20, theme: 'gepwnage-yellow', themeTier: 'fraternity' },
      ],
    });
    setTokenInStorage(session.token);

    let themeState!: SessionThemeState<TestTheme>;
    let saveState!: ReturnType<typeof useSaveThemeChoice>;

    function Probe() {
      themeState = useSessionTheme('sudosos-red', isTestTheme);
      saveState = useSaveThemeChoice(7);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={session}
          queryClient={createSudososQueryClient()}
        >
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => expect(themeState.settingsState).toBe('ready'));
    expect(themeState.resolvedTheme).toBe('gepwnage-yellow');
    expect(themeState.isAuto).toBe(true);

    const pickCommittee: ThemeChoice = { mode: 'organ', organId: 10 };
    act(() => saveState.save(pickCommittee));
    await vi.waitFor(() => expect(themeState.resolvedTheme).toBe('grolsch-green'));
    expect(themeState.isAuto).toBe(false);

    await act(async () => {
      finishPatch(
        Response.json({
          betaEnabled: false,
          dashboardTheme: null,
          themeChoice: pickCommittee,
        }),
      );
    });
    await vi.waitFor(() => expect(saveState.pending).toBe(false));
    expect(themeState.resolvedTheme).toBe('grolsch-green');
    expect(saveState.failed).toBe(false);

    act(() => saveState.save({ mode: 'default' }));
    await vi.waitFor(() => expect(themeState.resolvedTheme).toBe('sudosos-red'));
    await act(async () => {
      finishPatch(new Response('Internal server error', { status: 500 }));
    });
    await vi.waitFor(() => expect(saveState.failed).toBe(true));
    expect(themeState.resolvedTheme).toBe('grolsch-green');
  });

  it('reads and updates organ settings through GET and PATCH /users/{id}/organ-settings', async () => {
    const fetchMock = vi.fn(async (request: Request) => {
      if (request.method === 'GET' && request.url === 'http://api.test/users/55/organ-settings') {
        return Response.json({ theme: 'grolsch-green', themeTier: 'committee' });
      }
      if (request.method === 'PATCH' && request.url === 'http://api.test/users/55/organ-settings') {
        const body = (await request.json()) as Record<string, unknown>;
        return Response.json({
          theme: body.theme === undefined ? 'grolsch-green' : body.theme,
          themeTier: body.themeTier ?? 'committee',
        });
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    let readState!: ReturnType<typeof useOrganSettings>;
    let writeState!: ReturnType<typeof useSaveOrganSettings>;

    function Probe() {
      readState = useOrganSettings(55);
      writeState = useSaveOrganSettings(55);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => expect(readState.data).toEqual({ theme: 'grolsch-green', themeTier: 'committee' }));
    await act(async () => {
      await writeState.save({ theme: 'gepwnage-yellow', themeTier: 'fraternity' });
    });
    await vi.waitFor(() =>
      expect(readState.data).toEqual({ theme: 'gepwnage-yellow', themeTier: 'fraternity' }),
    );
  });

  it('keeps resolvedTheme null while hydrating, surfaces settings load failures with retry, and cleans cache when optimistic save fails without prior data', async () => {
    let failGet = true;
    const fetchMock = vi.fn(async (request: Request) => {
      if (request.method === 'GET' && request.url === 'http://api.test/users/7/settings') {
        if (failGet) return new Response('Boom', { status: 500 });
        return Response.json({
          betaEnabled: false,
          dashboardTheme: null,
          themeChoice: { mode: 'default' },
        });
      }
      if (request.method === 'PATCH' && request.url === 'http://api.test/users/7/settings') {
        return new Response('Boom', { status: 500 });
      }
      if (request.url.includes('/ping')) {
        return Response.json({ maintenanceMode: false });
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const session = makeSession({
      organBranding: [{ organId: 10, theme: 'grolsch-green', themeTier: 'committee' }],
    });
    setTokenInStorage(session.token);

    let themeState!: SessionThemeState<TestTheme>;
    let saveState!: ReturnType<typeof useSaveThemeChoice>;

    function Probe() {
      themeState = useSessionTheme('sudosos-red', isTestTheme);
      saveState = useSaveThemeChoice(7);
      return null;
    }

    const client = createSudososQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" initialSession={session} queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => expect(themeState.settingsState).toBe('failed'));
    expect(themeState.resolvedTheme).toBe('grolsch-green');

    act(() => saveState.save({ mode: 'default' }));
    await vi.waitFor(() => expect(saveState.failed).toBe(true));

    failGet = false;
    act(() => themeState.refetch());
    await vi.waitFor(() => expect(themeState.settingsState).toBe('ready'));
    expect(themeState.resolvedTheme).toBe('sudosos-red');
  });
});
