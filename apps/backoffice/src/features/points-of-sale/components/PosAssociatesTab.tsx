import type {
  PointOfSaleAssociateResponse,
  PointOfSaleAssociateUsersResponse,
} from '@sudosos/api';
import {
  Alert,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { personName, type PosListState } from '../hooks/pos.pure';
import { LoadFailed } from './LoadFailed';

export interface PosAssociatesTabProps {
  state: PosListState;
  associates?: PointOfSaleAssociateUsersResponse;
  cashierRoleNames: readonly string[];
  selfService: boolean;
  canSeeEmail: boolean;
  canOpenUsers: boolean;
  trail: readonly BreadcrumbCrumb[];
  onRetry: () => void;
}

interface PeopleListProps {
  people: readonly PointOfSaleAssociateResponse[];
  canSeeEmail: boolean;
  canOpenUsers: boolean;
  trail: readonly BreadcrumbCrumb[];
}

const ROW = 'flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-2 text-sm';

function PeopleList({ people, canSeeEmail, canOpenUsers, trail }: PeopleListProps) {
  return (
    <ul className="divide-y divide-border/60">
      {people.map((person) => (
        <li className={ROW} key={person.id}>
          {canOpenUsers ? (
            <Link
              className="min-w-0 truncate font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
              params={{ userId: String(person.id) }}
              state={breadcrumbLinkState(trail)}
              to="/users/$userId"
            >
              {personName(person)}
            </Link>
          ) : (
            <span className="min-w-0 truncate font-medium text-foreground">
              {personName(person)}
            </span>
          )}
          {canSeeEmail && person.email ? (
            <span className="min-w-0 truncate text-muted-foreground">{person.email}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function PeopleSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-busy="true" className="divide-y divide-border/60">
      {Array.from({ length: rows }, (_, row) => (
        <div className={ROW} key={row}>
          <Skeleton className="h-5 w-36" />
        </div>
      ))}
    </div>
  );
}

export function PosAssociatesTab({
  state,
  associates,
  cashierRoleNames,
  selfService,
  canSeeEmail,
  canOpenUsers,
  trail,
  onRetry,
}: PosAssociatesTabProps) {
  const { t } = useTranslation();

  if (state === 'error') {
    return <LoadFailed onRetry={onRetry} title={t('points-of-sale.associates.errorTitle')} />;
  }

  const listProps = { canSeeEmail, canOpenUsers, trail };
  const roles = cashierRoleNames.join(', ');
  const cashiers = associates?.cashiers ?? [];
  const cashiersText = !roles
    ? t('points-of-sale.associates.noCashierRoles')
    : associates && cashiers.length === 0
      ? t('points-of-sale.associates.noCashiers', { roles })
      : t('points-of-sale.associates.cashiersHint', { roles });

  return (
    <div className="flex flex-col gap-4">
      {selfService ? (
        <Alert variant="info">{t('points-of-sale.associates.selfServiceNote')}</Alert>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <Card className="min-w-0" data-testid="pos-owner">
          <CardHeader className="pb-2">
            <CardTitle>{t('points-of-sale.associates.owner')}</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            {associates ? (
              <PeopleList {...listProps} people={[associates.owner]} />
            ) : (
              <PeopleSkeleton rows={1} />
            )}
          </CardContent>
          <CardHeader className="border-t border-border/70 pt-5 pb-2">
            <CardTitle>{t('points-of-sale.associates.members')}</CardTitle>
            <CardDescription>
              {associates?.ownerMembers.length === 0
                ? t('points-of-sale.associates.noMembers')
                : t('points-of-sale.associates.membersHint')}
            </CardDescription>
          </CardHeader>
          <CardContent className="pb-4">
            {associates ? (
              <PeopleList {...listProps} people={associates.ownerMembers} />
            ) : (
              <PeopleSkeleton rows={3} />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0" data-testid="pos-cashiers">
          <CardHeader className="pb-2">
            <CardTitle>{t('points-of-sale.associates.cashiers')}</CardTitle>
            <CardDescription>{cashiersText}</CardDescription>
          </CardHeader>
          <CardContent className="pb-4">
            {associates ? (
              <PeopleList {...listProps} people={cashiers} />
            ) : roles ? (
              <PeopleSkeleton rows={2} />
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
