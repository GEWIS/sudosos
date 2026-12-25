import { canOpenBackoffice, useLogout, useSession, type SessionUser } from '@sudosos/api';
import { changeLocale, isSupportedLocale, LOCALE_OPTIONS } from '@sudosos/i18n';
import {
  AppMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  setSeasonChoice,
  useSeasonChoice,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Gift, History, LayoutDashboard, LogOut, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWrappedAvailability } from '../components/wrapped/useWrappedAvailability';
import { showsWrappedMenuItem, WRAPPED_PATH } from '../components/wrapped/wrapped-access.pure';
import { canOpenActivity } from './route-access.pure';

export interface WalletMenuProps {
  user: SessionUser;
  showProfile?: boolean;
}

export function WalletMenu({ user, showProfile = true }: WalletMenuProps) {
  const { t, i18n } = useTranslation();
  const logout = useLogout();
  const { can, hydrated, token } = useSession();
  const seasonChoice = useSeasonChoice();
  const showActivity =
    showProfile && canOpenActivity({ user, token, can });
  const showBackoffice =
    showProfile && hydrated && canOpenBackoffice({ user, token, can });
  const { availability, permissions } = useWrappedAvailability({ enabled: showProfile });
  const showWrapped = showsWrappedMenuItem(availability, permissions);
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || '';

  return (
    <AppMenu
      accountItems={
        <>
          {showActivity ? (
            <DropdownMenuItem asChild>
              <Link to="/activity">
                <History aria-hidden="true" />
                {t('activity.title')}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {showWrapped ? (
            <DropdownMenuItem asChild>
              <Link preload={false} to={WRAPPED_PATH}>
                <Gift aria-hidden="true" />
                {t('wrapped.menu')}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {showProfile ? (
            <DropdownMenuItem asChild>
              <Link to="/profile">
                <UserRound aria-hidden="true" />
                {t('app.profile')}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {showBackoffice ? (
            <DropdownMenuItem asChild>
              <a href="/backoffice">
                <LayoutDashboard aria-hidden="true" />
                {t('app.backoffice')}
              </a>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t('app.season.title')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(value) => setSeasonChoice(value === 'off' ? 'off' : 'auto')}
            value={seasonChoice === 'off' ? 'off' : 'auto'}
          >
            <DropdownMenuRadioItem value="auto">{t('app.season.auto')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="off">{t('app.season.off')}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={logout}>
            <LogOut aria-hidden="true" />
            {t('app.signOut')}
          </DropdownMenuItem>
        </>
      }
      accountLabel={t('app.signedInAs', { name })}
      labels={{
        menu: t('app.menu'),
        language: t('app.language'),
        appearance: t('app.appearance'),
        light: t('app.lightMode'),
        dark: t('app.darkMode'),
        switchToDark: t('app.switchToDark'),
        switchToLight: t('app.switchToLight'),
      }}
      language={i18n.language}
      languages={LOCALE_OPTIONS}
      onLanguageChange={(language) => {
        if (isSupportedLocale(language)) void changeLocale(i18n, language);
      }}
      userName={name}
    />
  );
}
