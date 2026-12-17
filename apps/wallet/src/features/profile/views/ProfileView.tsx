import { useProfile, useSession, useTosStatus, type UserResponse } from '@sudosos/api';
import type { ReactNode } from 'react';
import { AppearanceCard } from '../components/AppearanceCard';
import { DetailsCard } from '../components/DetailsCard';
import { EmailsCard } from '../components/EmailsCard';
import { PrivacyCard, type PrivacyCardProps } from '../components/PrivacyCard';
import { ProfileHeading } from '../components/ProfileHeading';
import { SignInCard } from '../components/SignInCard';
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
import { useEmailSwitches } from '../hooks/useEmailSwitches';
import { usePasswordChange } from '../hooks/usePasswordChange';
import { useTillActions } from '../hooks/useTillActions';

export function ProfileView() {
  const { user, token, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  return <Profile key={user.id} id={user.id} />;
}

function Profile({ id }: { id: number }) {
  const session = useSession();
  const profile = useProfile(id);
  const tos = useTosStatus(id);
  const till = useTillActions(id);
  const passwordChange = usePasswordChange(id);
  const user = profile.data;
  const consent = useConsentSwitch(id, !!user?.extensiveDataProcessing, profile.dataUpdatedAt);
  const state = user ? 'ready' : profile.isError && !profile.isFetching ? 'failed' : 'loading';
  const sections = user
    ? profileSections(user, session.permissions)
    : profileSectionsWhileLoading({ id, type: session.user?.type ?? '' }, session.permissions);
  const emails = useEmailSwitches(id, sections.showEmails);
  const acceptance = acceptedTerms(tos.data);
  const terms: PrivacyCardProps['terms'] =
    state === 'failed' || !sections.showTosRow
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
      userId={id}
      state={state}
      user={user}
      sections={sections}
      notice={user ? inactiveNotice(user, new Date()) : null}
      terms={terms}
      consent={state === 'failed' || !sections.showConsent ? null : user ? { state: 'ready', ...consent } : { state: 'loading' }}
      onRetryTerms={() => void tos.refetch()}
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
      signIn={
        sections.showSignIn ? <SignInCard state={user ? 'ready' : 'loading'} {...passwordChange} /> : null
      }
      emails={
        sections.showEmails ? (
          <EmailsCard
            state={emails.state}
            switches={emails.switches}
            editable={sections.emailsEditable}
            onChange={(type, enabled) => void emails.onChange(type, enabled)}
            onRetry={emails.onRetry}
          />
        ) : null
      }
    />
  );
}

export interface ProfilePageProps {
  userId: number;
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  sections: ProfileSections;
  notice: InactiveNotice | null;
  terms: PrivacyCardProps['terms'];
  consent?: PrivacyCardProps['consent'];
  onRetry: () => void;
  onRetryTerms: () => void;
  till?: ReactNode;
  signIn?: ReactNode;
  emails?: ReactNode;
}

export function ProfilePage({
  userId,
  state,
  user,
  sections,
  notice,
  terms,
  consent,
  onRetry,
  onRetryTerms,
  till,
  signIn,
  emails,
}: ProfilePageProps) {
  const known = state !== 'failed';
  return (
    <div className="mx-auto grid w-full max-w-3xl min-w-0 gap-4 sm:gap-6">
      <ProfileHeading state={state} user={user} accountKind={sections.accountKind} notice={notice} />
      <DetailsCard state={state} user={user} sections={sections} onRetry={onRetry} />
      {known ? till : null}
      {known ? signIn : null}
      {known ? emails : null}
      <PrivacyCard terms={terms} consent={known ? consent : null} onRetry={onRetryTerms} />
      <AppearanceCard userId={userId} />
    </div>
  );
}
