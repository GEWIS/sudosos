import { useProfile, useSession, useTosStatus, type UserResponse } from '@sudosos/api';
import type { ReactNode } from 'react';
import { canOpenPayouts } from '../../../layouts/route-access.pure';
import type { TermsState } from '../components/DataUsePanel';
import { DetailsCard } from '../components/DetailsCard';
import { ProfileHeading } from '../components/ProfileHeading';
import { SettingsCard, type SettingsCardProps } from '../components/SettingsCard';
import { TillCard } from '../components/TillCard';
import {
  acceptedTerms,
  inactiveNotice,
  profileSections,
  profileSectionsWhileLoading,
  type InactiveNotice,
  type ProfileSections,
} from '../hooks/profile-sections.pure';
import { useConsentSwitch } from '../hooks/useConsentSwitch';
import { useDataExport } from '../hooks/useDataExport';
import { useEmailChange } from '../hooks/useEmailChange';
import { useEmailSwitches } from '../hooks/useEmailSwitches';
import { usePasswordChange } from '../hooks/usePasswordChange';
import { useThemeSetting } from '../hooks/useThemeSetting';
import { useTillActions } from '../hooks/useTillActions';

export function ProfileView() {
  const { user, token, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  return <Profile key={user.id} id={user.id} />;
}

function betaVersion(userId: number): SettingsCardProps['version'] {
  if (import.meta.env.VITE_WALLET_TRIAL !== 'true') return null;
  const betaEnabled = document.cookie.split(';').some((cookie) => cookie.trim() === 'X-Beta-Enabled=true');
  return { userId, betaEnabled };
}

function Profile({ id }: { id: number }) {
  const session = useSession();
  const profile = useProfile(id);
  const tos = useTosStatus(id);
  const till = useTillActions(id);
  const emailChange = useEmailChange(id);
  const passwordChange = usePasswordChange(id);
  const pinFor = (source: 'till' | 'security') => {
    const control = till.pinFor(source);
    return {
      ...control,
      onOpenChange: (open: boolean) => {
        if (open) {
          passwordChange.clearChanged();
          emailChange.clearChanged();
        }
        control.onOpenChange(open);
      },
    };
  };
  const unlinkFor = (source: 'till' | 'security') => {
    const control = till.unlinkFor(source);
    return {
      ...control,
      onOpenChange: (open: boolean) => {
        if (open) {
          passwordChange.clearChanged();
          emailChange.clearChanged();
        }
        control.onOpenChange(open);
      },
    };
  };
  const password = {
    ...passwordChange.password,
    onOpenChange: (open: boolean) => {
      if (open) {
        till.clearNotice();
        emailChange.clearChanged();
      }
      passwordChange.password.onOpenChange(open);
    },
  };
  const email = {
    ...emailChange.email,
    onOpenChange: (open: boolean) => {
      if (open) {
        till.clearNotice();
        passwordChange.clearChanged();
      }
      emailChange.email.onOpenChange(open);
    },
  };
  const theme = useThemeSetting(id);
  const dataExport = useDataExport(id);
  const user = profile.data;
  const consent = useConsentSwitch(id, !!user?.extensiveDataProcessing, profile.dataUpdatedAt);
  const state = user ? 'ready' : profile.isError && !profile.isFetching ? 'failed' : 'loading';
  const sections = user
    ? profileSections(user, session.permissions)
    : profileSectionsWhileLoading({ id, type: session.user?.type ?? '' }, session.permissions);
  const emails = useEmailSwitches(id, sections.showReceipts);
  const acceptance = acceptedTerms(tos.data);
  const known = state !== 'failed';
  const showSecurity = known && (sections.showTill || sections.showUnlink || sections.showPassword || sections.showEmailChange);
  const terms: TermsState | null =
    !known || !sections.showTosRow
      ? null
      : tos.isError && !tos.isFetching
        ? { state: 'failed' }
        : tos.isPending
          ? { state: 'loading' }
          : acceptance
            ? { state: 'ready', acceptance }
            : null;

  return (
    <ProfilePage
      state={state}
      user={user}
      sections={sections}
      notice={user ? inactiveNotice(user, new Date()) : null}
      onRetry={() => {
        void profile.refetch();
        if (tos.isError) void tos.refetch();
      }}
      till={
        sections.showTill ? (
          <TillCard
            state={user ? 'ready' : 'loading'}
            number={sections.number}
            isMember={sections.isMember}
            pin={pinFor('till')}
            unlink={sections.showUnlink ? unlinkFor('till') : null}
            notice={till.notice}
          />
        ) : null
      }
      settings={{
        receipts: !known || !sections.showReceipts
          ? null
          : emails.state === 'failed'
            ? { state: 'failed', onRetry: emails.onRetry }
            : emails.state === 'loading'
              ? { state: 'loading' }
              : {
                  state: 'ready',
                  setting: emails.receipts,
                  editable: sections.receiptsEditable,
                  onChoose: (answer) => void emails.onChoose(answer),
                },
        dataUse: {
          terms,
          consent: !known || !sections.showConsent ? null : user ? { state: 'ready', ...consent } : { state: 'loading' },
          dataExport: !known || !sections.showDataExport ? null : user ? { state: 'ready', ...dataExport } : { state: 'loading' },
          payouts: canOpenPayouts(session),
          onRetryTerms: () => void tos.refetch(),
        },
        security: showSecurity
          ? {
              loading: state === 'loading',
              pin: sections.showTill ? pinFor('security') : null,
              unlink: sections.showUnlink ? unlinkFor('security') : null,
              password: sections.showPassword ? password : null,
              email: sections.showEmailChange ? email : null,
              notice: till.notice,
              passwordChanged: passwordChange.changed,
              emailChangedTo: emailChange.changedTo,
            }
          : null,
        theme,
        version: betaVersion(id),
      }}
    />
  );
}

export interface ProfilePageProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  sections: ProfileSections;
  notice: InactiveNotice | null;
  onRetry: () => void;
  till?: ReactNode;
  settings: SettingsCardProps;
}

export function ProfilePage({ state, user, sections, notice, onRetry, till, settings }: ProfilePageProps) {
  const tillCard = state === 'failed' ? null : till;
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:p-6 md:[scrollbar-gutter:stable_both-edges]"
      data-testid="profile-page"
      data-viewport-fit="page"
    >
      <div className="mx-auto grid w-full max-w-5xl min-w-0 gap-4 sm:gap-6">
        <ProfileHeading state={state} user={user} notice={notice} />
        <div className="grid min-w-0 gap-4 sm:gap-6 md:grid-cols-[20rem_minmax(0,1fr)] md:items-start lg:grid-cols-[24rem_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-4 sm:gap-6">
            {tillCard}
            <DetailsCard onRetry={onRetry} sections={sections} state={state} user={user} />
          </div>
          <SettingsCard {...settings} />
        </div>
      </div>
    </div>
  );
}
