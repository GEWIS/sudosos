import type { BalanceResponse } from '@sudosos/api';
import {
  Button,
  Checkbox,
  formatMoney,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@sudosos/ui';
import { useId } from 'react';
import { Mail, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatUserName, moneyLocale, sumCents } from '../../hooks/debt.pure';
import { DebtListCard, type DebtColumn, type DebtListState } from '../shared/DebtListCard';
import { NameSearch } from '../shared/NameSearch';
import type { DebtTabProps } from '../shared/tab-props';
import { useDebtorColumns } from './useDebtorColumns';

export interface ActiveDebtorsCardProps extends DebtTabProps {
  state: DebtListState;
  debtors: readonly BalanceResponse[];
  canOpenUser: boolean;
  canRemind: boolean;
  selected: ReadonlyMap<number, string>;
  onRemind: () => void;
  onSelectedChange: (selected: ReadonlyMap<number, string>) => void;
  onRetry: () => void;
}

export function ActiveDebtorsCard({
  state,
  debtors,
  search,
  trail,
  canOpenUser,
  canRemind,
  selected,
  onRemind,
  onSearchChange,
  onSelectedChange,
  onRetry,
}: ActiveDebtorsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const id = useId();
  const filtered =
    search.type !== undefined || search.hasFine || search.hideSmall || search.name !== '';
  const selectedCount = debtors.filter((debtor) => selected.has(debtor.id)).length;

  function select(people: readonly BalanceResponse[], included: boolean) {
    const next = new Map(selected);
    for (const person of people) {
      if (included) next.set(person.id, formatUserName(person));
      else next.delete(person.id);
    }
    onSelectedChange(next);
  }

  const selection: DebtColumn<BalanceResponse> = {
    id: 'select',
    skeleton: 'w-5',
    narrow: true,
    header: (
      <Checkbox
        aria-label={t('debtors.selection.all')}
        checked={
          selectedCount === 0 ? false : selectedCount === debtors.length ? true : 'indeterminate'
        }
        className="align-middle"
        disabled={debtors.length === 0}
        onCheckedChange={() => select(debtors, selectedCount < debtors.length)}
      />
    ),
    cell: (debtor) => (
      <Checkbox
        aria-label={t('debtors.selection.person', { name: formatUserName(debtor) })}
        checked={selected.has(debtor.id)}
        onCheckedChange={(checked) => select([debtor], checked === true)}
      />
    ),
  };
  const columns = useDebtorColumns(canOpenUser, trail);

  return (
    <DebtListCard
      actions={
        canRemind ? (
          <>
            {selected.size > 0 ? (
              <Button
                onClick={() => onSelectedChange(new Map())}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t('debtors.selection.clear')}
              </Button>
            ) : null}
            <Button
              disabled={selected.size === 0 && debtors.length === 0}
              onClick={onRemind}
              type="button"
              variant="outline"
            >
              <Mail aria-hidden="true" className="size-4" />
              {selected.size > 0
                ? t('debtors.reminder.open.selected', { count: selected.size })
                : debtors.length > 0
                  ? t('debtors.reminder.open.all', { count: debtors.length })
                  : t('debtors.reminder.open.none')}
            </Button>
          </>
        ) : undefined
      }
      description={
        <div className="flex flex-wrap items-center gap-2 text-foreground">
          <NameSearch
            className="max-w-52 grow basis-40"
            onChange={(name) => onSearchChange({ name })}
            value={search.name}
          />
          <div className="mx-1 flex items-center gap-2.5">
            <Switch
              checked={search.hasFine}
              id={`${id}-fines`}
              onCheckedChange={(hasFine) => onSearchChange({ hasFine })}
            />
            <Label htmlFor={`${id}-fines`}>{t('debtors.filters.hasFine')}</Label>
          </div>
          <div className="mx-1 flex items-center gap-2.5">
            <Switch
              checked={search.hideSmall}
              id={`${id}-small`}
              onCheckedChange={(hideSmall) => onSearchChange({ hideSmall })}
            />
            <Label htmlFor={`${id}-small`}>{t('debtors.filters.hideSmall')}</Label>
          </div>
          <Label className="sr-only" htmlFor={`${id}-type`} id={`${id}-type-label`}>
            {t('debtors.filters.type')}
          </Label>
          <Select
            onValueChange={(value) =>
              onSearchChange({
                type: value === 'MEMBER' || value === 'LOCAL_USER' ? value : undefined,
              })
            }
            value={search.type ?? 'all'}
          >
            <SelectTrigger aria-labelledby={`${id}-type-label`} className="w-44" id={`${id}-type`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('debtors.filters.allTypes')}</SelectItem>
              <SelectItem value="MEMBER">{t('debtors.filters.members')}</SelectItem>
              <SelectItem value="LOCAL_USER">{t('debtors.filters.localUsers')}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            disabled={!filtered}
            onClick={() =>
              onSearchChange({ type: undefined, hasFine: false, hideSmall: false, name: '' })
            }
            size="sm"
            type="button"
            variant="outline"
          >
            <X aria-hidden="true" className="size-3.5" />
            {t('common.clearFilters')}
          </Button>
        </div>
      }
      columns={canRemind ? [selection, ...columns] : columns}
      defaultSort="balance"
      emptyMessage={t(filtered ? 'debtors.noMatches' : 'debtors.empty')}
      errorMessage={t('debtors.loadError')}
      onRetry={onRetry}
      rows={debtors}
      state={state}
      tab={{ search, onSearchChange }}
      testId="active-debtors"
      summary={t('debtors.summary', {
        count: debtors.length,
        amount: formatMoney(
          -sumCents(debtors.map(({ amount }) => amount)),
          moneyLocale(i18n.language),
        ),
      })}
      title={t('debtors.title')}
    />
  );
}
