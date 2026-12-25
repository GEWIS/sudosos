import { useUpdateVatGroup, useVatGroupProductCount, type VatGroupResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { vatGroupErrorKey, type VatGroupErrorKey } from '../hooks/vat-groups.pure';

export interface DeleteVatGroupDialogProps {
  group: VatGroupResponse;
  canReadProducts: boolean;
  onClose: () => void;
}

export function DeleteVatGroupDialog({ group, canReadProducts, onClose }: DeleteVatGroupDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const products = useVatGroupProductCount(group.id, canReadProducts);
  const remove = useUpdateVatGroup();
  const [error, setError] = useState<VatGroupErrorKey>();
  const isCounting = canReadProducts && (products.isPending || products.isFetching);
  const countFailed = canReadProducts && products.isError;
  const productCount = canReadProducts ? products.data : undefined;

  async function confirm() {
    setError(undefined);
    try {
      await remove.mutateAsync({ id: group.id, patch: { deleted: true } });
      onClose();
    } catch (failure) {
      setError(vatGroupErrorKey(failure));
    }
  }

  return (
    <Dialog onOpenChange={(open) => (open || remove.isPending ? undefined : onClose())} open>
      <DialogContent closeLabel={t('actions.close')}>
        <DialogHeader>
          <DialogTitle className="pr-6 leading-tight break-words">
            {t('vat.deleteDialog.title', { name: group.name })}
          </DialogTitle>
          <DialogDescription>
            {t(isCounting ? 'vat.deleteDialog.checking' : 'vat.deleteDialog.description')}
          </DialogDescription>
        </DialogHeader>
        {countFailed ? (
          <Alert variant="destructive">
            {t('vat.deleteDialog.countFailed')}
            <Button onClick={() => void products.refetch()} size="sm" variant="outline">
              {t('actions.retry')}
            </Button>
          </Alert>
        ) : productCount ? (
          <Alert variant="warning">
            <span>{t('vat.deleteDialog.inUse', { count: productCount })} </span>
            <Link
              className="font-medium underline underline-offset-4"
              search={{ tab: 'products', vat: String(group.id) } as never}
              to={'/catalog' as never}
            >
              {t('vat.deleteDialog.showProducts')}
            </Link>
          </Alert>
        ) : null}
        {error ? <Alert variant="destructive">{t(`vat.errors.${error}`)}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button disabled={remove.isPending} onClick={onClose} variant="outline">
            {t('actions.cancel')}
          </Button>
          <Button
            aria-busy={remove.isPending || undefined}
            disabled={isCounting || countFailed || !!productCount || remove.isPending}
            onClick={() => void confirm()}
            variant="destructive"
          >
            {t(remove.isPending ? 'vat.deleteDialog.deleting' : 'vat.deleteDialog.confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
