import type { PermissionEntry, UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { SettingsCardProps } from '../components/SettingsCard';
import { TillCard } from '../components/TillCard';
import {
  inactiveNotice,
  profileSections,
  profileSectionsWhileLoading,
  type ProfileSections,
} from '../hooks/profile-sections.pure';
import { receiptsSetting } from '../hooks/receipts.pure';
import type { EmailChange } from '../hooks/useEmailChange';
import type { TillNotice } from '../hooks/useTillActions';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ProfilePage, type ProfilePageProps } from './ProfileView';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });

const buyer: PermissionEntry[] = [
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['pin', 'nfcCode'] },
  { action: 'delete', relation: 'own', resource: 'Authenticator', attributes: ['nfcCode'] },
  { action: 'get', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'UserDataExport', attributes: ['*'] },
];
const consentGrant: PermissionEntry = {
  action: 'update',
  relation: 'own',
  resource: 'User',
  attributes: ['extensiveDataProcessing'],
};
const passwordGrant: PermissionEntry = { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['password'] };
const emailGrant: PermissionEntry = { action: 'update', relation: 'own', resource: 'User', attributes: ['email'] };

function permissionsFor(type: string): PermissionEntry[] {
  if (type === 'MEMBER') return [...buyer, consentGrant];
  if (type === 'LOCAL_USER') return [...buyer, consentGrant, passwordGrant, emailGrant];
  return buyer;
}
const now = new Date('2026-12-17T12:00:00Z');
const MEMBER_ID = 4242;

const member: UserResponse = {
  id: MEMBER_ID,
  firstName: 'Anna',
  lastName: 'Jansen',
  type: 'MEMBER',
  memberId: 7001,
  email: 'anna.jansen@example.test',
  active: true,
  deleted: false,
  canGoIntoDebt: true,
  ofAge: true,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
};
const local: UserResponse = {
  ...member,
  id: 42,
  type: 'LOCAL_USER',
  memberId: undefined,
  firstName: 'Lars',
  lastName: 'Lokaal',
  email: 'lars@example.test',
  canGoIntoDebt: false,
  ofAge: false,
  expiryDate: '2027-01-26T12:00:00Z',
};
const invoice: UserResponse = { ...local, type: 'INVOICE', tosRequired: false, acceptedToS: 'NOT_REQUIRED', expiryDate: null };
const acceptance = { versionNumber: '1.0', acceptedAt: '2026-09-02T10:00:00Z' };
const onRetry = fn();
const ownReceipts = receiptsSetting([
  { type: 'own', checked: true, pending: false, failed: false },
  { type: 'chargedByOther', checked: false, pending: false, failed: false },
]);

function settingsFor(sections: ProfileSections, state: 'loading' | 'ready'): SettingsCardProps {
  const control = { open: false, onOpenChange: fn(), pending: false, failed: false };
  return {
    receipts: sections.showReceipts
      ? state === 'ready'
        ? { state, setting: ownReceipts, editable: sections.receiptsEditable, onChoose: fn() }
        : { state }
      : null,
    dataUse: {
      consent: sections.showConsent
        ? state === 'ready'
          ? { state, checked: true, pending: false, failed: false, confirming: false, onCheckedChange: fn(), onKeep: fn(), onStop: fn() }
          : { state }
        : null,
      dataExport: sections.showDataExport
        ? state === 'ready'
          ? { state, pending: false, failed: false, downloaded: false, onDownload: fn() }
          : { state }
        : null,
      payouts: sections.isMember || sections.showPassword,
      terms: sections.showTosRow ? (state === 'ready' ? { state, acceptance } : { state }) : null,
      onRetryTerms: fn(),
    },
    password: sections.showPassword ? { state, changed: false, password: { ...control, onSubmit: fn() } } : null,
    theme:
      state === 'ready'
        ? {
            state,
            theme: 'gepwnage-yellow',
            themes: ['sudosos-red', 'gepwnage-yellow', 'grolsch-green'],
            autoTheme: 'gepwnage-yellow',
            isAuto: true,
            editable: true,
            pending: false,
            failed: false,
            onChoose: fn(),
            onUseAutomatic: fn(),
          }
        : { state },
    version: null,
  };
}

