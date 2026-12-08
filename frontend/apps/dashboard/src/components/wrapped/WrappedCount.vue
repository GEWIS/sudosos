<template>
  <i18n-t :keypath="keypath" :plural="count" scope="global" tag="span">
    <template #count>
      <span class="font-bold">{{ count.toLocaleString(locale) }}</span>
    </template>
  </i18n-t>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

/**
 * A count with its noun, such as "3 transactions", in the singular or plural form the count needs.
 */
defineProps<{ keypath: string; count: number }>();

const { locale } = useI18n();
</script>
