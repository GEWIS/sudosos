<template>
  <Dialog v-model:visible="visible" class="w-120" :draggable="false" header="Open a tab" modal>
    <form id="open-tab-form" class="flex flex-col gap-4" @submit.prevent="submit">
      <label class="flex flex-col gap-1">
        <span class="font-semibold">Tab name</span>
        <input v-model="name" class="tab-input" maxlength="64" placeholder="e.g. Committee X borrel" type="text" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="font-semibold">Contact person</span>
        <input v-model="contactName" class="tab-input" maxlength="64" type="text" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="font-semibold">Contact email</span>
        <input v-model="contactEmail" class="tab-input" maxlength="64" type="email" />
        <span class="text-sm opacity-70">The receipt is sent here once the tab is paid.</span>
      </label>
      <label class="flex items-center gap-2">
        <input v-model="ofAge" class="w-5 h-5" type="checkbox" />
        <span>Everyone in this group may buy alcohol</span>
      </label>
      <Message v-if="error" :icon="undefined" severity="error">{{ error }}</Message>
    </form>

    <template #footer>
      <div class="flex justify-end gap-3 w-full">
        <Button class="text-xl px-6 py-3" outlined @click="visible = false">Cancel</Button>
        <!-- Linked to the form, so pressing Enter in a field opens the tab too. -->
        <Button class="text-xl px-6 py-3" :disabled="!valid || saving" form="open-tab-form" type="submit">
          <ProgressSpinner v-if="saving" class="button-spinner" stroke-width="4" />
          <span v-else>Open tab</span>
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TabResponse } from '@gewis/sudosos-client';
import { useTabStore } from '@/stores/tab.store';

const props = defineProps<{
  show: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void;
  (e: 'opened', tab: TabResponse): void;
}>();

const tabStore = useTabStore();

const visible = computed({
  get: () => props.show,
  set: (value) => emit('update:show', value),
});

const name = ref('');
const contactName = ref('');
const contactEmail = ref('');
const ofAge = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const valid = computed(
  () => name.value.trim() !== '' && contactName.value.trim() !== '' && EMAIL.test(contactEmail.value.trim()),
);

watch(visible, (isVisible) => {
  if (!isVisible) return;
  name.value = '';
  contactName.value = '';
  contactEmail.value = '';
  ofAge.value = false;
  error.value = null;
  saving.value = false;
});

const submit = async () => {
  if (!valid.value || saving.value) return;

  saving.value = true;
  error.value = null;
  try {
    const tab = await tabStore.createTab({
      name: name.value.trim(),
      contactName: contactName.value.trim(),
      contactEmail: contactEmail.value.trim(),
      ofAge: ofAge.value,
    });
    emit('opened', tab);
    visible.value = false;
  } catch {
    error.value = 'Could not open the tab. Please try again.';
  } finally {
    saving.value = false;
  }
};
</script>

<style scoped lang="scss">
.tab-input {
  padding: 0.5rem;
  border-radius: 0.25rem;
  border: 2px solid #ddd;

  &:focus {
    outline: none;
    border-color: var(--p-primary-color);
  }
}

.button-spinner {
  width: 30px;
  height: 30px;
  --p-progressspinner-color-one: white;
  --p-progressspinner-color-two: white;
  --p-progressspinner-color-three: white;
  --p-progressspinner-color-four: white;
}
</style>
