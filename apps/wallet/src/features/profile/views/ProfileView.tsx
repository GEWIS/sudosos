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
import { useEmailChange, type EmailChange } from '../hooks/useEmailChange';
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
      emailChange={sections.showEmailChange ? emailChange : null}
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
            pin={till.pin}
            unlink={sections.showUnlink ? till.unlink : null}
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
        password: known && sections.showPassword ? { state: user ? 'ready' : 'loading', ...passwordChange } : null,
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
  emailChange: EmailChange | null;
  onRetry: () => void;
  till?: ReactNode;
  settings: SettingsCardProps;
}

export function ProfilePage({ state, user, sections, notice, emailChange, onRetry, till, settings }: ProfilePageProps) {
  const tillCard = state === 'failed' ? null : till;
  return (
    <div className="mx-auto grid w-full max-w-4xl min-w-0 gap-4 sm:gap-6">
      <ProfileHeading state={state} user={user} notice={notice} />
      <div className="grid min-w-0 gap-4 sm:gap-6 md:grid-cols-2">
        <DetailsCard
          className={tillCard ? undefined : 'md:col-span-2'}
          emailChange={emailChange}
          onRetry={onRetry}
          sections={sections}
          state={state}
          user={user}
        />
        {tillCard}
      </div>
      <SettingsCard {...settings} />
    </div>
  );
}