function tillFor(sections: ProfileSections, state: 'loading' | 'ready', notice: TillNotice | null = null) {
  const control = { open: false, onOpenChange: fn(), pending: false, failed: false };
  return sections.showTill ? (
    <TillCard
      state={state}
      number={sections.number}
      isMember={sections.isMember}
      pin={{ ...control, onSubmit: fn() }}
      unlink={sections.showUnlink ? { ...control, onConfirm: fn() } : null}
      notice={notice}
    />
  ) : null;
}

function emailChangeFor(sections: ProfileSections, changedTo: string | null = null): EmailChange | null {
  return sections.showEmailChange
    ? { changedTo, dialog: { open: false, onOpenChange: fn(), pending: false, problem: null, onSubmit: fn() } }
    : null;
}

function loaded(user: UserResponse): ProfilePageProps {
  const sections = profileSections(user, permissionsFor(user.type));
  return {
    state: 'ready',
    user,
    sections,
    notice: inactiveNotice(user, now),
    emailChange: emailChangeFor(sections),
    onRetry,
    till: tillFor(sections, 'ready'),
    settings: settingsFor(sections, 'ready'),
  };
}

function loading(user: UserResponse): ProfilePageProps {
  const sections = profileSectionsWhileLoading({ id: user.id, type: user.type }, permissionsFor(user.type));
  return {
    state: 'loading',
    sections,
    notice: null,
    emailChange: emailChangeFor(sections),
    onRetry,
    till: tillFor(sections, 'loading'),
    settings: settingsFor(sections, 'loading'),
  };
}

function Routed({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const terms = createRoute({ getParentRoute: () => root, path: '/terms', component: () => null });
    const payouts = createRoute({ getParentRoute: () => root, path: '/payouts', component: () => null });
    return createRouter({
      routeTree: root.addChildren([home, terms, payouts]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return <RouterProvider router={router} />;
}

const meta: Meta<typeof ProfilePage> = {
  title: 'Wallet/Profile/ProfilePage',
  component: ProfilePage,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Routed>
          <Story />
        </Routed>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  globals: { viewport: { value: 'desktop' } },
  args: loaded(member),
  beforeEach: async () => {
    onRetry.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof ProfilePage>;

const card = (canvasElement: HTMLElement, title: string) =>
  within(canvasElement).getByRole('heading', { name: title, level: 2 }).parentElement!;

async function expectBeforeAnyClick(canvasElement: HTMLElement, name: string, email: string) {
  const details = within(card(canvasElement, 'Your details'));
  await expect(details.getByText(name)).toBeVisible();
  await expect(details.getByText(email)).toBeVisible();
  await expect(details.getByRole('button', { name: 'View account details' })).toHaveAttribute('aria-expanded', 'false');
  await expect(details.queryByText('Balance below €0.00')).toBeNull();
}

export const LoadedMember: Story = {
  name: 'Loaded: GEWIS member (laptop)',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();
    await expect(canvas.queryByText('GEWIS member account')).toBeNull();
    await expectBeforeAnyClick(canvasElement, 'Anna Jansen', 'anna.jansen@example.test');
    const till = within(card(canvasElement, 'Paying at the till'));
    await expect(canvas.getAllByText('7001')).toHaveLength(1);
    await expect(till.getByRole('term')).toHaveTextContent('Member number');
    await expect(till.getByRole('definition')).toHaveTextContent('7001');
    await expect(till.getByText('Type this number and your PIN.')).toBeVisible();
    await expect(till.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(till.getByRole('button', { name: 'Unlink card' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Email receipts/ })).toHaveAccessibleName(
      'Email receipts Only for my own purchases',
    );
    await expect(canvas.queryByRole('button', { name: /^Password/ })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Change email' })).toBeNull();
    await expect(canvasElement.innerHTML).not.toContain(String(MEMBER_ID));
    const detailsBox = card(canvasElement, 'Your details').getBoundingClientRect();
    const tillBox = card(canvasElement, 'Paying at the till').getBoundingClientRect();
    await expect(tillBox.top).toBe(detailsBox.top);
    await expect(tillBox.height).toBe(detailsBox.height);
    await expect(tillBox.left).toBeGreaterThan(detailsBox.right);
  },
};

export const LoadedMemberOnPhone: Story = {
  name: 'Loaded: GEWIS member (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('7001')).toBeVisible();
    const titles = canvas.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    await expect(titles).toEqual(['Your details', 'Paying at the till', 'My settings']);
    const number = canvas.getByText('7001').getBoundingClientRect();
    const instruction = canvas.getByText('Type this number and your PIN.').getBoundingClientRect();
    await expect(instruction.top).toBeGreaterThanOrEqual(number.bottom);
  },
};

export const DetailsExpanded: Story = {
  name: 'Loaded: member opens View account details',
  args: loaded({ ...member, nickname: 'Annie' }),
  play: async ({ canvasElement }) => {
    const details = within(card(canvasElement, 'Your details'));
    const more = details.getByRole('button', { name: 'View account details' });
    await userEvent.click(more);
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(details.getByText('Annie')).toBeVisible());
    await expect(details.getByText('Allowed')).toBeVisible();
    await expect(details.getByText('18 or older')).toBeVisible();
    await expect(details.getByText('This comes from the GEWIS member administration.')).toBeVisible();
    await expect(details.getByRole('link', { name: 'secretary@gewis.nl' })).toBeVisible();
  },
};

export const LoadedLocal: Story = {
  name: 'Loaded: local account (laptop)',
  args: loaded(local),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectBeforeAnyClick(canvasElement, 'Lars Lokaal', 'lars@example.test');
    await expect(canvas.getByText('Valid until January 26, 2027')).toBeVisible();
    const change = canvas.getByRole('button', { name: 'Change email' });
    await expect(change).toBeEnabled();
    await expect(change.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const till = within(card(canvasElement, 'Paying at the till'));
    await expect(till.getByRole('term')).toHaveTextContent('Number');
    await expect(till.getByRole('definition')).toHaveTextContent('E42');
    await expect(till.getByText(/Press E first/)).toHaveTextContent('Press E first, then type 42 and your PIN.');
    await expect(canvas.getByRole('button', { name: /^Password/ })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'View account details' }));
    await waitFor(() => expect(canvas.getByText('Not allowed')).toBeVisible());
    await expect(canvas.getByText(/To extend your account, email/)).toBeVisible();
  },
};

export const LoadedLocalOnPhone: Story = {
  name: 'Loaded: local account (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  args: loaded(local),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('E42')).toBeVisible();
  },
};

export const LoadedInvoice: Story = {
  name: 'Loaded: invoice account',
  args: loaded(invoice),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Your details' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Privacy/ })).toHaveAccessibleName(
      'Privacy Request your data or close your account',
    );
    await expect(canvas.queryByRole('button', { name: /^Data use/ })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /^Password/ })).toBeNull();
  },
};

