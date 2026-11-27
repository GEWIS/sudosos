<template>
  <Button
    v-if="!isGhost && associate"
    class="text-lg px-4 py-4 select-user"
    :disabled="props.isDisabled"
    :outlined="associate.type !== 'owner'"
    @click="select()"
  >
    <ProgressSpinner v-if="props.isLoading" class="white-spinner" stroke-width="4" />
    <span v-else>
      {{ associate.firstName }}
      <span v-if="associate.nickname" class="italic"> "{{ associate.nickname }}"</span>
      {{ associate.lastName }}
    </span>
  </Button>
  <div v-else class="text-lg px-4 py-4 select-user ghost-button" />
</template>

<script setup lang="ts">
import { useToast } from 'openvue/usetoast';
import { useCartStore } from '@/stores/cart.store';
import { PointOfSaleAssociate } from '@/stores/pos.store';

const cartStore = useCartStore();
const toast = useToast();

const props = withDefaults(
  defineProps<{
    associate: PointOfSaleAssociate | null;
    isGhost?: boolean;
    isDisabled?: boolean;
    isLoading?: boolean;
  }>(),
  {
    associate: null,
    isGhost: false,
    isDisabled: false,
    isLoading: false,
  },
);

const emit = defineEmits<{
  cancelSelectCreator: [];
  buttonClicked: [number];
}>();

const select = async () => {
  if (!props.associate) return;
  emit('buttonClicked', props.associate.id);
  cartStore.setCreatedBy(props.associate);
  try {
    await cartStore.checkout();
  } catch {
    // For example a tab that started being paid meanwhile. A refused sale
    // keeps the cart (the cart is only emptied once the sale is booked), so
    // going back to it lets the cashier see what is wrong and try again.
    toast.add({
      severity: 'error',
      summary: 'Checkout failed. If the cart is still full, nothing was charged.',
      life: 5000,
    });
  } finally {
    emit('cancelSelectCreator');
  }
};
</script>

<style scoped lang="scss">
.select-user {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.ghost-button {
  opacity: 0;
  pointer-events: none;
}

.white-spinner {
  width: 30px;
  height: 30px;
  --p-progressspinner-color-one: white;
  --p-progressspinner-color-two: white;
  --p-progressspinner-color-three: white;
  --p-progressspinner-color-four: white;
}
</style>
