<template>
  <div class="flex flex-col gap-3">
    <DatePicker
      v-model="dates"
      :disabled="disabled"
      inline
      :manual-input="true"
      :pt="{
        day: (options) => {
          const dateString = `${options.context.date.year}-${options.context.date.month}-${options.context.date.day}`;
          if (transactionsPerDay[dateString]) {
            return {
              class: 'transaction-day-selected',
            };
          }
        },
      }"
      selection-mode="range"
      show-button-bar
      @clear-click="handleClear"
      @month-change="handleMonthChange"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * Component which displays a calendar that can be used to select transactions.
 * Days with transactions are highlighted, based on the forId in the form context.
 */

import { computed, type ComputedRef, type PropType, ref, watch } from 'vue';
import * as yup from 'yup';
import { type AxiosError } from 'axios';
import { useToast } from 'openvue/usetoast';
import { type Form, getProperty } from '@/utils/formUtils';
import type { createInvoiceObject } from '@/utils/validation-schema';
import apiService from '@/services/ApiService';
import { handleError } from '@/utils/errorUtils';

const props = defineProps({
  form: {
    type: Object as PropType<Form<yup.InferType<typeof createInvoiceObject>>>,
    required: true,
  },
});

const toast = useToast();

const dates = ref<(Date | null)[]>([]);
const selectedUser: ComputedRef<number | undefined> = computed(() => getProperty(props.form, 'forId'));
const isLoading = defineModel<boolean>('loading', { default: false });
// Only the latest transactions request may fill the form, so an older response (another user or range) is ignored.
let latestRequest = 0;

const disabled = computed(() => {
  return isLoading.value || loadingHeatmap.value || !getProperty(props.form, 'forId');
});

/**
 * Empty the transaction fields of the form.
 */
const resetTransactions = () => {
  props.form.context.resetField('transactionIDs');
  props.form.context.resetField('transactions');
  props.form.context.resetField('transactionTotal');
};

/**
 * Fetch transactions from the API.
 * The fields are emptied first, so while loading or after an error the form holds no transactions of an old range.
 */
const getTransactions = () => {
  if (!selectedUser.value) return;
  if (!dates.value || dates.value.length !== 2 || !dates.value[0] || !dates.value[1]) return;

  isLoading.value = true;
  const request = ++latestRequest;
  resetTransactions();

  // We set the form to 0 and the end to  23:59:59 to get all transactions in the selected date range.
  const fromDate = new Date(dates.value[0]);
  const toDate = new Date(dates.value[1]);
  fromDate.setHours(0, 0, 0, 0);
  toDate.setHours(23, 59, 59, 999);

  apiService.invoices
    .getEligibleTransactions({
      forId: selectedUser.value,
      fromDate: fromDate.toISOString(),
      tillDate: toDate.toISOString(),
    })
    .then((res) => {
      if (request !== latestRequest) return;
      const t = res.data;
      const amount = t.reduce((sum, transaction) => sum + transaction.totalPriceInclVat.amount, 0);

      props.form.context.setFieldValue(
        'transactionIDs',
        t.map((transaction) => transaction.id),
      );
      props.form.context.setFieldValue('transactions', t);
      props.form.context.setFieldValue('transactionTotal', { precision: 2, currency: 'EUR', amount });
    })
    .catch((err) => {
      if (request === latestRequest) handleError(err, toast);
    })
    .finally(() => {
      if (request === latestRequest) isLoading.value = false;
    });
};

function handleClear() {
  latestRequest++;
  isLoading.value = false;
  dates.value = [];
  resetTransactions();
}

/**
 * Show transactions if the form context has a forId and the dates are set.
 */
const showTransactions = () => {
  if (!dates.value || dates.value.length !== 2) return false;
  return selectedUser.value !== undefined && dates.value[0] !== null && dates.value[1] !== null;
};

/**
 * Fetch transactions when the dates change.
 */
watch(dates, () => {
  if (showTransactions()) getTransactions();
});

// Mapping between the date and the transactions
const transactionsPerDay = ref<{ [key: string]: boolean }>({});
const loadingHeatmap = ref(false);

