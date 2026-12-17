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
import { expect, fn, userEvent, within } from 'storybook/test';
import { EmailsCard } from '../components/EmailsCard';
import { SignInCard } from '../components/SignInCard';
import { TillCard } from '../components/TillCard';
import {
  inactiveNotice,
  profileSections,
  profileSectionsWhileLoading,
  type ProfileSections,
} from '../hooks/profile-sections.pure';
import type { EmailSwitch } from '../hooks/email-switches.pure';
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
];
const consentGrant: PermissionEntry = {
  action: 'update',
  relation: 'own',
  resource: 'User',
  attributes: ['extensiveDataProcessing'],
};
const passwordGrant: PermissionEntry = { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['password'] };

function permissionsFor(type: string): PermissionEntry[] {
  if (type === 'MEMBER') return [...buyer, consentGrant];
  if (type === 'LOCAL_USER') return [...buyer, consentGrant, passwordGrant];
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
const onRetryTerms = fn();
const emailSwitches: EmailSwitch[] = [
  { type: 'own', checked: true, pending: false, failed: false },
  { type: 'chargedByOther', checked: false, pending: false, failed: false },
];

function cards(sections: ProfileSections, state: 'loading' | 'ready', notice: TillNotice | null = null) {
  const control = { open: false, onOpenChange: fn(), pending: false, failed: false };
  const consent = { checked: true, pending: false, failed: false, confirming: false };
  return {
    signIn: sections.showSignIn ? (
      <SignInCard state={state} changed={false} password={{ ...control, onSubmit: fn() }} />
    ) : null,
    consent: sections.showConsent
      ? state === 'ready'
        ? { state, ...consent, onCheckedChange: fn(), onKeep: fn(), onStop: fn() }
        : { state }
      : null,
    till: sections.showTill ? (
      <TillCard
        state={state}
        number={sections.number}
        isMember={sections.isMember}
        pin={{ ...control, onSubmit: fn() }}
        unlink={sections.showUnlink ? { ...control, onConfirm: fn() } : null}
        notice={notice}
      />
    ) : null,
    emails: sections.showEmails ? (
      <EmailsCard
        state={state}
        switches={state === 'ready' ? emailSwitches : []}
        editable={sections.emailsEditable}
        onChange={fn()}
        onRetry={fn()}
      />
    ) : null,
  };
}

function loaded(user: UserResponse): ProfilePageProps {
  const sections = profileSections(user, permissionsFor(user.type));
  return {
    ...cards(sections, 'ready'),
    userId: user.id,
    state: 'ready',
    user,
    sections,
    notice: inactiveNotice(user, now),
    terms: sections.showTosRow ? { state: 'ready', acceptance } : null,
    onRetry,
    onRetryTerms,
  };
}

function loading(type: string): ProfilePageProps {
  const sections = profileSectionsWhileLoading({ id: MEMBER_ID, type }, permissionsFor(type));
  return {
    ...cards(sections, 'loading'),
    userId: MEMBER_ID,
    state: 'loading',
    sections,
    notice: null,
    terms: sections.showTosRow ? { state: 'loading' } : null,
    onRetry,
    onRetryTerms,
  };
}

function Routed({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const terms = createRoute({ getParentRoute: () => root, path: '/terms', component: () => null });
    return createRouter({
      routeTree: root.addChildren([home, terms]),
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
  args: loaded(member),
};
export default meta;
type Story = StoryObj<typeof ProfilePage>;

export const LoadedMember: Story = {
  name: 'Loaded: GEWIS member',
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();
    await expect(canvas.getByText('GEWIS member account')).toBeVisible();
    await expect(canvas.getAllByText('7001')).toHaveLength(2);
    await expect(canvas.getByRole('heading', { name: 'Paying at the till' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Unlink card' })).toBeVisible();
    await expect(canvas.getByRole('switch', { name: 'Email me a receipt when I buy something' })).toBeChecked();
    await expect(canvas.getByRole('link', { name: 'secretary@gewis.nl' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { name: 'Sign-in' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Change password' })).toBeNull();
    await expect(canvas.getByRole('switch', { name: /purchase history/ })).toBeChecked();
    await expect(canvas.getByRole('radiogroup', { name: 'Colour theme' })).toBeVisible();
    await expect(canvasElement.innerHTML).not.toContain(String(MEMBER_ID));
  },
};

export const LoadedLocal: Story = {
  name: 'Loaded: local account',
  args: loaded(local),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('E42', { selector: 'dd *' })).toBeVisible();
    await expect(canvas.getByText(/press E first/)).toBeVisible();
    await expect(canvas.getByText('Account valid until')).toBeVisible();
    await expect(canvas.getByText('Not allowed')).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Sign-in' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change password' })).toBeVisible();
    await expect(canvas.getByRole('switch', { name: /purchase history/ })).toBeChecked();
  },
};

export const LoadedInvoice: Story = {
  name: 'Loaded: invoice account',
  args: loaded(invoice),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Invoice account')).toBeVisible();
    await expect(canvas.queryByText(/Terms of Service/)).toBeNull();
    await expect(canvas.queryByRole('switch', { name: /purchase history/ })).toBeNull();
    await expect(canvas.queryByRole('heading', { name: 'Sign-in' })).toBeNull();
  },
};

export const NoEmail: Story = {
  name: 'Loaded: no email address',
  args: loaded({ ...member, email: '' }),
};

export const InactiveMember: Story = {
  name: 'Inactive member',
  args: loaded({ ...member, active: false }),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(await within(canvasElement).findByText(/Your account is inactive\./)).toBeVisible();
  },
};

export const InactiveLocal: Story = {
  name: 'Inactive local account',
  args: loaded({ ...local, active: false, expiryDate: '2026-11-30T12:00:00Z' }),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(await within(canvasElement).findByText(/inactive since November 30, 2026/)).toBeVisible();
  },
};

export const Loading: Story = {
  args: loading('MEMBER'),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Your details' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading profile');
    await expect(canvas.getByText('Number')).toBeVisible();
    await expect(canvas.queryByText('7001')).toBeNull();
  },
};