export const NoEmail: Story = {
  name: 'Loaded: no email address',
  args: loaded({ ...member, email: '' }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/No email address on file/)).toBeVisible();
  },
};

export const InactiveMember: Story = {
  name: 'Inactive member',
  args: loaded({ ...member, active: false }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/Your account is inactive\./)).toBeVisible();
  },
};

export const InactiveLocal: Story = {
  name: 'Inactive local account',
  args: loaded({ ...local, active: false, expiryDate: '2026-11-30T12:00:00Z' }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/inactive since November 30, 2026/)).toBeVisible();
  },
};

export const Loading: Story = {
  args: loading(member),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Your details' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading profile');
    await expect(canvas.getByText('Type this number and your PIN.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'View account details' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: /^Email receipts/ })).toBeDisabled();
    await expect(canvas.queryByText('7001')).toBeNull();
  },
};

export const LoadingLocal: Story = {
  name: 'Loading: local account',
  args: loading(local),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Press E first/)).toBeVisible();
    await expect(canvas.queryByText('E42')).toBeNull();
  },
};

export const PinChanged: Story = {
  name: 'Loaded, right after the PIN changed',
  args: { ...loaded(member), till: tillFor(profileSections(member, permissionsFor('MEMBER')), 'ready', 'pinChanged') },
  play: async ({ canvasElement }) => {
    await expect(await within(card(canvasElement, 'Paying at the till')).findByRole('status')).toHaveTextContent(
      'Your PIN has changed. Use it at the till from now on.',
    );
  },
};

export const EmailChanged: Story = {
  name: 'Loaded, right after the email changed (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  args: {
    ...loaded({ ...local, email: 'a.very.long.address.of.a.local.account.holder@example.test' }),
    emailChange: emailChangeFor(
      profileSections(local, permissionsFor('LOCAL_USER')),
      'a.very.long.address.of.a.local.account.holder@example.test',
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(await within(card(canvasElement, 'Your details')).findByRole('status')).toHaveTextContent(
      'Your email has changed. Sign in with a.very.long.address.of.a.local.account.holder@example.test from now on.',
    );
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  },
};

