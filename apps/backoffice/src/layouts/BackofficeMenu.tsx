import { useLogout, type SessionUser } from '@sudosos/api';
import { changeLocale, isSupportedLocale, LOCALE_OPTIONS } from '@sudosos/i18n';
import { AppMenu, DropdownMenuItem } from '@sudosos/ui';
import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function BackofficeMenu({ user }: { user: SessionUser }) {
  const { t, i18n } = useTranslation();
  const logout = useLogout();
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || '';

  return (
    <AppMenu
      accountItems={
        <DropdownMenuItem onSelect={logout}>
          <LogOut aria-hidden="true" />
          {t('app.signOut')}
        </DropdownMenuItem>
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
