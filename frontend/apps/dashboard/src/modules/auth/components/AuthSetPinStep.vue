<template>
  <form autocomplete="off" @submit.prevent="submit">
    <div class="card-body">
      <h1 class="text-3xl font-bold mb-2">{{ t('modules.auth.pin.title') }}</h1>
      <p class="lead">{{ t('modules.auth.pin.description') }}</p>

      <div class="pin-layout">
        <div class="flex flex-col gap-5">
          <div class="flex flex-col gap-2">
            <label class="font-bold text-sm" for="onboarding-pin">{{ t('modules.user.profile.pinNew') }}</label>
            <InputOtp id="onboarding-pin" v-model="pin" integer-only :invalid="!!errors.pin" :length="4" mask />
            <small v-if="errors.pin" class="text-red-500">{{ errors.pin }}</small>
          </div>
          <div class="flex flex-col gap-2">
            <label class="font-bold text-sm" for="onboarding-pin-confirm">
              {{ t('modules.user.profile.pinConfirm') }}
            </label>
            <InputOtp
              id="onboarding-pin-confirm"
              v-model="pinConfirm"
              integer-only
              :invalid="!!errors.pinConfirm"
              :length="4"
              mask
            />
            <small v-if="errors.pinConfirm" class="text-red-500">{{ errors.pinConfirm }}</small>
          </div>
        </div>

        <div class="why">
          <h2 class="text-base font-bold mb-2">{{ t('modules.auth.pin.whyTitle') }}</h2>
          <ul>
            <li>{{ t('modules.auth.pin.whyPos') }}</li>
            <li>{{ t('modules.auth.pin.whySecret') }}</li>
            <li>{{ t('modules.auth.pin.whyChange') }}</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="card-actions">
      <div class="buttons">
        <Button severity="secondary" text type="button" @click="emit('done')">
          {{ t('modules.auth.pin.skip') }}
        </Button>
        <Button :loading="saving" type="submit">
          {{ t('modules.auth.pin.submit') }}
        </Button>
      </div>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { AxiosError } from 'axios';
import { ref } from 'vue';
import { useForm } from 'vee-validate';
import { toTypedSchema } from '@vee-validate/yup';
import { useI18n } from 'vue-i18n';
import { useToast } from 'openvue/usetoast';
import { useAuthStore } from '@sudosos/sudosos-frontend-common';
import { editPinSchema } from '@/utils/validation-schema';
import apiService from '@/services/ApiService';
import { handleError } from '@/utils/errorUtils';

const emit = defineEmits<{ done: [] }>();

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();

const { errors, defineField, handleSubmit } = useForm({
  validationSchema: toTypedSchema(editPinSchema),
  initialValues: { pin: '', pinConfirm: '' },
});

const [pin] = defineField('pin', (state) => ({ validateOnModelUpdate: state.errors.length > 0 }));
const [pinConfirm] = defineField('pinConfirm', (state) => ({ validateOnModelUpdate: state.errors.length > 0 }));

const saving = ref(false);

const submit = handleSubmit(async (formValues) => {
  if (!authStore.getUser) return;
  saving.value = true;
  try {
    await apiService.user.updateUserPin({
      id: authStore.getUser.id,
      updatePinRequest: { pin: formValues.pin },
    });
    toast.add({
      severity: 'success',
      summary: t('common.toast.success.success'),
      detail: t('common.toast.success.pinUpdated'),
      life: 3000,
    });
    emit('done');
  } catch (err) {
    handleError(err as AxiosError, toast);
  } finally {
    saving.value = false;
  }
});
</script>

<style scoped lang="scss">
.pin-layout {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2rem;
  align-items: start;
  margin-top: 0.5rem;
}

.why {
  padding: 1.25rem;
  border: 1px solid var(--p-content-border-color);
  border-radius: 0.75rem;

  ul {
    margin: 0;
    padding-left: 1.1rem;
    list-style: disc;
    line-height: 1.6;
    font-size: 0.95rem;
    color: var(--p-text-muted-color);
  }
}

/* bigger PIN boxes: easier to hit on a phone */
:deep(.p-inputotp-input) {
  width: 3.5rem;
  height: 4rem;
  font-size: 1.5rem;
  font-weight: 700;
}

@media (max-width: 640px) {
  .pin-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
  }
}
</style>