const INITIAL_HEATMAP_MONTHS = 3;

// Months (`year-month`, 0-based month) that are loaded or loading.
const loadedMonths = new Set<string>();
// Bumped on clear, so responses for a previous user are ignored.
let heatmapGeneration = 0;

const monthKey = (year: number, month: number) => `${year}-${month}`;

/**
 * Highlight the days with eligible transactions in the given months.
 */
const loadHeatmapMonths = async (firstMonth: Date, monthCount: number) => {
  const userId = selectedUser.value;
  if (!userId) return;

  const keys = Array.from({ length: monthCount }, (_, i) => {
    const month = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + i, 1);
    return monthKey(month.getFullYear(), month.getMonth());
  });
  // Mark before the request, so quick navigation does not request a month twice.
  keys.forEach((key) => loadedMonths.add(key));

  // Day 0 of the next month is the last day of this one.
  const fromDate = new Date(firstMonth.getFullYear(), firstMonth.getMonth(), 1);
  const tillDate = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + monthCount, 0, 23, 59, 59, 999);
  const generation = heatmapGeneration;

  try {
    const res = await apiService.invoices.getEligibleTransactions({
      forId: userId,
      fromDate: fromDate.toISOString(),
      tillDate: tillDate.toISOString(),
    });
    if (generation !== heatmapGeneration) return;

    res.data.forEach((transaction) => {
      if (!transaction.createdAt) return;
      // Local time throughout, with a 0-based month, to match the DatePicker's day context.
      const date = new Date(transaction.createdAt);
      const dateKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      transactionsPerDay.value[dateKey] = true;
    });
  } catch (err) {
    if (generation !== heatmapGeneration) return;
    keys.forEach((key) => loadedMonths.delete(key));
    handleError(err as AxiosError, toast);
  }
};

/**
 * Load the last few months, which is the period that is usually invoiced. The calendar opens on today.
 */
const loadInitialHeatmap = async () => {
  const now = new Date();
  const firstMonth = new Date(now.getFullYear(), now.getMonth() - (INITIAL_HEATMAP_MONTHS - 1), 1);
  const generation = heatmapGeneration;

  loadingHeatmap.value = true;
  await loadHeatmapMonths(firstMonth, INITIAL_HEATMAP_MONTHS);
  if (generation !== heatmapGeneration) return;
  loadingHeatmap.value = false;
};

/**
 * Load the month the calendar navigated to. `event.month` is 1-based.
 */
const handleMonthChange = (event: { month: number; year: number }) => {
  if (!selectedUser.value) return;
  if (loadedMonths.has(monthKey(event.year, event.month - 1))) return;
  void loadHeatmapMonths(new Date(event.year, event.month - 1, 1), 1);
};

/**
 * Reset the heatmap.
 */
const clearHeatmap = () => {
  heatmapGeneration++;
  loadedMonths.clear();
  loadingHeatmap.value = false;
  transactionsPerDay.value = {};
};

/**
 * Clear the date range, the transactions and the heatmap when the selected user changes,
 * so the form never holds transactions of another user.
 * Immediate, because the user can already be set before mount (e.g. via the `userId` query).
 */
watch(
  selectedUser,
  () => {
    handleClear();
    clearHeatmap();

    if (selectedUser.value) void loadInitialHeatmap();
  },
  { immediate: true },
);
</script>

<style lang="scss">
// The badge tokens only exist once a Badge has rendered on the page, so fall back to the same palette colours.
.p-datepicker-day.transaction-day-selected {
  background-color: var(--p-badge-info-background, var(--p-sky-500)) !important;
  color: var(--p-badge-info-color, var(--p-surface-0)) !important;
}

.p-datepicker-day.transaction-day-selected.p-datepicker-day-selected-range,
.p-datepicker-day.p-datepicker-day-selected.transaction-day-selected {
  background-color: var(--p-badge-success-background, var(--p-green-500)) !important;
  color: var(--p-badge-success-color, var(--p-surface-0)) !important;
}
</style>
