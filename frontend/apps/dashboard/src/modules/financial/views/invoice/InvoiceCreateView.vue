<template>
  <PageContainer class="flex-1 flex flex-col">
    <Stepper v-model:value="step" class="flex flex-col flex-1" linear>
      <CardComponent :header="t('modules.financial.invoice.create.create')">
        <StepList>
          <Step :value="STEP.ACCOUNT">{{ t('modules.financial.invoice.create.steps.account') }}</Step>
          <Step :value="STEP.DETAILS">{{ t('modules.financial.invoice.create.steps.details') }}</Step>
          <Step :value="STEP.SUMMARY">{{ t('modules.financial.invoice.create.steps.summary') }}</Step>
        </StepList>
      </CardComponent>
      <!-- Inactive panels are hidden with v-show, so the calendar selection survives going back. -->
      <!-- Takes the free space on the page, so the buttons sit at the bottom; a taller step makes the page grow. -->
      <StepPanels class="invoice-create-panels flex-1">
        <StepPanel :value="STEP.ACCOUNT">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div class="flex flex-col gap-5">
              <InvoiceCreateUserCard :form="form" />
              <InvoiceTransactionsCard v-model:loading="transactionsLoading" :form="form" />
            </div>
            <!-- On wide screens the lines card takes the left column's height and scrolls inside,
               so a long invoice does not make the page longer. -->
            <div class="relative">
              <InvoiceCreateEntriesCard class="md:absolute md:inset-0" :form="form" />
            </div>
          </div>
        </StepPanel>
        <StepPanel :value="STEP.DETAILS">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <InvoiceCreateSettingsCard :form="form" />
            <InvoiceCreateAddressingCard :form="form" />
          </div>
        </StepPanel>
        <StepPanel :value="STEP.SUMMARY">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div class="flex flex-col gap-5">
              <InvoiceCreateSettingsCard disabled :form="form" />
              <InvoiceCreateAddressingCard disabled :form="form" />
            </div>
            <div class="relative">
              <InvoiceCreateEntriesCard class="md:absolute md:inset-0" :form="form" />
            </div>
          </div>
        </StepPanel>
      </StepPanels>
      <div class="flex justify-between mt-5">
        <Button
          :icon="step === STEP.ACCOUNT ? 'pi pi-times' : 'pi pi-arrow-left'"
          :label="step === STEP.ACCOUNT ? t('common.cancel') : t('common.back')"
          outlined
          @click="back"
        />
        <InvoiceCreate v-if="step === STEP.SUMMARY" :form="form" />
        <Button
          v-else
          :disabled="!canContinue"
          icon="pi pi-arrow-right"
          icon-pos="right"
          :label="t('modules.financial.invoice.create.next')"
          :loading="step === STEP.ACCOUNT && transactionsLoading"
          @click="next"
        />
      </div>
    </Stepper>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import CardComponent from '@/components/CardComponent.vue';
import InvoiceTransactionsCard from '@/modules/financial/components/invoice/create/InvoiceTransactionsCard.vue';
import { getProperty, schemaToForm } from '@/utils/formUtils';
import { createInvoiceObject } from '@/utils/validation-schema';
import InvoiceCreateUserCard from '@/modules/financial/components/invoice/create/InvoiceCreateUserCard.vue';
import InvoiceCreateSettingsCard from '@/modules/financial/components/invoice/create/InvoiceCreateSettingsCard.vue';
import InvoiceCreateAddressingCard from '@/modules/financial/components/invoice/create/InvoiceCreateAddressingCard.vue';
import InvoiceCreateEntriesCard from '@/modules/financial/components/invoice/create/InvoiceCreateEntriesCard.vue';
import InvoiceCreate from '@/modules/financial/components/invoice/create/InvoiceCreate.vue';
import PageContainer from '@/layout/PageContainer.vue';

const { t } = useI18n();
const router = useRouter();

const STEP = { ACCOUNT: 1, DETAILS: 2, SUMMARY: 3 } as const;
const step = ref<number>(STEP.ACCOUNT);

const form = schemaToForm(createInvoiceObject);

const transactionsLoading = ref(false);

const canContinue = computed(() => {
  if (step.value !== STEP.ACCOUNT) return true;
  if (transactionsLoading.value) return false;
  return getProperty(form, 'forId') !== undefined && (getProperty(form, 'transactionIDs')?.length ?? 0) > 0;
});

function back() {
  if (step.value === STEP.ACCOUNT) void router.push({ name: 'invoices' });
  else step.value -= 1;
}

async function next() {
  if (step.value === STEP.DETAILS) {
    const { valid } = await form.context.validate();
    if (!valid) return;
  }
  step.value += 1;
}
</script>

<style scoped lang="scss">
// The steps hold their own cards, so the panels themselves draw no background or padding.
.invoice-create-panels,
.invoice-create-panels :deep(.p-steppanel) {
  background: transparent;
  padding: 0;
}

.invoice-create-panels {
  margin-top: 1.25rem;
}
</style>
