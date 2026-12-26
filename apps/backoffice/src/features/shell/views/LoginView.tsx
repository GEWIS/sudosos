import { useGewiswebPublicToken, useMaintenance } from '@sudosos/api';
import { GewisLdapLoginForm, GewiswebSignInButton, MaintenanceNotice } from '@sudosos/auth';
import {
  BackofficeBeerMugMark,
  Button,
  Card,
  CardContent,
  Collapse,
  collapseEase,
  cn,
  DocumentTitle,
} from '@sudosos/ui';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { readBackofficeNextParam } from '../../../layouts/route-access.pure';

export interface BackofficeLoginPanelProps {
  maintenance: boolean;
  hasGewisSso: boolean;
  isPending?: boolean;
  ssoButton?: ReactNode;
}

export function BackofficeLoginPanel({
  maintenance,
  hasGewisSso,
  isPending = false,
  ssoButton,
}: BackofficeLoginPanelProps) {
  const { t } = useTranslation();
  const [showLdap, setShowLdap] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-6">
      <DocumentTitle name={t('shell.login.title')} />
      <div className="flex flex-col items-center gap-4 text-center">
        <BackofficeBeerMugMark className="size-36 drop-shadow-[0_12px_28px_rgba(255,172,51,0.18)] sm:size-40" />
        <h1 className="text-3xl font-bold tracking-[-0.03em] text-foreground">
          {t('shell.login.title')}
        </h1>
      </div>

      {maintenance ? (
        <div className="flex w-full flex-col gap-4">
          <MaintenanceNotice />
          <Card className="w-full">
            <CardContent className="p-6">
              <GewisLdapLoginForm submitVariant="primary" />
            </CardContent>
          </Card>
        </div>
      ) : isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t('app.loading')}
        </p>
      ) : hasGewisSso ? (
        <div className="flex w-full flex-col gap-3">
          {ssoButton}
          <Button
            aria-expanded={showLdap}
            className="w-full"
            onClick={() => setShowLdap((open) => !open)}
            size="lg"
            variant="outline"
          >
            <span>{t('shell.login.ldapToggle')}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-4 transition-transform duration-300',
                collapseEase,
                showLdap && 'rotate-180',
              )}
            />
          </Button>
          <Collapse open={showLdap}>
            <Card className="mt-1 w-full">
              <CardContent className="p-6">
                <GewisLdapLoginForm submitVariant="secondary" />
              </CardContent>
            </Card>
          </Collapse>
        </div>
      ) : (
        <Card className="w-full">
          <CardContent className="p-6">
            <GewisLdapLoginForm submitVariant="primary" />
          </CardContent>
        </Card>
      )}

      <Button asChild className="min-h-11" size="sm" variant="link">
        <a href="/">{t('shell.goToWallet')}</a>
      </Button>
    </div>
  );
}

function NormalLoginPanel({
  next,
  navigate,
}: {
  next: string;
  navigate: (href: string) => void;
}) {
  const { data: publicToken, isPending } = useGewiswebPublicToken();
  const hasGewisSso = Boolean(publicToken);

  return (
    <BackofficeLoginPanel
      hasGewisSso={hasGewisSso}
      isPending={isPending}
      maintenance={false}
      ssoButton={hasGewisSso ? <GewiswebSignInButton navigate={navigate} next={next} /> : null}
    />
  );
}

export function LoginView() {
  const navigate = useNavigate();
  const next = readBackofficeNextParam(useLocation({ select: (location) => location.searchStr }));
  const maintenance = useMaintenance();

  if (maintenance.active) {
    return <BackofficeLoginPanel hasGewisSso={false} maintenance />;
  }

  return <NormalLoginPanel navigate={(href) => void navigate({ href })} next={next} />;
}
