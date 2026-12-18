import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { DomainGroup } from '../../../layouts/sections.pure';

export function SectionOverview({ groups }: { groups: readonly DomainGroup[] }) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('shell.home.title')} />
      {groups.length === 0 ? (
        <EmptyState description={t('shell.home.emptyBody')} title={t('shell.home.empty')} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => (
            <Card key={group.domain}>
              <CardHeader>
                <CardTitle>{t(`shell.domains.${group.domain}`)}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1">
                  {group.sections.map((section) => {
                    const Icon = section.icon;
                    return (
                      <li key={section.id}>
                        <Link
                          className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                          to={section.to}
                        >
                          <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                          {t(section.labelKey)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
