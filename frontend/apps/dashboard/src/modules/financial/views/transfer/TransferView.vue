<template>
  <PageContainer class="max-w-[100rem]">
    <div class="flex flex-col gap-5 lg:flex-row">
      <EntityTable
        v-model:search="search"
        v-model:selection="selectedRows"
        v-model:year="year"
        :data-table-props="{ selectionMode: 'multiple' }"
        :is-loading="isLoading"
        :records="records"
        :rows="rows"
        :title="title"
        :total-records="totalRecords"
        :years="years"
        @page="onPage"
      >
        <template #columns="{ isLoading: loading }">
          <Column selection-mode="multiple" style="width: 3rem" />

          <Column field="id" :header="t('common.id')">
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{ (data as TransferResponse).id }}</span>
            </template>
          </Column>

          <Column :header="t('common.date')">
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{ formatDateFromString((data as TransferResponse).createdAt) }}</span>
            </template>
          </Column>

          <Column :header="t('common.from')">
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{
                (data as TransferResponse).from
                  ? `${(data as TransferResponse).from!.firstName} ${(data as TransferResponse).from!.lastName}`
                  : t('common.na')
              }}</span>
            </template>
          </Column>

          <Column :header="t('common.to')">
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{
                (data as TransferResponse).to
                  ? `${(data as TransferResponse).to!.firstName} ${(data as TransferResponse).to!.lastName}`
                  : t('common.na')
              }}</span>
            </template>
          </Column>

          <Column field="description" :header="t('common.description')" style="max-width: 16rem">
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else class="description-cell" :title="(data as TransferResponse).description">{{
                (data as TransferResponse).description
              }}</span>
            </template>
          </Column>
          <Column
            class="font-mono text-right"
            :header="t('modules.financial.financialOverview.table.credit')"
            header-class="text-right"
          >
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{
                (data as TransferResponse).from == null
                  ? formatDineroObject((data as TransferResponse).amountInclVat)
                  : '—'
              }}</span>
            </template>
          </Column>

          <Column
            class="font-mono text-right"
            :header="t('modules.financial.financialOverview.table.debit')"
            header-class="text-right"
          >
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else>{{
                (data as TransferResponse).to == null
                  ? formatDineroObject((data as TransferResponse).amountInclVat)
                  : '—'
              }}</span>
            </template>
          </Column>

          <Column
            class="font-mono text-right"
            :header="t('modules.financial.transfer.saldo')"
            header-class="text-right"
          >
            <template #body="{ data }">
              <Skeleton v-if="loading" height="1rem" />
              <span v-else :class="saldoClass(data as TransferResponse)">{{
                formatSaldo(data as TransferResponse)
              }}</span>
            </template>
          </Column>
        </template>
      </EntityTable>

      <TransferAggregateWidget
        :category="category"
        class="shrink-0 self-start lg:w-72"
        :from-date="fromDate"
        :selected-rows="selectedRows"
        :till-date="tillDate"
      />
    </div>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AxiosResponse } from 'axios';
import type { TransferResponse } from '@gewis/sudosos-client';
import ApiService from '@/services/ApiService';
import { useEntityTable } from '@/composables/useEntityTable';
import { useFiscalYear } from '@/composables/fiscalYear';
import { formatDateFromString, formatDineroObject } from '@/utils/formatterUtils';
import EntityTable from '@/components/EntityTable.vue';
import PageContainer from '@/layout/PageContainer.vue';
import TransferAggregateWidget from '@/modules/financial/components/transfer/TransferAggregateWidget.vue';
import { transferCategoryLabelKey } from '@/modules/financial/utils/transferCategories';

const props = defineProps<{ category: string }>();

const { t } = useI18n();
const { getFiscalYearRange } = useFiscalYear();

const selectedRows = ref<TransferResponse[]>([]);

async function fetchRecords({
  page,
  rows,
  fiscalStart,
  fiscalEnd,
}: {
  year: number;
  page: number;
  rows: number;
  filters: Record<string, unknown>;
  fiscalStart: string;
  fiscalEnd: string;
}) {
  const res = (await ApiService.transfers.getAllTransfers({
    fromDate: fiscalStart,
    tillDate: fiscalEnd,
    category: props.category,
    take: rows,
    skip: page,
  })) as unknown as AxiosResponse<{ _pagination: { count: number }; records: TransferResponse[] }>;
  return { records: res.data.records, _pagination: res.data._pagination };
}

const { year, years, search, rows, isLoading, records, totalRecords, onPage, reload } = useEntityTable(
  fetchRecords,
  undefined,
  { defaultRows: 25, syncQueryParams: true },
);

const fromDate = computed(() => getFiscalYearRange(Number(year.value)).start);
const tillDate = computed(() => getFiscalYearRange(Number(year.value)).end);

// A category or year switch leaves stale rows selected against a range or category that no
// longer matches what the table (and the aggregate widget it feeds) shows.
watch([() => props.category, year], () => {
  selectedRows.value = [];
  void reload();
});

const title = computed(() => {
  // The route guard in routes.ts only ever lets a valid category through, so labelKey is
  // always defined here.
  const labelKey = transferCategoryLabelKey(props.category)!;
  return t('modules.financial.transfer.titleForType', { transferType: t(labelKey) });
});

function credit(data: TransferResponse): number {
  return data.from == null ? data.amountInclVat.amount : 0;
}

function debit(data: TransferResponse): number {
  return data.to == null ? data.amountInclVat.amount : 0;
}

function formatSaldo(data: TransferResponse): string {
  return formatDineroObject({ ...data.amountInclVat, amount: credit(data) - debit(data) });
}

function saldoClass(data: TransferResponse): string {
  const saldo = credit(data) - debit(data);
  if (saldo > 0) return 'text-green-600';
  if (saldo < 0) return 'text-red-600';
  return '';
}
</script>

<style scoped>
.description-cell {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 16rem;
}
</style>
