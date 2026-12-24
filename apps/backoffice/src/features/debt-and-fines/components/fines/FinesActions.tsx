import { Button } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Gavel, Mail } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';

export interface FinesActionsProps {
  canRemind: boolean;
  canStart: boolean;
  debtorCount: number;
  selectedCount: number;
  trail: readonly BreadcrumbCrumb[];
  onClearSelection: () => void;
  onRemind: () => void;
}

export function FinesActions({
  canRemind,
  canStart,
  debtorCount,
  selectedCount,
  trail,
  onClearSelection,
  onRemind,
}: FinesActionsProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  if (!canRemind && !canStart) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="fines-actions">
      {canStart ? (
        <Button asChild>
          <Link state={breadcrumbLinkState(trail)} to="/debt-and-fines/fine-rounds/new">
            <Gavel aria-hidden="true" className="size-4" />
            {t('fineRounds.start')}
          </Link>
        </Button>
      ) : null}
      {canRemind ? (
        <Button
          disabled={selectedCount === 0 && debtorCount === 0}
          onClick={onRemind}
          type="button"
          variant="outline"
        >
          <Mail aria-hidden="true" className="size-4" />
          {selectedCount > 0
            ? t('debtors.reminder.open.selected', { count: selectedCount })
            : debtorCount > 0
              ? t('debtors.reminder.open.all', { count: debtorCount })
              : t('debtors.reminder.open.none')}
        </Button>
      ) : null}
      {selectedCount > 0 ? (
        <Button onClick={onClearSelection} size="sm" type="button" variant="ghost">
          {t('debtors.selection.clear')}
        </Button>
      ) : null}
    </div>
  );
}
