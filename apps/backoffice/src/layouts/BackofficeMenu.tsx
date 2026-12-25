import { useLogout, type SessionUser } from '@sudosos/api';
import { changeLocale, isSupportedLocale, LOCALE_OPTIONS } from '@sudosos/i18n';
import {
  AppMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  isSeasonChoice,
  SEASON_CHOICES,
  setSeasonChoice,
  useSeasonChoice,
} from '@sudosos/ui';
import { LogOut, UserRound, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface BackofficeMenuProps {
  user: SessionUser;
  showAppLinks?: boolean;
}

export function BackofficeMenu({ user, showAppLinks = true }: BackofficeMenuProps) {
  const { t, i18n } = useTranslation();
  const logout = useLogout();
  const seasonChoice = useSeasonChoice();
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || '';

  return (
    <AppMenu
      accountItems={
        <>
          {showAppLinks ? (
            <>
              <DropdownMenuItem asChild>
                <a href="/">
                  <Wallet aria-hidden="true" />
                  {t('shell.goToWallet')}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="/profile">
                  <UserRound aria-hidden="true" />
                  {t('app.profile')}
                </a>
              </DropdownMenuItem>
            </>
          ) : null}
          {showAppLinks ? <DropdownMenuSeparator /> : null}
          <DropdownMenuLabel>{t('shell.season.title')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(value) => {
              if (isSeasonChoice(value)) setSeasonChoice(value);
            }}
            value={seasonChoice}
          >
            {SEASON_CHOICES.map((choice) => (
              <DropdownMenuRadioItem key={choice} value={choice}>
                {t(`shell.season.${choice}`)}
              </DropdownMenuRadioItem>
            ))}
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