export const PinChanged: Story = {
  name: 'Loaded, right after the PIN changed',
  args: { ...loaded(member), ...cards(profileSections(member, permissionsFor('MEMBER')), 'ready', 'pinChanged') },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(await within(canvasElement).findByRole('status')).toHaveTextContent(
      'Your PIN has changed. Use it at the till from now on.',
    );
  },
};

export const Failed: Story = {
  args: { ...loading('MEMBER'), state: 'failed', terms: null },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Your profile could not be loaded.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const TermsFailed: Story = {
  name: 'Loaded, but the terms could not be loaded',
  args: { ...loaded(member), terms: { state: 'failed' } },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('The terms could not be loaded.')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Read the terms' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetryTerms).toHaveBeenCalled();
    await expect(onRetry).not.toHaveBeenCalled();
  },
};

export const LongDutchName: Story = {
  name: 'Loaded in Dutch with a long name',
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
      await expect(await canvas.findByText('GEWIS-lidaccount')).toBeVisible();
      await expect(canvas.getByRole('heading', { name: 'Je gegevens' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

function SideBySide({ width, user }: { width: number; user: UserResponse }) {
  return (
    <div className="grid gap-10" style={{ width }}>
      <div data-testid="loading-frame">
        <ProfilePage {...loading(user.type)} />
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
  const top = (frame: HTMLElement, element: Element) => rect(element).top - rect(frame).top;
  await expect(rect(loadingFrame).height).toBe(rect(loadedFrame).height);
  const headings = (frame: HTMLElement) => within(frame).getAllByRole('heading');
  const loadingHeadings = headings(loadingFrame);
  const loadedHeadings = headings(loadedFrame);
  await expect(loadingHeadings.map((heading) => heading.textContent)).toEqual(
    loadedHeadings.map((heading) => heading.textContent),
  );
  for (const [index, heading] of loadingHeadings.entries()) {
    await expect(top(loadingFrame, heading)).toBe(top(loadedFrame, loadedHeadings[index]!));
  }
  const terms = (frame: HTMLElement) => within(frame).queryByRole('link', { name: 'Read the terms' });
  const loadingTerms = terms(loadingFrame);
  const loadedTerms = terms(loadedFrame);
  await expect(!!loadingTerms).toBe(!!loadedTerms);
  if (loadingTerms && loadedTerms) await expect(top(loadingFrame, loadingTerms)).toBe(top(loadedFrame, loadedTerms));
}

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={342} user={member} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const SameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded pages are the same size (desktop column)',
  globals: { viewport: { value: 'desktop' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={768} user={member} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const LocalSameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded local account pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={342} user={local} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const LocalSameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded local account pages are the same size (desktop column)',
  globals: { viewport: { value: 'desktop' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={768} user={local} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const InvoiceSameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded invoice account pages are the same size (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={342} user={invoice} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const InvoiceSameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded invoice account pages are the same size (desktop column)',
  globals: { viewport: { value: 'desktop' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <SideBySide width={768} user={invoice} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};
