import { useUpdateVatGroup, useVatGroupProductCount, type VatGroupResponse } from '@sudosos/api';
import { Alert, Button, ConfirmDialog } from '@sudosos/ui';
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
    <ConfirmDialog
      busy={remove.isPending}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('actions.close')}
      confirmDisabled={isCounting || countFailed || !!productCount}
      confirmLabel={t('vat.deleteDialog.confirm')}
      description={t(
        isCounting ? 'vat.deleteDialog.checking' : 'vat.deleteDialog.description',
      )}
      onConfirm={() => void confirm()}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      open
      pendingLabel={t('vat.deleteDialog.deleting')}
      title={t('vat.deleteDialog.title', { name: group.name })}
    >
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
    </ConfirmDialog>
  );
}
