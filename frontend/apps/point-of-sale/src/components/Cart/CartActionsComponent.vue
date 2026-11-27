<template>
  <Dialog
    v-model:visible="showDebtWarningDialog"
    :content-style="{ width: '35rem' }"
    :draggable="false"
    header="Warning!"
    modal
    :pt="{
      header: () => ({ class: ['dialog-header'] }),
      closeButton: () => ({ class: ['dialog-close'] }),
    }"
    @click="resetDialog"
  >
    <Message :icon="undefined" severity="warn">
      You cannot checkout as you are a user that cannot go into debt! <br />
      Please remove items or top up before you can continue.
    </Message>
  </Dialog>
  <AprilFoolsComponent
    :show="showAprilFools"
    @closed="onAprilFoolsClosed"
    @logout="logout"
    @update:show="showAprilFools = $event"
  />
  <AgeVerificationComponent
    :show="showAgeVerification"
    @confirmed="onAgeVerificationConfirmed"
    @denied="onAgeVerificationDenied"
    @update:show="showAgeVerification = $event"
  />
  <TerminalPaymentModal :show="showTerminalPayment" @update:show="showTerminalPayment = $event" />
  <TabPaymentModal :show="showTabPayment" :tab-id="buyerTabId" @update:show="showTabPayment = $event" />
  <!-- gap-6 matches the spacing justify-between happens to leave between the
       fixed-width Checkout button and the logout icon on an authenticated POS,
       so borrel mode (where Checkout is full width) looks identical. -->
  <div class="flex justify-between gap-6 w-full">
    <Button
      class="border-0 checkout font-medium rounder text-3xl"
      :class="{ countdown: checkingOut, disabled: !enabled, borrelMode }"
      @click="checkout"
    >
      {{ checkoutText }}
    </Button>
    <div class="flex justify-center items-center">
      <!-- A tab is paid as a whole with the button below, never per round. -->
      <Button
        v-if="borrelMode && !buyerIsTab"
        aria-label="Pay with card terminal"
        class="terminal p-3 text-2xl text-white flex items-center justify-center w-16 h-16"
        :disabled="!terminalEnabled || showTerminalPayment"
        @click="payWithTerminal"
      >
        <ProgressSpinner v-if="showTerminalPayment" class="button-spinner" stroke-width="4" />
        <i v-else class="pi pi-credit-card" style="font-size: 2rem" />
      </Button>
      <Button
        v-if="borrelMode && buyerIsTab"
        aria-label="Pay tab with card terminal"
        class="terminal p-3 text-2xl text-white flex items-center justify-center w-16 h-16"
        :disabled="!tabPayEnabled || showTabPayment"
        @click="payTab"
      >
        <ProgressSpinner v-if="showTabPayment" class="button-spinner" stroke-width="4" />
        <i v-else class="pi pi-receipt" style="font-size: 2rem" />
      </Button>
      <Button
        v-if="!borrelMode"
        class="p-3 text-2xl text-white flex items-center justify-center w-16 h-16"
        @click="logout"
      >
        <i class="pi pi-sign-out" style="font-size: 2rem" />
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { logoutService } from '@/services/logoutService';
import { useCartStore } from '@/stores/cart.store';
import { useSettingStore } from '@/stores/settings.store';
import { useCheckoutTimer } from '@/composables/useCheckoutTimer';
import { playAudio, Sound } from '@/utils/audioUtil';
import AprilFoolsComponent from '@/components/AprilFoolsComponent.vue';
import AgeVerificationComponent from '@/components/AgeVerificationComponent.vue';
import TerminalPaymentModal from '@/components/Cart/TerminalPaymentModal.vue';
import TabPaymentModal from '@/components/Tab/TabPaymentModal.vue';
import { useTabStore } from '@/stores/tab.store';

const emit = defineEmits(['selectCreator']);

const settings = useSettingStore();
const cartStore = useCartStore();
const cartItems = cartStore.getProducts;
const borrelMode = computed(() => settings.isBorrelmode);
const buyer = computed(() => cartStore.getBuyer);
const tabStore = useTabStore();

/** Whether the buyer is the internal user of a tab. */
const buyerIsTab = computed(() => buyer.value?.type === 'TAB');
/** The live tab of the buyer, kept current over the websocket (unlike the buyer's balance). */
const buyerTab = computed(() => (buyer.value ? tabStore.tabForUser(buyer.value.id) : undefined));
const buyerTabId = computed(() => buyerTab.value?.id ?? null);
/** Whether the buyer's tab is being paid on a reader: its ledger is frozen until that ends. */
const buyerTabLocked = computed(() => buyerTab.value?.status === 'LOCKED');
/** Whether the buyer's tab was closed elsewhere (paid, invoiced, or cancelled). */
const buyerTabClosed = computed(() => buyerIsTab.value && tabStore.openTabsLoaded && !buyerTab.value);

