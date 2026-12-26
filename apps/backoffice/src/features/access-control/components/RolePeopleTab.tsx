import type { RoleResponse } from '@sudosos/api';
import { Alert, Badge, Button, Card, CardContent, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Trash2, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import {
  isAccountType,
  peoplePageCount,
  personName,
  personNumber,
  takesManualAssignments,
  type RolePerson,
} from '../hooks/people.pure';

export type RolePeopleState = 'loading' | 'error' | 'loaded';

export interface RolePeopleTabProps {
  role: Pick<RoleResponse, 'id' | 'name' | 'systemDefault' | 'ldapGroup'>;
  state: RolePeopleState;
  people: readonly RolePerson[];
  totalCount: number;
  page: number;
  canOpenUsers: boolean;
  canAssign: boolean;
  lacksGrants: boolean;
  canRemove: (person: RolePerson) => boolean;
  onAssign: () => void;
  onRemove: (person: RolePerson) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
}

const HEADER_CELL =
  'h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground';
const BODY_CELL = 'h-11 px-4 py-1 align-middle';
const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;
const UNKNOWN_ROLE = { id: 0, name: '', systemDefault: true } as const;

function ignore() {}

export function RolePeopleSkeleton() {
  return (
    <RolePeopleTab
      canAssign={false}
      canOpenUsers={false}
      canRemove={() => false}
      lacksGrants={false}
      onAssign={ignore}
      onPageChange={ignore}
      onRemove={ignore}
      onRetry={ignore}
      page={1}
      people={[]}
      role={UNKNOWN_ROLE}
      state="loading"
      totalCount={0}
    />
  );
}

export function RolePeopleTab({
  role,
  state,
  people,
  totalCount,
  page,
  canOpenUsers,
  canAssign,
  lacksGrants,
  canRemove,
  onAssign,
  onRemove,
  onPageChange,
  onRetry,
}: RolePeopleTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const editable = takesManualAssignments(role);
  const withRemove = editable && people.some(canRemove);
  const totalPages = peoplePageCount(totalCount);
  const personLinkState = breadcrumbLinkState([
    { label: t('title'), to: '/access-control' },
    {
      label: role.name,
      to: '/access-control/roles/$roleId',
      params: { roleId: String(role.id) },
      search: { tab: 'people', ...(page > 1 ? { page: String(page) } : {}) },
    },
  ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm text-muted-foreground">{t('people.note')}</p>
        {editable && canAssign ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {lacksGrants ? (
              <p className="text-sm text-muted-foreground">{t('errors.escalation')}</p>
            ) : null}
            <Button disabled={lacksGrants} onClick={onAssign} type="button">
              <UserPlus aria-hidden="true" className="size-4" />
              {t('actions.assignPerson')}
            </Button>
          </div>
        ) : null}
      </div>

      <Card className="overflow-hidden" data-testid="role-people-card">
        <CardContent className="p-0">
          <div
            aria-busy={state === 'loading' || undefined}
            className="flex min-h-68 flex-col overflow-x-auto"
            data-testid="role-people-body"
          >
            {state === 'error' ? (
              <div className="p-4">
                <Alert variant="destructive">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span>{t('people.loadError')}</span>
                    <Button onClick={onRetry} size="sm" type="button" variant="outline">
                      {t('actions.retry')}
                    </Button>
                  </div>
                </Alert>
              </div>
            ) : state === 'loaded' && people.length === 0 ? (
              <p className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
                {t('people.empty')}
              </p>
            ) : (
              <>
                {state === 'loading' ? (
                  <p className="sr-only" role="status">
                    {t('people.loading')}
                  </p>
                ) : null}
                <table className="w-full text-sm">
                  <thead className="border-b border-border">
                    <tr>
                      <th className={`${HEADER_CELL} w-2/5`} scope="col">
                        {t('people.columns.name')}
                      </th>
                      <th className={`${HEADER_CELL} w-1/4`} scope="col">
                        {t('people.columns.type')}
                      </th>
                      <th className={HEADER_CELL} scope="col">
                        {t('people.columns.number')}
                      </th>
                      {withRemove ? (
                        <th className={`${HEADER_CELL} w-24`} scope="col">
                          <span className="sr-only">{t('actions.remove')}</span>
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  {state === 'loading' ? (
                    <tbody aria-hidden="true" className="divide-y divide-border">
                      {SKELETON_ROWS.map((row) => (
                        <tr key={row}>
                          <td className={BODY_CELL}>
                            <Skeleton className="h-5 w-40" />
                          </td>
                          <td className={BODY_CELL}>
                            <Skeleton className="h-6 w-20 rounded-full" />
                          </td>
                          <td className={BODY_CELL}>
                            <Skeleton className="h-5 w-14" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ) : (
                    <tbody className="divide-y divide-border">
                      {people.map((person) => {
                        const name = personName(person);
                        return (
                          <tr key={person.id}>
                            <td className={BODY_CELL}>
                              <div className="flex flex-wrap items-center gap-2">
                                {canOpenUsers ? (
                                  <Link
                                    className="font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                                    params={{ userId: String(person.id) }}
                                    state={personLinkState}
                                    to="/users/$userId"
                                  >
                                    {name}
                                  </Link>
                                ) : (
                                  <span className="font-medium">{name}</span>
                                )}
                                {person.active ? null : (
                                  <Badge variant="neutral">{t('people.inactive')}</Badge>
                                )}
                              </div>
                            </td>
                            <td className={BODY_CELL}>
                              <Badge variant="neutral">
                                {isAccountType(person.type)
                                  ? t(`people.types.${person.type}`)
                                  : person.type}
                              </Badge>
                            </td>
                            <td
                              className={`${BODY_CELL} font-mono text-xs tabular-nums text-muted-foreground`}
                            >
                              {personNumber(person)}
                            </td>
                            {withRemove ? (
                              <td className={`${BODY_CELL} text-right`}>
                                {canRemove(person) ? (
                                  <Button
                                    aria-label={t('people.removeLabel', { name })}
                                    onClick={() => onRemove(person)}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                  >
                                    <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                                    {t('actions.remove')}
                                  </Button>
                                ) : null}
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  )}
                </table>
              </>
            )}
          </div>

          <div
            className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3"
            data-testid="role-people-pagination"
          >
            {state === 'loaded' ? (
              <p className="text-sm tabular-nums text-muted-foreground">
                {t('people.pageSummary', { page, totalPages, count: totalCount })}
              </p>
            ) : state === 'loading' ? (
              <Skeleton className="h-5 w-36" />
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button
                disabled={state !== 'loaded' || page <= 1}
                onClick={() => onPageChange(page - 1)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('people.previous')}
              </Button>
              <Button
                disabled={state !== 'loaded' || page >= totalPages}
                onClick={() => onPageChange(page + 1)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('people.next')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
