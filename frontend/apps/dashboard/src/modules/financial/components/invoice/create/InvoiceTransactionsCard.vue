<template>
  <FormCard :create="true" :header="t('modules.financial.invoice.create.period')" @cancel="form.context.resetForm">
    <div class="flex flex-col gap-2 justify-between">
      <InvoiceTransactionsForm v-model:loading="loading" :form="form" />
    </div>
  </FormCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { PropType } from 'vue';
import * as yup from 'yup';
import FormCard from '@/components/FormCard.vue';
import InvoiceTransactionsForm from '@/modules/financial/components/invoice/forms/InvoiceTransactionsForm.vue';
import { createInvoiceObject } from '@/utils/validation-schema';
import { type Form } from '@/utils/formUtils';

const { t } = useI18n();

defineProps({
  form: {
    type: Object as PropType<Form<yup.InferType<typeof createInvoiceObject>>>,
    required: true,
  },
});

const loading = defineModel<boolean>('loading', { default: false });
</script>

<style scoped lang="scss"></style>
