import { activeOrgans, useSession, type SessionOrgan } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DocumentTitle,
  PageHeader,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  groupVisibleNavItems,
  toRelativeBackofficePath,
  type BackofficeNavGroup,
  type BackofficeNavItem,
} from '../../../layouts/navigation.pure';
import { useBackofficeNavItems } from '../../../layouts/useBackofficeNavItems';

function formatOrganName(organ: SessionOrgan): string {
  return [organ.firstName, organ.lastName].filter(Boolean).join(' ') || organ.nickname || '';
}

export interface BackofficeHomeContentProps {
  organs: readonly SessionOrgan[];
  groups: readonly BackofficeNavGroup[];
}

export function BackofficeHomeContent({ organs, groups }: BackofficeHomeContentProps) {
  const { t } = useTranslation();
  const visibleOrgans = activeOrgans(organs);

  return (
    <div
      className="flex flex-col gap-6 lg:-mx-8 lg:-my-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-8 lg:py-6"
      data-viewport-fit=""
    >
      <DocumentTitle name={t('shell.nav.overview')} />
      <PageHeader title={t('shell.title')} />

      {visibleOrgans.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('shell.home.organsTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2">
              {visibleOrgans.map((organ) => (
                <li key={organ.id}>
                  <Badge variant="neutral">{formatOrganName(organ)}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {groups.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => (
            <Card key={group.domain.id}>
              <CardHeader>
                <CardTitle>{t(group.domain.labelKey)}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.id}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      to={toRelativeBackofficePath(item.to)}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : null}
                        {t(item.labelKey)}
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="min-h-48" data-testid="backoffice-empty-card">
          <CardHeader>
            <CardTitle>{t('shell.home.emptyTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-4">
            <p className="text-sm text-muted-foreground">{t('shell.home.emptyBody')}</p>
            <Button asChild variant="outline">
              <a href="/">{t('shell.goToWallet')}</a>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export interface BackofficeHomeViewProps {
  navItems?: readonly BackofficeNavItem[];
}

export function BackofficeHomeView({ navItems: propNavItems }: BackofficeHomeViewProps) {
  const { user, token, can, organs } = useSession();
  const discoveredNavItems = useBackofficeNavItems();
  const navItems = propNavItems ?? discoveredNavItems;
  const groups = groupVisibleNavItems(navItems, { user, token, can });

  return <BackofficeHomeContent groups={groups} organs={organs} />;
}