const {
  duration,
  checkingOut,
  checkout: checkoutWithTimer,
  stopCheckout,
  showDebtWarningDialog,
  resetDialog,
} = useCheckoutTimer(() => playAudio(Sound.CASHOUT));

const checkoutText = computed(() => {
  if (checkingOut.value) return duration.value;

  if (!buyer.value) return 'Charge someone';
  if (buyerTabLocked.value) return 'Tab is being paid';
  if (buyerTabClosed.value) return 'Tab is closed';
  return 'Checkout';
});

const enabled = computed(() => {
  return cartItems.length > 0 && buyer.value && !buyerTabLocked.value && !buyerTabClosed.value;
});

const showTerminalPayment = ref(false);

// Terminal payments are anonymous for now: the sale is booked in the name of
// the POS itself. That only makes sense in borrel mode, where "select no one"
// exists -- an authenticated POS always has someone to charge, so the button
// is not rendered there at all (see the v-if in the template).
const terminalEnabled = computed(() => cartItems.length > 0 && !buyer.value);

const payWithTerminal = () => {
  if (!terminalEnabled.value || showTerminalPayment.value) return;

  stopCheckout();
  showTerminalPayment.value = true;
};

const showTabPayment = ref(false);

// A tab is paid on its own, with an empty cart: anything still in the cart
// must be put on the tab (checked out) first, so the reader charges exactly
// what is on the ledger. A locked tab can be opened too, to pick up (and
// cancel) a payment left open on this POS's reader.
const tabPayEnabled = computed(
  () =>
    buyerIsTab.value &&
    cartItems.length === 0 &&
    ((buyerTab.value?.status === 'OPEN' && buyerTab.value.outstanding.amount > 0) ||
      buyerTab.value?.status === 'LOCKED'),
);

const payTab = () => {
  if (!tabPayEnabled.value || showTabPayment.value) return;

  stopCheckout();
  showTabPayment.value = true;
};

const logout = async () => {
  stopCheckout();
  await logoutService();
};

const STEEKPROEF_CHANCE = 0.45;

const showAprilFools = ref(false);
let pendingCheckoutArgs: { onSelectCreator: () => void; isBorrelMode: boolean } | null = null;

const showAgeVerification = ref(false);
let pendingAgeVerificationArgs: { onSelectCreator: () => void; isBorrelMode: boolean } | null = null;

const proceedToCheckoutTimer = (onSelectCreator: () => void, isBorrelMode: boolean) => {
  if (settings.showAprilFools && Math.random() < STEEKPROEF_CHANCE) {
    pendingCheckoutArgs = { onSelectCreator, isBorrelMode };
    showAprilFools.value = true;
  } else {
    checkoutWithTimer(onSelectCreator, isBorrelMode);
  }
};

const onAprilFoolsClosed = () => {
  if (pendingCheckoutArgs) {
    const { onSelectCreator, isBorrelMode } = pendingCheckoutArgs;
    pendingCheckoutArgs = null;
    checkoutWithTimer(onSelectCreator, isBorrelMode);
  }
};

const onAgeVerificationConfirmed = () => {
  if (pendingAgeVerificationArgs) {
    const { onSelectCreator, isBorrelMode } = pendingAgeVerificationArgs;
    pendingAgeVerificationArgs = null;
    proceedToCheckoutTimer(onSelectCreator, isBorrelMode);
  }
};

const onAgeVerificationDenied = () => {
  cartStore.removeAlcoholicProducts();
  pendingAgeVerificationArgs = null;
};

const checkout = () => {
  if (!enabled.value) return;

  const onSelectCreator = () => emit('selectCreator');
  const isBorrelMode = borrelMode.value;

  if (checkingOut.value) {
    checkoutWithTimer(onSelectCreator, isBorrelMode);
    return;
  }

  if (settings.showAprilFools && cartStore.hasAlcoholicProducts) {
    pendingAgeVerificationArgs = { onSelectCreator, isBorrelMode };
    showAgeVerification.value = true;
  } else {
    proceedToCheckoutTimer(onSelectCreator, isBorrelMode);
  }
};
</script>

<style scoped lang="scss">
.clear {
  color: white;
  background-color: red;
}

.terminal:disabled {
  background-color: grey;
  border-color: grey;
  opacity: 1;
  cursor: not-allowed;
}

.button-spinner {
  width: 30px;
  height: 30px;
  --p-progressspinner-color-one: white;
  --p-progressspinner-color-two: white;
  --p-progressspinner-color-three: white;
  --p-progressspinner-color-four: white;
}

.checkout {
  background-color: #0055fd;
  width: 262px;
  color: white;

  &.borrelMode {
    width: 100%;
  }

  &.countdown {
    background-color: green;
  }

  &.disabled {
    background-color: grey;
  }
}
.dialog-header {
  background: var(--accent-color) !important;
  color: white !important;
}

.dialog-close {
  color: white !important;
}
</style>
