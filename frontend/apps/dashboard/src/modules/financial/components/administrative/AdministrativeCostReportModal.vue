<template>
  <Dialog
    ref="dialog"
    :draggable="false"
    :header="t('modules.financial.administrative.report.title')"
    modal
    :visible="visible"
    @hide="emit('close')"
    @show="handleShow"
    @update:visible="emit('update:visible', $event)"
  >
    <div class="flex flex-col gap-6">
      <div v-if="canCreate" class="flex flex-col gap-4">
        <div class="flex flex-col gap-2">
          <label class="font-semibold">{{ t('modules.financial.administrative.report.fromDate') }}</label>
          <DatePicker
            v-model="fromDate"
            date-format="dd-mm-yy"
            :max-date="toDate || undefined"
            :placeholder="t('common.placeholders.selectFromDate')"
          />
        </div>
        <div class="flex flex-col gap-2">
          <label class="font-semibold">{{ t('modules.financial.administrative.report.toDate') }}</label>
          <DatePicker
            v-model="toDate"
            date-format="dd-mm-yy"
            :min-date="fromDate || undefined"
            :placeholder="t('common.placeholders.selectToDate')"
          />
        </div>
        <div class="flex flex-col gap-2">
          <label class="font-semibold" for="administrative-cost-report-reference">
            {{ t('modules.financial.administrative.report.reference') }}
          </label>
          <InputText
            id="administrative-cost-report-reference"
            v-model="reference"
            :placeholder="t('modules.financial.administrative.report.reference')"
            type="text"
          />
        </div>
        <Button
          class="self-end"
          :disabled="!isComplete || isCreating"
          icon="pi pi-file-export"
          :label="t('modules.financial.administrative.report.create')"
          :loading="isCreating"
          @click="createReport"
        />
      </div>

      <DataTable
        data-key="id"
        :first="skip"
        lazy
        :loading="isLoading"
        paginator
        :rows="ROWS"
        :total-records="count"
        :value="reports"
        @page="onPage"
      >
        <template #empty>{{ t('modules.financial.administrative.report.empty') }}</template>
        <Column field="id" :header="t('common.id')">
          <template #body="{ data }">
            <span class="flex flex-row items-center gap-2">
              {{ reportNumber(data.id) }}
              <Tag
                v-if="data.cancelledAt"
                severity="danger"
                :value="t('modules.financial.administrative.report.cancelled')"
              />
            </span>
          </template>
        </Column>
        <Column :header="t('modules.financial.administrative.report.period')">
          <template #body="{ data }">
            {{ `${formatDateFromString(data.fromDate)} – ${formatDateFromString(data.toDate)}` }}
          </template>
        </Column>
        <Column field="reference" :header="t('modules.financial.administrative.report.reference')" />
        <Column :header="t('common.amount')">
          <template #body="{ data }">{{ formatDineroObject(data.totalAmountInclVat) }}</template>
        </Column>
        <Column :header="t('common.actions')">
          <template #body="{ data }">
            <span class="flex flex-row gap-2">
              <Button
                v-tooltip.top="t('common.downloadPdf')"
                :aria-label="t('common.downloadPdf')"
                class="p-button-rounded p-button-text p-button-plain"
                icon="pi pi-download"
                type="button"
                @click="downloadReport(data.id)"
              />
              <Button
                v-if="canDelete && !data.cancelledAt"
                v-tooltip.top="t('common.delete')"
                :aria-label="t('common.delete')"
                class="p-button-rounded p-button-text p-button-plain"
                icon="pi pi-trash"
                type="button"
                @click="confirmDelete(data.id)"
              />
            </span>
          </template>
        </Column>
      </DataTable>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { InactiveAdministrativeCostReportResponse } from '@gewis/sudosos-client';
import { addListenerOnDialogueOverlay, isAllowed } from '@sudosos/sudosos-frontend-common';
import { useI18n } from 'vue-i18n';
import type { DataTablePageEvent } from 'openvue/datatable';
import { useConfirm } from 'openvue/useconfirm';
import { useToast } from 'openvue/usetoast';
import type { AxiosError } from 'axios';
import apiService from '@/services/ApiService';
import { handleError } from '@/utils/errorUtils';
import { formatDateFromString, formatDineroObject } from '@/utils/formatterUtils';

