// @vitest-environment happy-dom
import type { BannerResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleBackofficeRouteTree, createBackofficeRouteTrees } from '../../../route-trees';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';
import { BannersView } from './BannersView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  can: vi.fn(),
  bannersQuery: vi.fn(),
  bannerQuery: vi.fn(),
  createMutateAsync: vi.fn(),
  updateMutateAsync: vi.fn(),
  deleteMutateAsync: vi.fn(),
  uploadMutateAsync: vi.fn(),
  deletePending: false,
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
  refetch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useBanners: (...args: unknown[]) => mocks.bannersQuery(...args),
  useBanner: (...args: unknown[]) => mocks.bannerQuery(...args),
  useCreateBanner: () => ({ mutateAsync: mocks.createMutateAsync }),
  useUpdateBanner: () => ({ mutateAsync: mocks.updateMutateAsync }),
  useDeleteBanner: () => ({ mutateAsync: mocks.deleteMutateAsync, isPending: mocks.deletePending }),
  useUploadBannerImage: () => ({ mutateAsync: mocks.uploadMutateAsync }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
}));

vi.mock('../components/BannerImageField', () => ({
  BannerImageField: ({
    description,
    enlargeLabel,
    error,
    existingUrl,
    id,
    label,
    onEnlarge,
    onFileChange,
  }: {
    description: string;
    enlargeLabel?: string;
    error?: string | null;
    existingUrl?: string | null;
    id: string;
    label: string;
    onEnlarge?: (url: string) => void;
    onFileChange: (file: File | null) => void;
  }) => (
    <div>
      {error ? <p>{error}</p> : null}
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
        type="file"
      />
      <p>{description}</p>
      {existingUrl ? (
        <>
          <img alt="" src={existingUrl} />
          <button onClick={() => onEnlarge?.(existingUrl)} type="button">
            {enlargeLabel}
          </button>
        </>
      ) : null}
      <button
        onClick={() => onFileChange(new File(['image'], 'banner.png', { type: 'image/png' }))}
        type="button"
      >
        Pick image
      </button>
    </div>
  ),
}));

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

const BANNERS: BannerResponse[] = [
  {
    id: 1,
    name: 'Lunch deal',
    image: 'current.png',
    duration: 10,
    active: true,
    startDate: '2020-01-01T10:00:00.000Z',
    endDate: '2099-01-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 2,
    name: 'Future promo',
    duration: 15,
    active: false,
    startDate: '2099-06-01T10:00:00.000Z',
    endDate: '2099-07-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
];

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function findTriggerByLabel(labelText: string, container: ParentNode = document.body): HTMLElement {
  const label = [...container.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const forId = label?.getAttribute('for');
  if (!forId) throw new Error(`Label "${labelText}" not found`);
  const trigger = container.querySelector<HTMLElement>(`[id="${forId}"]`);
  if (!trigger) throw new Error(`Control for label "${labelText}" not found`);
  return trigger;
}

function selectOptionByLabel(labelText: string, optionText: string) {
  const trigger = findTriggerByLabel(labelText);
  act(() => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim() === optionText,
  );
  if (!option) throw new Error(`Option "${optionText}" not found for "${labelText}"`);
  act(() => {
    option.click();
  });
}

function buttonByText(text: string, container: ParentNode = document.body): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === text,
  );
}

