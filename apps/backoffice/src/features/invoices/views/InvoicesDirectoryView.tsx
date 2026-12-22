import { useInvoiceDrift, useInvoicesList, useSession } from '@sudosos/api';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { DriftBanner } from '../components/directory/DriftBanner';
import {
  InvoicesDirectoryContent,
  type InvoicesDirectoryState,
} from '../components/directory/InvoicesDirectoryContent';
import { RecipientFilter } from '../components/directory/RecipientFilter';
import {
  parseInvoicesSearch,
  toInvoicesListParams,
  toInvoicesSearchParams,
  type InvoicesSearch,
} from '../hooks/search.pure';

const LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;
const TYPED_FILTERS = ['q', 'from', 'till'] as const;

function definedParams(search: InvoicesSearch): Record<string, string> {
  return Object.fromEntries(
    Object.entries(toInvoicesSearchParams(search)).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
}

export function InvoicesDirectoryView() {
  const { t } = useTranslation();
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parseInvoicesSearch(useSearch({ strict: false }) as Record<string, unknown>);

  const canList = can('get', 'all', 'Invoice', '*');
  const canCreate = can('create', 'all', 'Invoice', '*');
  const canLookUpUsers = LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );

  const list = useInvoicesList(toInvoicesListParams(search), canList);
  const drift = useInvoiceDrift(canList);

  const totalCount = list.data?._pagination.count ?? 0;
  const lastPage = Math.ceil(totalCount / search.pageSize);
  const pastTheEnd = list.data?.records.length === 0 && lastPage > 0 && search.page > lastPage;

  const state: InvoicesDirectoryState = pastTheEnd
    ? 'loading'
    : list.data
      ? 'loaded'
      : list.isError
        ? 'error'
        : 'loading';

  const trail: readonly BreadcrumbCrumb[] = [
    { label: t('invoices.title'), to: '/invoices', search: definedParams(search) },
  ];

  function handleSearchChange(patch: Partial<InvoicesSearch>) {
    void navigate({
      to: '/invoices',
      search: toInvoicesSearchParams({ ...search, ...patch }),
      replace: TYPED_FILTERS.some((key) => key in patch),
    });
  }

  function handleClearFilters() {
    void navigate({
      to: '/invoices',
      search: toInvoicesSearchParams({ ...parseInvoicesSearch({}), pageSize: search.pageSize }),
    });
  }

  return (
    <>
      {pastTheEnd ? (
        <Navigate
          replace
          search={toInvoicesSearchParams({ ...search, page: lastPage })}
          to="/invoices"
        />
      ) : null}
      <InvoicesDirectoryContent
        canCreate={canCreate}
        canList={canList}
        driftBanner={<DriftBanner drift={drift.data ?? []} trail={trail} />}
        invoices={list.data?.records ?? []}
        onClearFilters={handleClearFilters}
        onNewInvoice={() =>
          void navigate({ to: '/invoices/new', state: breadcrumbLinkState(trail) })
        }
        onRetry={() => void list.refetch()}
        onSearchChange={handleSearchChange}
        onSelectInvoice={(invoiceId) =>
          void navigate({
            to: '/invoices/$invoiceId',
            params: { invoiceId: String(invoiceId) },
            state: breadcrumbLinkState(trail),
          })
        }
        recipientFilter={
          canLookUpUsers ? (
            <RecipientFilter
              onChange={(toId) => handleSearchChange({ toId, page: 1 })}
              toId={search.toId}
            />
          ) : undefined
        }
        search={search}
        state={state}
        totalCount={totalCount}
        trail={trail}
      />
    </>
  );
}
