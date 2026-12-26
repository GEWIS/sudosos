import { Alert, Button, Card, CardTitle, ThemeSwatchGroup, type GewisTheme } from '@sudosos/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BetaPreferenceButton } from '../../../components/BetaPreferenceButton';
import type { ReceiptsAnswer, ReceiptsSetting } from '../hooks/receipts.pure';
import { useWideLayout } from '../hooks/useWideLayout';
import { DataUsePanel, type DataUsePanelProps } from './DataUsePanel';
import { InlineSkeleton } from './InlineSkeleton';
import { profileCardClass } from './profile-styles';
import { ReceiptsPanel } from './ReceiptsPanel';
import { SecurityPanel, type SecurityPanelProps } from './SecurityPanel';
import { SettingsRow, SettingsRowWithAction } from './SettingsRow';

export type ReceiptsRow =
  | { state: 'loading' }
  | { state: 'failed'; onRetry: () => void }
  | { state: 'ready'; setting: ReceiptsSetting; editable: boolean; onChoose: (answer: ReceiptsAnswer) => void };

export type ThemeRow =
  | { state: 'loading' }
  | { state: 'failed'; onRetry: () => void }
  | {
      state: 'ready';
      theme: GewisTheme;
      themes: readonly GewisTheme[];
      autoTheme: GewisTheme;
      isAuto: boolean;
      editable: boolean;
      pending: boolean;
      failed: boolean;
      onChoose: (theme: GewisTheme) => void;
      onUseAutomatic: () => void;
    };

export interface SettingsCardProps {
  receipts: ReceiptsRow | null;
  dataUse: DataUsePanelProps;
  security: SecurityPanelProps | null;
  theme: ThemeRow | null;
  version: { userId: number; betaEnabled: boolean } | null;
}

type SettingKey = 'receipts' | 'dataUse' | 'security' | 'theme' | 'version';

function ValuePlaceholder() {
  return <InlineSkeleton className="h-4 w-40 max-w-full align-middle" />;
}

export function SettingsCard({ receipts, dataUse, security, theme, version }: SettingsCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const wide = useWideLayout();
  const [openRow, setOpenRow] = useState<SettingKey | null>(null);
  const row = (key: SettingKey) => ({
    open: openRow === key,
    onOpenChange: (open: boolean) => setOpenRow(open ? key : null),
    wide,
  });
  const themeLabels: Record<GewisTheme, string> = {
    'sudosos-red': t('theme.themes.sudosos-red'),
    'athena-pink-blue': t('theme.themes.athena-pink-blue'),
    'beta-blue': t('theme.themes.beta-blue'),
    'boom-mango': t('theme.themes.boom-mango'),
    'defi-lilac': t('theme.themes.defi-lilac'),
    'gepwnage-yellow': t('theme.themes.gepwnage-yellow'),
    'grolsch-green': t('theme.themes.grolsch-green'),
    'ivv-navy': t('theme.themes.ivv-navy'),
  };
  const consent = dataUse.consent;
  const dataExport = dataUse.dataExport;
  const dataUseValue: ReactNode = !consent ? (
    t(dataExport ? 'privacy.valueWithExport' : 'privacy.value')
  ) : consent.state === 'loading' ? (
    <ValuePlaceholder />
  ) : (
    t(consent.checked ? 'dataUse.on' : 'dataUse.off')
  );
  const securityParts = security
    ? [
        security.pin ? t('security.parts.pin') : null,
        security.password ? t('security.parts.password') : null,
        security.email ? t('security.parts.email') : null,
        security.unlink ? t('security.parts.card') : null,
      ].filter((part): part is string => part !== null)
    : [];
  const securityList = securityParts.length > 1
    ? `${securityParts.slice(0, -1).join(', ')} ${t('security.and')} ${securityParts[securityParts.length - 1]}`
    : securityParts[0] ?? '';
  const securityValue = securityList ? securityList.charAt(0).toUpperCase() + securityList.slice(1) : '';

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('settings.title')}</CardTitle>
      <div className="grid divide-y divide-border">
        {receipts ? (
          <div>
            {receipts.state === 'failed' ? (
              <SettingsRowWithAction
                name={t('receipts.name')}
                value={<span className="text-destructive">{t('receipts.failed')}</span>}
                action={
                  <Button className="h-11" variant="outline" onClick={receipts.onRetry}>
                    {t('retry')}
                  </Button>
                }
              />
            ) : (
              <SettingsRow
                {...row('receipts')}
                disabled={receipts.state === 'loading'}
                name={t('receipts.name')}
                value={
                  receipts.state === 'ready' ? t(`receipts.answers.${receipts.setting.answer}`) : <ValuePlaceholder />
                }
              >
                {receipts.state === 'ready' ? (
                  <ReceiptsPanel editable={receipts.editable} onChoose={receipts.onChoose} setting={receipts.setting} />
                ) : null}
              </SettingsRow>
            )}
          </div>
        ) : null}
        <div>
          <SettingsRow
            {...row('dataUse')}
            disabled={consent?.state === 'loading' || dataExport?.state === 'loading'}
            name={t(consent ? 'dataUse.name' : 'privacy.name')}
            value={dataUseValue}
          >
            <DataUsePanel {...dataUse} />
          </SettingsRow>
        </div>
        {security ? (
          <div>
            <SettingsRow {...row('security')} name={t('security.name')} value={securityValue}>
              <SecurityPanel {...security} />
            </SettingsRow>
          </div>
        ) : null}
        {theme ? (
          <div>
            {theme.state === 'failed' ? (
              <SettingsRowWithAction
                name={t('theme.name')}
                value={<span className="text-destructive">{t('theme.failed')}</span>}
                action={
                  <Button className="h-11" variant="outline" onClick={theme.onRetry}>
                    {t('retry')}
                  </Button>
                }
              />
            ) : (
              <SettingsRow
                {...row('theme')}
                disabled={theme.state === 'loading'}
                name={t('theme.name')}
                value={theme.state === 'ready' ? themeLabels[theme.theme] : <ValuePlaceholder />}
              >
                {theme.state === 'ready' ? (
                  <div className="grid justify-items-start gap-3">
                    <ThemeSwatchGroup
                      disabled={!theme.editable}
                      labels={themeLabels}
                      legend={t('theme.name')}
                      onValueChange={theme.onChoose}
                      pending={theme.pending}
                      themes={theme.themes}
                      value={theme.theme}
                    />
                    {theme.isAuto ? (
                      <p className="text-sm text-muted-foreground">{t('theme.automaticNote')}</p>
                    ) : theme.editable ? (
                      <Button
                        className="h-11"
                        disabled={theme.pending}
                        onClick={theme.onUseAutomatic}
                        variant="outline"
                      >
                        {t('theme.useAutomatic', { theme: themeLabels[theme.autoTheme] })}
                      </Button>
                    ) : null}
                    {theme.failed ? <Alert variant="destructive">{t('saveFailed')}</Alert> : null}
                  </div>
                ) : null}
              </SettingsRow>
            )}
          </div>
        ) : null}
        {version ? (
          <div>
            <SettingsRow
              {...row('version')}
              name={t('version.name')}
              value={t(version.betaEnabled ? 'version.on' : 'version.off')}
            >
              <div className="grid justify-items-start gap-3">
                <p className="leading-6">{t(version.betaEnabled ? 'version.onDescription' : 'version.offDescription')}</p>
                <BetaPreferenceButton
                  enabled={!version.betaEnabled}
                  label={version.betaEnabled ? t('disableBeta') : t('enableBeta')}
                  userId={version.userId}
                />
              </div>
            </SettingsRow>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
