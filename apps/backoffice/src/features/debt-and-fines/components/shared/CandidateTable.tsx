import { Checkbox, Skeleton } from '@sudosos/ui';
import { DebtListCard, type DebtColumn, type DebtListState } from './DebtListCard';

export interface CandidateTableProps<TRow extends { id: number }> {
  testId: string;
  title: string;
  explanation: string;
  defaultSort?: string;
  state: DebtListState;
  rows: readonly TRow[];
  columns: readonly DebtColumn<TRow>[];
  excludedIds: ReadonlySet<number>;
  nameOf: (row: TRow) => string;
  selectLabel: (name: string) => string;
  selectAllLabel: string;
  selectedSummary: string;
  emptyMessage: string;
  errorMessage: string;
  onRetry: () => void;
  onExcludedChange: (excludedIds: ReadonlySet<number>) => void;
  skeletonRows?: number;
}

export function CandidateTable<TRow extends { id: number }>({
  testId,
  title,
  explanation,
  defaultSort = 'name',
  state,
  rows,
  columns,
  excludedIds,
  nameOf,
  selectLabel,
  selectAllLabel,
  selectedSummary,
  emptyMessage,
  errorMessage,
  onRetry,
  onExcludedChange,
  skeletonRows = 3,
}: CandidateTableProps<TRow>) {
  const excludedCount = rows.filter(({ id }) => excludedIds.has(id)).length;

  function toggle(id: number, included: boolean) {
    const next = new Set(excludedIds);
    if (included) next.delete(id);
    else next.add(id);
    onExcludedChange(next);
  }

  const selection: DebtColumn<TRow> = {
    id: 'select',
    skeleton: 'w-5',
    narrow: true,
    header: (
      <Checkbox
        aria-label={selectAllLabel}
        checked={
          rows.length === 0 || excludedCount === rows.length
            ? false
            : excludedCount === 0
              ? true
              : 'indeterminate'
        }
        className="align-middle"
        disabled={rows.length === 0}
        onCheckedChange={() =>
          onExcludedChange(
            excludedCount === 0 ? new Set(rows.map(({ id }) => id)) : new Set<number>(),
          )
        }
      />
    ),
    cell: (row) => (
      <Checkbox
        aria-label={selectLabel(nameOf(row))}
        checked={!excludedIds.has(row.id)}
        onCheckedChange={(checked) => toggle(row.id, checked === true)}
      />
    ),
  };

  return (
    <DebtListCard
      columns={[selection, ...columns]}
      defaultSort={defaultSort}
      explanation={explanation}
      emptyMessage={emptyMessage}
      errorMessage={errorMessage}
      footer={
        state === 'loading' ? (
          <Skeleton className="h-5 w-32" />
        ) : state === 'loaded' ? (
          <p className="min-h-5 text-sm tabular-nums text-muted-foreground">{selectedSummary}</p>
        ) : undefined
      }
      onRetry={onRetry}
      rows={rows}
      skeletonRows={skeletonRows}
      state={state}
      testId={testId}
      title={title}
    />
  );
}