function rowByName(name: string): HTMLTableRowElement {
  const row = [...host.querySelectorAll('tbody tr')].find((candidate) =>
    candidate.textContent?.includes(name),
  );
  if (!row) throw new Error(`Row "${name}" not found`);
  return row as HTMLTableRowElement;
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function loadedQuery(records: BannerResponse[] = BANNERS, pagination = { count: BANNERS.length }) {
  return {
    isPending: false,
    isError: false,
    isFetching: false,
    data: { _pagination: pagination, records },
    refetch: mocks.refetch,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.deletePending = false;
  mocks.search = {};
  mocks.can.mockReturnValue(true);
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN' },
    organs: [],
    can: (...args: unknown[]) => mocks.can(...args),
  });
  mocks.bannersQuery.mockReturnValue(loadedQuery());
  mocks.bannerQuery.mockReturnValue({ data: undefined });
  mocks.createMutateAsync.mockResolvedValue({ ...BANNERS[0], id: 5, name: 'Created' });
  mocks.updateMutateAsync.mockResolvedValue(BANNERS[0]);
  mocks.deleteMutateAsync.mockResolvedValue(undefined);
  mocks.uploadMutateAsync.mockResolvedValue(undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('BannersView', () => {
  it('shows a no-access alert when the session cannot read banners', () => {
    mocks.can.mockImplementation((action: string) => action !== 'get');
    render(<BannersView />);

    expect(host.textContent).toContain('No access to banners');
    expect(host.textContent).toContain('Your account does not have permission to view banners.');
    expect(mocks.bannersQuery).not.toHaveBeenCalled();
  });

  it('renders loading and failed states and retries from the error state', () => {
    mocks.bannersQuery.mockReturnValue({
      isPending: true,
      isError: false,
      isFetching: true,
      data: undefined,
      refetch: mocks.refetch,
    });
    render(<BannersView />);
    expect(host.querySelector('[data-testid="banners-table-card-loading"]')).not.toBeNull();
    expect(host.querySelector('tbody')?.querySelectorAll('tr')).toHaveLength(3);

    mocks.bannersQuery.mockReturnValue({
      isPending: false,
      isError: true,
      isFetching: false,
      data: undefined,
      error: new Error('Request failed with status 503'),
      refetch: mocks.refetch,
    });
    render(<BannersView />);
    expect(host.querySelector('[data-testid="banners-table-card-error"]')?.textContent).toContain(
      'Could not load banners.',
    );
    expect(host.querySelector('[data-testid="banners-table-card-error"]')?.textContent).toContain(
      'Request failed with status 503',
    );

    const retry = buttonByText('Try again', host);
    act(() => retry?.click());
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it('browses, filters, paginates, enlarges and deletes banners', async () => {
    const baseSearch = {
      active: 'true',
      expired: 'false',
      order: 'DESC',
      page: '2',
      pageSize: '10',
    };
    const renderWithSearch = (patch: Record<string, unknown> = {}) => {
      mocks.search = { ...baseSearch, ...patch };
      render(<BannersView />);
    };
    mocks.bannersQuery.mockReturnValue(loadedQuery(BANNERS, { count: 30 }));
    renderWithSearch();

    expect(mocks.bannersQuery).toHaveBeenCalledWith({
      active: true,
      expired: false,
      order: 'DESC',
      skip: 10,
      take: 10,
    });
    expect(host.textContent).toContain('Lunch deal');
    expect(host.textContent).toContain('Visible in POS');
    expect(host.textContent).toContain('Future promo');

    selectOptionByLabel('Active', 'No');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ active: 'false', page: undefined }),
      resetScroll: false,
    });
    renderWithSearch({ active: 'false' });
    selectOptionByLabel('Active', 'Yes');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ active: 'true' }),
      resetScroll: false,
    });
    renderWithSearch({ active: 'true' });
    selectOptionByLabel('Active', 'Any');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ active: undefined }),
      resetScroll: false,
    });

    renderWithSearch({ expired: 'true' });
    selectOptionByLabel('Expired', 'No');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ expired: 'false' }),
      resetScroll: false,
    });
    renderWithSearch({ expired: 'false' });
    selectOptionByLabel('Expired', 'Yes');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ expired: 'true' }),
      resetScroll: false,
    });
    renderWithSearch({ expired: 'true' });
    selectOptionByLabel('Expired', 'Any');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ expired: undefined }),
      resetScroll: false,
    });

    renderWithSearch({ order: 'DESC' });
    selectOptionByLabel('Order', 'Oldest first');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ order: 'ASC' }),
      resetScroll: false,
    });
    renderWithSearch({ order: 'ASC' });
    selectOptionByLabel('Order', 'Newest first');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ order: undefined }),
      resetScroll: false,
    });

    renderWithSearch();
    act(() => buttonByText('Previous', host)?.click());
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ page: undefined }),
      resetScroll: false,
    });
    renderWithSearch({ page: undefined });
    act(() => buttonByText('Next', host)?.click());
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/operations/banners',
      search: expect.objectContaining({ page: '2' }),
      resetScroll: false,
    });

    const enlarge = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Enlarge Lunch deal"]',
    );
    act(() => enlarge?.click());
    expect(document.body.querySelector('img[src="/static/banners/current.png"]')).not.toBeNull();
    const closeEnlarged = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]',
    );
    act(() => closeEnlarged?.click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    const deleteButton = buttonByText('Delete', rowByName('Lunch deal'));
    act(() => deleteButton?.click());
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Delete this banner and its image?',
    );
    mocks.deletePending = true;
    render(<BannersView />);
    const pendingDialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(buttonByText('Delete', pendingDialog())?.getAttribute('aria-disabled')).toBe('true');
    expect(
      [...pendingDialog().querySelectorAll('button')].filter(
        (button) => button.textContent?.trim() === 'Cancel',
      ).every((button) => button.disabled),
    ).toBe(true);
    act(() => {
      pendingDialog().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    mocks.deletePending = false;
    render(<BannersView />);
    const cancelButtons = [...document.body.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Cancel',
    );
    act(() => cancelButtons.at(-1)?.click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.deleteMutateAsync).not.toHaveBeenCalled();

    act(() => buttonByText('Delete', rowByName('Lunch deal'))?.click());
    mocks.deleteMutateAsync.mockRejectedValueOnce(new Error('Could not delete banner'));
    const confirmDelete = () => {
      const dialog = document.body.querySelector('[role="dialog"]');
      const button = dialog ? buttonByText('Delete', dialog) : undefined;
      act(() => button?.click());
    };
    confirmDelete();
    await flushMicrotasks();
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not delete banner',
    );

    mocks.deleteMutateAsync.mockResolvedValueOnce(undefined);
    confirmDelete();
    await flushMicrotasks();
    expect(mocks.deleteMutateAsync).toHaveBeenCalledWith(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('validates, creates, reports server errors and retries a failed image upload', async () => {
    mocks.bannerQuery.mockReturnValue({
      data: { ...BANNERS[0], id: 5, name: 'Created', image: 'uploaded.png' },
    });
    render(<BannersView />);

    act(() => buttonByText('New banner', host)?.click());
    const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog().textContent).toContain('Create banner');
    expect(dialog().textContent).toContain(
      'A banner appears in the POS only when it is active, within its start/end window, and has an image.',
    );

    const form = dialog().querySelector('form') as HTMLFormElement;
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(dialog().textContent).toContain('Name is required.');
    expect(mocks.createMutateAsync).not.toHaveBeenCalled();

    const nameInput = dialog().querySelector<HTMLInputElement>('#banner-name')!;
    const durationInput = dialog().querySelector<HTMLInputElement>('#banner-duration')!;
    setInputValue(nameInput, 'Created');
    setInputValue(durationInput, '0');
    setInputValue(dialog().querySelector<HTMLInputElement>('#banner-start')!, '');
    setInputValue(dialog().querySelector<HTMLInputElement>('#banner-end')!, '');
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(dialog().textContent).toContain('Duration must be a positive whole number of seconds.');
    expect(dialog().textContent).toContain('Start date is required.');
    expect(dialog().textContent).toContain('End date is required.');
    expect(mocks.createMutateAsync).not.toHaveBeenCalled();

    setInputValue(durationInput, '12');
    setInputValue(dialog().querySelector<HTMLInputElement>('#banner-start')!, '2099-01-01T10:00');
    setInputValue(dialog().querySelector<HTMLInputElement>('#banner-end')!, '2099-01-02T10:00');
    act(() => dialog().querySelector<HTMLButtonElement>('#banner-active')?.click());

    mocks.createMutateAsync.mockRejectedValueOnce({
      message: 'Validation failed',
      details: { valid: false, errors: ['name: Server rejected name.'] },
    });
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(dialog().textContent).toContain('name: Server rejected name.');
    expect(dialog().textContent).toContain('Server rejected name.');
    expect(dialog().querySelector<HTMLInputElement>('#banner-name')?.value).toBe('Created');

    act(() => buttonByText('Pick image', dialog())?.click());
    mocks.createMutateAsync.mockResolvedValueOnce({ ...BANNERS[0], id: 5, name: 'Created' });
    mocks.uploadMutateAsync.mockRejectedValueOnce(new Error('Upload failed'));
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(dialog().textContent).toContain('Upload failed');
    expect(mocks.createMutateAsync).toHaveBeenCalledWith({
      name: 'Created',
      duration: 12,
      active: false,
      startDate: new Date('2099-01-01T10:00').toISOString(),
      endDate: new Date('2099-01-02T10:00').toISOString(),
    });

    mocks.updateMutateAsync.mockResolvedValueOnce({ ...BANNERS[0], id: 5, name: 'Created' });
    mocks.uploadMutateAsync.mockResolvedValueOnce(undefined);
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      id: 5,
      body: expect.objectContaining({ name: 'Created' }),
    });
    expect(mocks.uploadMutateAsync).toHaveBeenCalledWith({
      id: 5,
      file: expect.any(File),
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('edits a banner, enlarges its image and can cancel the form', async () => {
    render(<BannersView />);

    act(() => buttonByText('Edit', rowByName('Lunch deal'))?.click());
    const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog().textContent).toContain('Edit banner');
    expect(dialog().querySelector<HTMLInputElement>('#banner-name')?.value).toBe('Lunch deal');

    const enlargePreview = [...dialog().querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Enlarge Lunch deal',
    );
    act(() => enlargePreview?.click());
    expect(document.body.querySelector('img[src="/static/banners/current.png"]')).not.toBeNull();
    const closePreview = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
      .filter((button) => button.getAttribute('aria-label') === 'Close')
      .at(-1);
    act(() => closePreview?.click());
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1);

    setInputValue(
      dialog().querySelector<HTMLInputElement>('#banner-name')!,
      'Updated lunch',
    );
    const form = dialog().querySelector('form') as HTMLFormElement;
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      id: 1,
      body: expect.objectContaining({ name: 'Updated lunch', duration: 10 }),
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => buttonByText('Edit', rowByName('Future promo'))?.click());
    const closeButton = [...dialog().querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === 'Close',
    );
    act(() => closeButton?.click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => buttonByText('Edit', rowByName('Future promo'))?.click());
    const cancel = [...dialog().querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Cancel',
    );
    act(() => cancel.at(-1)?.click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps the form open while it saves', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocks.updateMutateAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<BannersView />);
    act(() => buttonByText('Edit', rowByName('Lunch deal'))?.click());
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    act(() => {
      dialog
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(buttonByText('Cancel', dialog)?.disabled).toBe(true);
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    finish(BANNERS[0]);
    await flushMicrotasks();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('hides image upload for update-only roles and skips PATCH on create-only image retry', async () => {
    mocks.can.mockImplementation((action: string) => action === 'get' || action === 'update');
    render(<BannersView />);
    act(() => buttonByText('Edit', rowByName('Lunch deal'))?.click());
    const editDialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(editDialog.querySelector('#banner-image')).toBeNull();
    act(() => buttonByText('Cancel', editDialog)?.click());

    mocks.can.mockImplementation((action: string) => action === 'get' || action === 'create');
    render(<BannersView />);
    act(() => buttonByText('New banner', host)?.click());
    const createDialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    setInputValue(createDialog().querySelector<HTMLInputElement>('#banner-name')!, 'Create only');
    setInputValue(createDialog().querySelector<HTMLInputElement>('#banner-start')!, '2099-01-01T10:00');
    setInputValue(createDialog().querySelector<HTMLInputElement>('#banner-end')!, '2099-01-02T10:00');
    act(() => buttonByText('Pick image', createDialog())?.click());

    mocks.createMutateAsync.mockResolvedValueOnce({ ...BANNERS[0], id: 9, name: 'Create only' });
    mocks.uploadMutateAsync.mockRejectedValueOnce(new Error('Image rejected'));
    const form = createDialog().querySelector('form') as HTMLFormElement;
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(createDialog().textContent).toContain('Image rejected');

    mocks.uploadMutateAsync.mockResolvedValueOnce(undefined);
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flushMicrotasks();
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
    expect(mocks.uploadMutateAsync).toHaveBeenLastCalledWith({ id: 9, file: expect.any(File) });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('operations routes', () => {
  it('registers the guarded navigation item and validates banner search params', () => {
    expect(navItems).toHaveLength(3);
    const item = navItems.find((candidate) => candidate.id === 'banners')!;
    expect(item).toBeDefined();
    expect(item.domain).toBe('operations');
    expect(item.to).toBe('/operations/banners');
    expect(item.labelKey).toBe('operations.banners.nav');
    expect(
      item.isAllowed({
        user: { id: 1, type: 'LOCAL_ADMIN' },
        token: 'tok',
        can: (action, _relation, resource) => action === 'get' && resource === 'Banner',
      }),
    ).toBe(true);
    expect(
      item.isAllowed({
        user: { id: 1, type: 'LOCAL_USER' },
        token: 'tok',
        can: (_action, _relation, resource) => resource === 'Maintenance',
      }),
    ).toBe(false);
    expect(
      item.isAllowed({
        user: { id: 1, type: 'MEMBER' },
        token: 'tok',
        can: () => false,
      }),
    ).toBe(false);

    const trees = createBackofficeRouteTrees();
    const routes = registerRoutes(trees);
    const routeTree = assembleBackofficeRouteTree(trees, routes);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/operations/banners'] }),
      context: undefined!,
    });
    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining(['/authenticated/operations/banners']),
    );
    const route = router.routesById['/authenticated/operations/banners'];
    const validate = route.options.validateSearch as (
      raw: Record<string, unknown>,
    ) => Record<string, string | undefined>;
    expect(validate({ active: 'true', order: 'ASC', page: '2', pageSize: '50' })).toEqual({
      active: 'true',
      expired: undefined,
      order: 'ASC',
      page: '2',
      pageSize: '50',
    });
    expect(validate({})).toEqual({
      active: undefined,
      expired: undefined,
      order: undefined,
      page: undefined,
      pageSize: undefined,
    });
  });
});
