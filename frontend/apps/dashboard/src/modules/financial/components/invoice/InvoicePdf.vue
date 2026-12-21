<template>
  <CardComponent header="">
    <template #topAction>
      <div class="flex flex-row gap-1 justify-between" style="width: 40vw">
        <div>
          <Button
            icon="pi pi-arrow-right-arrow-left"
            :label="showTable ? t('modules.financial.invoice.invoice') : t('modules.financial.invoice.table')"
            severity="primary"
            @click="showTable = !showTable"
          />
        </div>
        <div class="flex flex-row gap-3">
          <Button
            icon="pi pi-sync"
            :label="t('modules.financial.invoice.recompile')"
            severity="primary"
            @click="reloadPdf(true)"
          />
          <Button
            icon="pi pi-refresh"
            :label="t('modules.financial.invoice.reload')"
            severity="secondary"
            @click="reloadPdf()"
          />
        </div>
      </div>
    </template>
    <div class="pdf-display" :class="{ hidden: showTable }">
      <div
        v-if="missingPdf && pdfLoaded"
        class="items-center flex flex-col h-full justify-center text-4xl text-red-500 w-full"
      >
        <i class="pi pi-exclamation-triangle text-5xl"></i>
        {{ t('modules.financial.invoice.missingPdf') }}
      </div>
      <Skeleton v-if="!pdfLoaded" class="h-full w-full" />
      <vue-pdf-app v-if="showPdf" class="h-full w-full z-index" :pdf="pdfUrl" />
    </div>
    <div class="overflow-scroll pdf-display" :class="{ hidden: !showTable }">
      <InvoiceEntriesTable :invoice="invoice" />
    </div>
  </CardComponent>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useToast } from 'openvue/usetoast';
import type { InvoiceResponse } from '@gewis/sudosos-client';
import { InvoiceStatusResponseStateEnum } from '@gewis/sudosos-client';
import type { AxiosError } from 'axios';
import VuePdfApp from 'vue3-pdf-app';
import { useI18n } from 'vue-i18n';
import { handleError } from '@/utils/errorUtils';
import { useInvoiceStore } from '@/stores/invoice.store';
import CardComponent from '@/components/CardComponent.vue';
import InvoiceEntriesTable from '@/modules/financial/components/invoice/InvoiceEntriesTable.vue';

const { t } = useI18n();

const invoiceStore = useInvoiceStore();
const toast = useToast();
const invoice = computed(() => invoiceStore.getInvoice(props.invoiceId) as InvoiceResponse);

const props = defineProps({
  invoiceId: {
    type: Number,
    required: true,
  },
});

const pdfUrl = ref('');
const showPdf = computed(() => pdfLoaded.value && !missingPdf.value && pdfUrl.value !== '');
const showTable = ref(false);
const pdfLoaded = ref(false);
const missingPdf = computed(() => !invoice.value?.pdf);

let unmounted = false;
let requestId = 0;

const revokePdfUrl = () => {
  if (pdfUrl.value === '') return;
  URL.revokeObjectURL(pdfUrl.value);
  pdfUrl.value = '';
};

const loadPdf = async () => {
  if (!invoice.value) return;
  const currentRequest = ++requestId;
  pdfLoaded.value = false;
  try {
    const blob = await invoiceStore.downloadInvoicePdf(invoice.value.id);
    if (unmounted || currentRequest !== requestId) return;
    revokePdfUrl();
    pdfUrl.value = URL.createObjectURL(blob);
  } catch (error) {
    if (unmounted || currentRequest !== requestId) return;
    handleError(error as AxiosError, toast);
  } finally {
    if (!unmounted && currentRequest === requestId) {
      pdfLoaded.value = true;
    }
  }
};

onMounted(() => {
  if (invoice.value?.pdf) {
    void loadPdf();
  } else {
    pdfLoaded.value = true;
  }
});

watch(
  () => invoice.value?.currentState?.state,
  (state, previous) => {
    if (state === InvoiceStatusResponseStateEnum.Deleted && previous && previous !== state && invoice.value?.pdf) {
      void loadPdf();
    }
  },
);

onBeforeUnmount(() => {
  unmounted = true;
  revokePdfUrl();
});

const reloadPdf = async (force = false) => {
  if (!invoice.value) return;
  const currentRequest = ++requestId;
  pdfLoaded.value = false;
  try {
    await invoiceStore.fetchInvoicePdf(invoice.value.id, force);
    if (unmounted || currentRequest !== requestId) return;
    const blob = await invoiceStore.downloadInvoicePdf(invoice.value.id);
    if (unmounted || currentRequest !== requestId) return;
    revokePdfUrl();
    pdfUrl.value = URL.createObjectURL(blob);
  } catch (error) {
    if (unmounted || currentRequest !== requestId) return;
    handleError(error as AxiosError, toast);
  } finally {
    if (!unmounted && currentRequest === requestId) {
      pdfLoaded.value = true;
    }
  }
};
</script>

<style scoped lang="scss">
.pdf-display {
  height: 80vh;
  width: 40vw;
}

:deep(.pdf-app .toolbar) {
  z-index: 3 !important;
}

:deep(.pdf-app #sidebarContainer) {
  z-index: 3 !important;
}
</style>