interface Props {
  visible?: boolean;
}

withDefaults(defineProps<Props>(), {
  visible: false,
});

const emit = defineEmits<{
  'update:visible': [value: boolean];
  close: [];
}>();

const ROWS = 5;

const { t } = useI18n();
const toast = useToast();
const confirm = useConfirm();
const dialog = ref();

const canCreate = computed(() => isAllowed('create', ['all'], 'InactiveAdministrativeCost', ['any']));
const canDelete = computed(() => isAllowed('delete', ['all'], 'InactiveAdministrativeCost', ['any']));

const fromDate = ref<Date | null>(null);
const toDate = ref<Date | null>(null);
const reference = ref('');
const isCreating = ref(false);

const reports = ref<InactiveAdministrativeCostReportResponse[]>([]);
const count = ref(0);
const skip = ref(0);
const isLoading = ref(false);

const isComplete = computed(
  () => fromDate.value !== null && toDate.value !== null && reference.value.trim().length > 0,
);

function handleShow() {
  addListenerOnDialogueOverlay(dialog.value);
  skip.value = 0;
  void fetchReports();
}

function onPage(event: DataTablePageEvent) {
  skip.value = event.first;
  void fetchReports();
}

async function fetchReports() {
  isLoading.value = true;
  try {
    const { data } = await apiService.inactiveAdministrativeCosts.listInactiveAdministrativeCostReports({
      take: ROWS,
      skip: skip.value,
    });
    reports.value = data.records;
    count.value = data._pagination.count ?? 0;
  } catch (err) {
    handleError(err as AxiosError, toast);
  } finally {
    isLoading.value = false;
  }
}

function reportNumber(id: number): string {
  return `SDS-IC-${String(id).padStart(4, '0')}`;
}

function formatDateToYYYYMMDD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function createReport() {
  if (!fromDate.value || !toDate.value || !isComplete.value) return;

  isCreating.value = true;
  try {
    const { data: report } = await apiService.inactiveAdministrativeCosts.createInactiveAdministrativeCostReport({
      createInactiveAdministrativeCostReportRequest: {
        fromDate: formatDateToYYYYMMDD(fromDate.value),
        toDate: formatDateToYYYYMMDD(toDate.value),
        reference: reference.value.trim(),
      },
    });
    fromDate.value = null;
    toDate.value = null;
    reference.value = '';
    showSuccess(t('modules.financial.administrative.report.createSuccess'));
    skip.value = 0;
    // The report exists now, so a failed download is retried from the list.
    await Promise.all([fetchReports(), downloadReport(report.id)]);
  } catch (err) {
    handleError(err as AxiosError, toast);
  } finally {
    isCreating.value = false;
  }
}

async function downloadReport(id: number) {
  try {
    const { data } = await apiService.inactiveAdministrativeCosts.getStoredInactiveAdministrativeCostReportPdf(
      { id },
      { responseType: 'arraybuffer' },
    );
    const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${reportNumber(id)}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    handleError(err as AxiosError, toast);
  }
}

function confirmDelete(id: number) {
  confirm.require({
    header: t('common.areYouSure'),
    message: t('modules.financial.administrative.report.confirmDelete', { number: reportNumber(id) }),
    acceptLabel: t('common.delete'),
    rejectLabel: t('common.cancel'),
    accept: () => void deleteReport(id),
  });
}

async function deleteReport(id: number) {
  try {
    await apiService.inactiveAdministrativeCosts.deleteInactiveAdministrativeCostReport({ id });
    showSuccess(t('modules.financial.administrative.report.deleteSuccess'));
    await fetchReports();
  } catch (err) {
    handleError(err as AxiosError, toast);
  }
}

function showSuccess(detail: string) {
  toast.add({ summary: t('common.toast.success.success'), detail, severity: 'success', life: 3000 });
}
</script>
