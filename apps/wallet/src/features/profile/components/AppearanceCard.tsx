import { Card, CardTitle, setTheme, ThemeSwatchGroup, useTheme, type GewisTheme } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { BetaPreferenceButton } from '../../../components/BetaPreferenceButton';
import { profileCardClass } from './profile-styles';

export function AppearanceCard({ userId }: { userId: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const theme = useTheme();
  const themeLabel = useId();
  const trial = import.meta.env.VITE_WALLET_TRIAL === 'true';
  const betaEnabled = document.cookie.split(';').some((cookie) => cookie.trim() === 'X-Beta-Enabled=true');
  const labels: Record<GewisTheme, string> = {
    'sudosos-red': t('appearance.themes.sudosos-red'),
    'athena-pink-blue': t('appearance.themes.athena-pink-blue'),
    'beta-blue': t('appearance.themes.beta-blue'),
    'boom-mango': t('appearance.themes.boom-mango'),
    'defi-lilac': t('appearance.themes.defi-lilac'),
    'gepwnage-yellow': t('appearance.themes.gepwnage-yellow'),
    'grolsch-green': t('appearance.themes.grolsch-green'),
    'ivv-navy': t('appearance.themes.ivv-navy'),
  };

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('appearance.title')}</CardTitle>
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground" id={themeLabel}>
          {t('appearance.theme')}
        </p>
        <ThemeSwatchGroup labelledBy={themeLabel} labels={labels} onValueChange={setTheme} value={theme} />
      </div>
      {trial ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <span className="text-sm text-muted-foreground">{t('version')}</span>
          <BetaPreferenceButton
            enabled={!betaEnabled}
            label={betaEnabled ? t('disableBeta') : t('enableBeta')}
            userId={userId}
          />
        </div>
      ) : null}
    </Card>
  );
}
