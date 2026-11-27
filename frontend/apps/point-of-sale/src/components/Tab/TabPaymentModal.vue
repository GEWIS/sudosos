<template>
  <Dialog
    v-model:visible="visible"
    class="w-120"
    :closable="false"
    :close-on-escape="false"
    :dismissable-mask="false"
    :draggable="false"
    :header="header"
    modal
  >
    <div class="flex flex-col items-center gap-6 py-4">
      <!-- `idle` is covered too: the dialog is visible for a frame before startPayment flips the phase. -->
      <template v-if="phase === 'idle' || phase === 'preparing'">
        <ProgressSpinner />
        <p class="text-xl text-center">Sending to the terminal...</p>
      </template>

      <template v-else-if="phase === 'waiting'">
        <ProgressSpinner />
        <p class="text-2xl font-semibold text-center">{{ formattedAmount }}</p>
        <p class="text-xl text-center">Let the group tap or insert a card on the terminal.</p>
        <p class="text-center opacity-70">Press Cancel to give up on this payment. The tab stays open.</p>
      </template>

      <template v-else-if="phase === 'stuck'">
        <p class="text-2xl font-semibold text-center">{{ formattedAmount }}</p>
        <Message :icon="undefined" severity="warn">{{ errorMessage }}</Message>
      </template>

      <template v-else-if="phase === 'cancelled'">
        <Message :icon="undefined" severity="warn">
          The payment was cancelled. Nothing has been charged and the tab is still open.
        </Message>
      </template>

      <template v-else-if="phase === 'error'">
        <Message :icon="undefined" severity="error">{{ errorMessage }}</Message>
      </template>
    </div>

    <template #footer>
      <div class="flex justify-center gap-4 w-full">
        <Button
          v-if="phase === 'waiting' || phase === 'stuck'"
          class="terminal-cancel text-xl px-6 py-3"
          :disabled="cancelling"
          @click="onCancel"
        >
          <ProgressSpinner v-if="cancelling" class="button-spinner" stroke-width="4" />
          <span v-else>Cancel</span>
        </Button>
        <Button
          v-if="phase === 'stuck' || phase === 'cancelled' || phase === 'error'"
          class="terminal-close text-xl px-6 py-3"
          @click="close"
        >
          Close
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { useToast } from 'openvue/usetoast';
import { useCartStore } from '@/stores/cart.store';
import { useTabStore } from '@/stores/tab.store';
import { playAudio, Sound } from '@/utils/audioUtil';
import { formatDineroObjectToString } from '@/utils/FormatUtils';

const props = defineProps<{
  show: boolean;
  /** ID of the tab to pay. */
  tabId: number | null;
}>();

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void;
  (e: 'paid'): void;
}>();

const toast = useToast();
const cartStore = useCartStore();
const tabStore = useTabStore();

const visible = computed({
  get: () => props.show,
  set: (value) => emit('update:show', value),
});

const phase = computed(() => tabStore.phase);
const errorMessage = computed(() => tabStore.errorMessage);
const header = computed(() => (tabStore.payingTab ? `Pay tab: ${tabStore.payingTab.name}` : 'Pay tab'));

/** The amount the backend charges, frozen when the payment started. */
const formattedAmount = computed(() => formatDineroObjectToString(tabStore.payingTab?.outstanding));

const starting = ref(false);
const cancelling = ref(false);

const close = () => {
  tabStore.reset();
  visible.value = false;
};

watch(
  visible,
  async (isVisible) => {
    if (!isVisible || starting.value || props.tabId === null) return;

    cancelling.value = false;
    starting.value = true;
    try {
      await tabStore.startPayment(props.tabId);
    } catch {
      // startPayment has already put the reason on the store for display.
    } finally {
      starting.value = false;
    }
  },
  { immediate: true },
);

watch(
  () => tabStore.phase,
  async (newPhase) => {
    if (newPhase === 'error') {
      toast.add({ severity: 'error', summary: errorMessage.value ?? 'The tab payment failed.', life: 5000 });
      return;
    }

    if (newPhase !== 'paid') return;

    const email = tabStore.payingTab?.contactEmail;
    toast.add({
      severity: 'success',
      summary: email ? `Tab paid. A receipt will be sent to ${email}.` : 'Tab paid.',
      life: 5000,
    });
    playAudio(Sound.CASHOUT);
    // A paid tab is closed, so it must not come back as the locked-in buyer.
    if (cartStore.lockedIn?.id === tabStore.payingTab?.user.id) cartStore.setLockedIn(null);
    await cartStore.clearAfterCheckout();
    tabStore.reset();
    void tabStore.fetchOpenTabs().catch(() => undefined);
    visible.value = false;
    emit('paid');
  },
);

const onCancel = async () => {
  if (cancelling.value) return;

  cancelling.value = true;
  try {
    await tabStore.cancelPayment();
  } catch {
    // The store re-reads the tab on failure: when it turns out paid or
    // reopened, the modal has already moved on and this is no error.
    if (tabStore.phase === 'waiting' || tabStore.phase === 'stuck') {
      toast.add({
        severity: 'error',
        summary: 'Could not cancel the payment. Check the terminal before trying again.',
        life: 5000,
      });
    }
  } finally {
    cancelling.value = false;
  }
};

onUnmounted(() => {
  tabStore.stopListening();
});
</script>

<style scoped lang="scss">
.terminal-cancel {
  background-color: red;
  color: white;
  border: none;
}

.terminal-close {
  border: none;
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
