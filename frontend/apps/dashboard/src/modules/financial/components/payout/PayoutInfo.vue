<template>
  <div v-if="payout">
    <div class="flex flex-col gap-2">
      <span>
        {{ t('modules.financial.payout.requestedBy') }}
        <UserLink :user="payout.requestedBy" />
      </span>
      <table class="my-1 table text-left">
        <thead>
          <tr>
            <th>{{ t('modules.financial.forms.payout.bankAccountNumber') }}</th>
            <th>{{ t('modules.financial.forms.payout.bankAccountName') }}</th>
            <th>{{ t('common.amount') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!loading">
            <td>{{ (payout as PayoutRequestResponse).bankAccountNumber }}</td>
            <td>{{ (payout as PayoutRequestResponse).bankAccountName }}</td>
            <td>{{ formatPrice(payout.amount) }}</td>
          </tr>
          <tr v-else>
            <td><Skeleton class="h-1rem my-1 surface-300 w-6" /></td>
            <td><Skeleton class="h-1rem my-1 surface-300 w-6" /></td>
            <td><Skeleton class="h-1rem my-1 surface-300 w-6" /></td>
          </tr>
        </tbody>
      </table>
      <div class="flex flex-col">
        <span>{{ t('common.createdAt') + ': ' }}{{ formatDateFromString(payout.createdAt) }}</span>
        <span>{{ t('common.updatedAt') + ': ' }}{{ formatDateFromString(payout.updatedAt) }}</span>
      </div>
    </div>
    <div v-if="isApproved && payout.approvedBy" class="mt-1">
      <span class="font-italic text-sm">
        {{
          t('modules.financial.payout.approvedBy', {
            approvedBy: payout.approvedBy.firstName + ' ' + payout.approvedBy.lastName,
          })
        }}
      </span>
    </div>
    <Message v-if="isCreated && payout.closeAccount" class="mt-3" severity="warn">
      {{ t('modules.financial.payout.closesAccount') }}
    </Message>
    <div class="flex flex-row gap-2 justify-end mt-3 w-full">
      <div v-if="isCreated" class="flex flex-row gap-2">
        <Button
          :disabled="loading || payout.amount.amount <= 0"
          icon="pi pi-check"
          :label="t('modules.financial.payout.approve')"
          severity="success"
          @click="approvePayout"
        />
        <Button icon="pi pi-times" :label="t('modules.financial.payout.deny')" severity="danger" @click="denyPayout" />
      </div>
      <Button
        v-if="isApproved"
        :disabled="downloadingPdf"
        icon="pi pi-file-export"
        :label="t('common.downloadPdf')"
        severity="danger"
        type="button"
        @click="() => downloadPdf(payoutId)"
      />
      <Button icon="pi pi-times" :label="t('common.close')" severity="secondary" @click="closeModal" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, type ComputedRef, onMounted, ref } from 'vue';
import { type AxiosError, isAxiosError } from 'axios';
import type { PayoutRequestErrorResponse, PayoutRequestResponse } from '@gewis/sudosos-client';
import { BasePayoutRequestResponseStatusEnum } from '@gewis/sudosos-client';
import { useI18n } from 'vue-i18n';
import { useToast } from 'openvue/usetoast';
import { handleError } from '@/utils/errorUtils';
import { formatDateFromString, formatPrice } from 'sudosos-dashboard/src/utils/formatterUtils';
import { type PayoutResponse, usePayoutStore } from '@/stores/payout.store';
import UserLink from '@/components/UserLink.vue';

const { t } = useI18n();
const toast = useToast();

const emits = defineEmits(['close', 'payout:approved', 'payout:denied', 'payout:amountChanged']);

const props = defineProps({
  payoutId: {
    type: Number,
    required: true,
  },
});

// Retrieve all payouts with the given state
const payoutStore = usePayoutStore();
const payout: ComputedRef<PayoutResponse | null> = computed(() => payoutStore.getPayout(props.payoutId));

const loading = ref<boolean>(true);
const downloadingPdf = ref<boolean>(false);

const isApproved = computed(() => {
  if (!payout.value) return false;
  return payout.value.status === BasePayoutRequestResponseStatusEnum.Approved;
});

const isCreated = computed(() => {
  if (!payout.value) return false;
  return payout.value.status === BasePayoutRequestResponseStatusEnum.Created;
});

const fetchPayout = async () => {
  loading.value = true;
  await payoutStore
    .fetchPayout(props.payoutId)
    .catch((err) => {
      handleError(err, toast);
    })
    .finally(() => {
      loading.value = false;
    });
};

onMounted(fetchPayout);

const approvePayout = async () => {
  if (!payout.value) return;
  await payoutStore
    .approvePayout(payout.value.id, payout.value.amount)
    .then(() => {
      toast.add({ severity: 'success', summary: 'Success', detail: 'Payout approved successfully.', life: 3000 });
      emits('payout:approved');
      emits('close');
    })
    .catch(async (err: AxiosError<PayoutRequestErrorResponse>) => {
      const code = isAxiosError(err) ? err.response?.data?.code : undefined;
      if (code === 'AMOUNT_CHANGED') {
        toast.add({
          severity: 'warn',
          summary: t('modules.financial.payout.amountChanged'),
          detail: t('modules.financial.payout.amountChangedDetail'),
          life: 8000,
        });
      } else {
        handleError(err, toast);
      }
      // Both mean that the balance is not the amount on screen, or can no longer be paid out.
      if (code === 'AMOUNT_CHANGED' || code === 'INSUFFICIENT_BALANCE') {
        emits('payout:amountChanged');
        await fetchPayout();
      }
    });
};

const denyPayout = async () => {
  if (!payout.value) return;
  await payoutStore
    .denyPayout(payout.value.id)
    .then(() => {
      toast.add({ severity: 'success', summary: 'Success', detail: 'Payout denied successfully.', life: 3000 });
      emits('payout:denied');
      emits('close');
    })
    .catch((err) => handleError(err, toast));
};

const closeModal = () => {
  emits('close');
};

const downloadPdf = (id: number) => {
  downloadingPdf.value = true;
  payoutStore
    .downloadPdf(id)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payout-request-${id}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    })
    .catch((err) => {
      handleError(err, toast);
    })
    .finally(() => {
      downloadingPdf.value = false;
    });
};
</script>

<style scoped lang="scss"></style>
