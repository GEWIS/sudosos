<template>
  <!-- Open tabs sit next to the NFC button so a group can be picked in one tap,
       and so the cashier sees at a glance which tabs are still unpaid. -->
  <div v-if="tabStore.openTabs.length" class="tabs-bar flex gap-2 overflow-x-auto min-w-0 my-5 mr-8">
    <Button
      v-for="tab in tabStore.openTabs"
      :key="tab.id"
      :aria-pressed="isBuyer(tab)"
      class="tab-button text-xl whitespace-nowrap shrink-0"
      :class="{ selected: isBuyer(tab) }"
      :outlined="isBuyer(tab)"
      @click="selectTab(tab)"
    >
      <!-- A tab being paid on a reader cannot be charged until that ends. -->
      <i :class="['pi', tab.status === 'LOCKED' ? 'pi-lock' : 'pi-receipt', 'pr-2']" />
      {{ tab.name }}
      <span class="font-normal pl-2">{{ formatDineroObjectToString(tab.outstanding) }}</span>
    </Button>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { useToast } from 'openvue/usetoast';
import { TabResponse, UserResponse } from '@gewis/sudosos-client';
import { useTabStore } from '@/stores/tab.store';
import { useCartStore } from '@/stores/cart.store';
import { formatDineroObjectToString } from '@/utils/FormatUtils';

const emit = defineEmits<{ selected: [tab: TabResponse] }>();

const toast = useToast();
const tabStore = useTabStore();
const cartStore = useCartStore();

const isBuyer = (tab: TabResponse) => cartStore.buyer?.id === tab.user.id;

/** Charge the tab: its internal user becomes the buyer of the cart. */
const selectTab = (tab: TabResponse) => {
  void cartStore.setBuyer({ id: tab.user.id } as UserResponse)?.catch(() => {
    toast.add({ severity: 'error', summary: `Could not select tab "${tab.name}".`, life: 5000 });
  });
  emit('selected', tab);
};

onMounted(() => {
  void tabStore.fetchOpenTabs().catch(() => undefined);
  tabStore.followOpenTabs();
});

onUnmounted(() => {
  tabStore.stopFollowingOpenTabs();
});
</script>

<style scoped lang="scss">
// When more tabs are open than fit next to the icons, the row is swiped
// sideways on the touchscreen. A visible scrollbar would only add clutter.
.tabs-bar {
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

// An outlined button is transparent, which is hard to read on the red page
// background. The selected tab gets a solid white fill instead.
.tab-button.selected,
.tab-button.selected:not(:disabled):hover {
  background-color: white;
}
</style>