export const Failed: Story = {
  args: {
    ...loading(member),
    state: 'failed',
    till: null,
    settings: {
      receipts: null,
      dataUse: { consent: null, dataExport: null, payouts: true, terms: null, onRetryTerms: fn() },
      password: null,
      theme: {
        state: 'ready',
        theme: 'gepwnage-yellow',
        themes: ['sudosos-red', 'gepwnage-yellow', 'grolsch-green'],
        autoTheme: 'gepwnage-yellow',
        isAuto: true,
        editable: true,
        pending: false,
        failed: false,
        onChoose: fn(),
        onUseAutomatic: fn(),
      },
      version: null,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Your profile could not be loaded.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Privacy/ })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Colour theme/ })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const LongDutchName: Story = {
  name: 'Loaded in Dutch with a long name (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  args: loaded({
    ...member,
    firstName: 'Alexandrina Wilhelmina',
    lastName: 'van Oldenbarnevelt-Tjarda van Starkenborgh',
    nickname: 'Lexie',
  }),
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('heading', { name: 'Je gegevens' })).toBeVisible();
      await expect(canvas.getByText('Typ dit nummer en je pincode.')).toBeVisible();
      await expect(canvas.getByRole('term')).toHaveTextContent('Lidnummer');
      await expect(canvas.getByRole('button', { name: 'Accountgegevens bekijken' })).toBeVisible();
      await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

function SideBySide({ width, user }: { width: number; user: UserResponse }) {
  return (
    <div className="grid gap-10" style={{ width }}>
      <div data-testid="loading-frame">
        <ProfilePage {...loading(user)} />
      </div>
      <div data-testid="loaded-frame">
        <ProfilePage {...loaded(user)} />
      </div>
    </div>
  );
}

async function expectNoShift(canvasElement: HTMLElement) {
  await i18n.changeLanguage('en');
  const canvas = within(canvasElement);
  const loadingFrame = await canvas.findByTestId('loading-frame');
  const loadedFrame = await canvas.findByTestId('loaded-frame');
  const rect = (element: Element) => element.getBoundingClientRect();
  const offset = (frame: HTMLElement, element: Element) => ({
    top: rect(element).top - rect(frame).top,
    left: rect(element).left - rect(frame).left,
    height: rect(element).height,
  });
  await expect(rect(loadingFrame).height).toBe(rect(loadedFrame).height);
  const cards = (frame: HTMLElement) => within(frame).getAllByRole('heading', { level: 2 }).map((title) => title.parentElement!);
  const loadingCards = cards(loadingFrame);
  const loadedCards = cards(loadedFrame);
  await expect(loadingCards.map((item) => item.firstElementChild?.textContent)).toEqual(
    loadedCards.map((item) => item.firstElementChild?.textContent),
  );
  for (const [index, item] of loadingCards.entries()) {
    await expect(offset(loadingFrame, item)).toEqual(offset(loadedFrame, loadedCards[index]!));
  }
  const rows = (frame: HTMLElement) => within(frame).getAllByRole('button', { name: /^(Email receipts|Data use|Privacy|Password|Colour theme)/ });
  const loadingRows = rows(loadingFrame);
  const loadedRows = rows(loadedFrame);
  await expect(loadingRows).toHaveLength(loadedRows.length);
  for (const [index, item] of loadingRows.entries()) {
    await expect(offset(loadingFrame, item)).toEqual(offset(loadedFrame, loadedRows[index]!));
  }
}

const PHONE_COLUMN = 342;
const LAPTOP_COLUMN = 896;

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded member pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={PHONE_COLUMN} user={member} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const SameSizeAtLaptopWidth: Story = {
  name: 'Loading and loaded member pages are the same size (1280 px laptop)',
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={LAPTOP_COLUMN} user={member} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const LocalSameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded local account pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={PHONE_COLUMN} user={local} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const LocalSameSizeAtLaptopWidth: Story = {
  name: 'Loading and loaded local account pages are the same size (1280 px laptop)',
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={LAPTOP_COLUMN} user={local} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const InvoiceSameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded invoice account pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={PHONE_COLUMN} user={invoice} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const InvoiceSameSizeAtLaptopWidth: Story = {
  name: 'Loading and loaded invoice account pages are the same size (1280 px laptop)',
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={LAPTOP_COLUMN} user={invoice} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};
