import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { WrappedPageState } from '../hooks/page-state.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { wrappedYear, wrappedYearWithoutPurchases } from './wrapped-fixtures';
import { WrappedPage } from './WrappedPage';

const i18n = createSudososI18n({ en: { wrapped: en }, nl: { wrapped: nl } });
const onRetry = fn();
const onClose = fn();

interface PageStoryProps {
  state: WrappedPageState;
  retrying?: boolean;
}

function Page({ state, retrying = false }: PageStoryProps) {
  const [card, setCard] = useState<number | undefined>();
  return (
    <WrappedPage
      card={card}
      firstName="Anna"
      onCardChange={setCard}
      onClose={onClose}
      onRetry={onRetry}
      retrying={retrying}
      state={state}
    />
  );
}

function PageStory(props: PageStoryProps) {
  const [router] = useState(() => {
    const root = createRootRoute();
    const page = createRoute({ getParentRoute: () => root, path: '/', component: () => <Page {...props} /> });
    const profile = createRoute({ getParentRoute: () => root, path: '/profile', component: () => null });
    return createRouter({ routeTree: root.addChildren([page, profile]), history: createMemoryHistory() });
  });
  return (
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
}

const meta: Meta<typeof PageStory> = {
  title: 'Wallet/Wrapped/Page',
  component: PageStory,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone' } },
  beforeEach: async () => {
    onRetry.mockClear();
    onClose.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof PageStory>;

function showsText(text: string): Story['play'] {
  return async ({ canvasElement }) => {
    await waitFor(() => expect(within(canvasElement).getByText(text)).toBeVisible());
  };
}

export const Checking: Story = {
  name: 'Loading: is Wrapped switched on?',
  args: { state: { kind: 'checking' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('status')).toHaveTextContent('Loading');
    await expect(canvas.queryByText(/ready/)).toBeNull();
  },
};

export const Preparing: Story = {
  name: 'Loading: getting your Wrapped ready',
  args: { state: { kind: 'preparing' } },
  play: showsText('Getting your Wrapped ready'),
};

export const Loaded: Story = {
  args: { state: { kind: 'deck', wrapped: wrappedYear(), yearBefore: null } },
  play: showsText('Your 2027'),
};

export const QuietYear: Story = {
  name: 'Quiet year',
  args: { state: { kind: 'quiet', wrapped: wrappedYearWithoutPurchases() } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('It was a quiet year')).toBeVisible();
    await expect(canvas.getByText(/no purchases on your account in 2027/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Share' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Next' })).toBeNull();
  },
};

export const SwitchedOff: Story = {
  name: 'Wrapped is switched off',
  args: { state: { kind: 'off' } },
  play: showsText('Wrapped is not available right now'),
};

export const NeedsConsent: Story = {
  name: 'No permission to use the purchase history',
  args: { state: { kind: 'needsConsent' } },
  play: async ({ canvasElement }) => {
    const link = await within(canvasElement).findByRole('link', { name: 'Go to your profile' });
    await expect(link).toHaveAttribute('href', '/profile');
  },
};

export const Inactive: Story = {
  name: 'Inactive account',
  args: { state: { kind: 'inactive' } },
  play: showsText('Wrapped is only for active accounts'),
};

export const Failed: Story = {
  args: { state: { kind: 'failed', retry: 'wrapped' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Your Wrapped could not be loaded');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledOnce();
    await userEvent.keyboard('{Escape}');
    await expect(onClose).toHaveBeenCalledOnce();
  },
};

export const Retrying: Story = {
  name: 'Failed, trying again',
  args: { state: { kind: 'failed', retry: 'wrapped' }, retrying: true },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try again' }));
    await expect(onRetry).not.toHaveBeenCalled();
  },
};

const GALLERY: readonly WrappedPageState[] = [
  { kind: 'checking' },
  { kind: 'preparing' },
  { kind: 'quiet', wrapped: wrappedYearWithoutPurchases() },
  { kind: 'off' },
  { kind: 'needsConsent' },
  { kind: 'inactive' },
  { kind: 'failed', retry: 'wrapped' },
];

function StateGallery({ width, height }: { width: number; height: number }) {
  return (
    <div className="flex flex-wrap gap-4 p-4">
      {[...GALLERY, { kind: 'deck', wrapped: wrappedYear(), yearBefore: null } as const].map((state) => (
        <div className="overflow-hidden [&>div]:h-full [&>div]:p-0 [&>div>div]:size-full [&>div>div]:rounded-none" data-testid={state.kind} key={state.kind} style={{ width, height }}>
          <PageStory state={state} />
        </div>
      ))}
    </div>
  );
}

async function expectSameSize(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await canvas.findAllByRole('button', { name: /^(Next|Volgende)$/ });
  const sizeOf = (kind: string) => {
    const { width, height } = canvas.getByTestId(kind).querySelector('section')!.getBoundingClientRect();
    return { width, height };
  };
  await expect(sizeOf('checking')).toEqual(sizeOf('deck'));
  await expect(sizeOf('preparing')).toEqual(sizeOf('deck'));
}

const galleryParameters = { a11y: { config: { rules: [{ id: 'landmark-unique', enabled: false }] } } };

export const AllStates: Story = {
  name: 'All states, loading has the size of the deck (390 px phone)',
  globals: { viewport: { value: 'fullHd' } },
  parameters: galleryParameters,
  render: () => <StateGallery height={844} width={390} />,
  play: ({ canvasElement }) => expectSameSize(canvasElement),
};

export const AllStatesInDutch: Story = {
  name: 'All states in Dutch (320 px phone)',
  globals: { viewport: { value: 'fullHd' } },
  parameters: galleryParameters,
  render: () => <StateGallery height={568} width={320} />,
  beforeEach: async () => {
    await i18n.changeLanguage('nl');
  },
  play: ({ canvasElement }) => expectSameSize(canvasElement),
};
