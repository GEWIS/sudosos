import { useLogout, type SessionUser } from '@sudosos/api';
import { changeLocale, isSupportedLocale, LOCALE_OPTIONS } from '@sudosos/i18n';
import { AppMenu, DropdownMenuItem } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { LogOut, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface WalletMenuProps {
  user: SessionUser;
  /** Pre-ToS sessions may not open the profile. */
  showProfile?: boolean;
}

export function WalletMenu({ user, showProfile = true }: WalletMenuProps) {
  const { t, i18n } = useTranslation();
  const logout = useLogout();
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || '';

  return (
    <AppMenu
      accountItems={
        <>
          {showProfile ? (
            <DropdownMenuItem asChild>
              <Link to="/profile">
                <UserRound aria-hidden="true" />
                {t('app.profile')}
              </Link>
            </DropdownMenuItem>
          ) : null}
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
