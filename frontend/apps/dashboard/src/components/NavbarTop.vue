<template>
  <nav class="flex justify-around w-full navbar-background" role="navigation">
    <NavbarMenu v-if="isLg" :model="navItems">
      <template #start>
        <router-link class="items-center flex flex-row font-bold no-underline py-1" to="/">
          {{ t('common.sudosos') }}
          <GewisLogo class="h-16 py-2 ml-2" />
        </router-link>
      </template>
    </NavbarMenu>
    <NavbarMenu v-if="isLg" data-tour="profile-menu" :model="profileNav">
      <template #start>
        <img v-if="isAdmin" alt="beer" class="h-4" src="@/assets/img/bier.png" />
      </template>
    </NavbarMenu>
    <NavbarMenu
      v-else
      data-tour="profile-menu"
      menu-class="flex flex-row flex-wrap justify-between mx-2 my-4 transition-all w-full"
      :model="mobileItems"
    >
      <template #start>
        <router-link class="items-center flex flex-row font-bold no-underline py-1" to="/">
          {{ t('common.sudosos') }}
          <GewisLogo class="h-4 py-2" />
        </router-link>
      </template>
    </NavbarMenu>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { isAllowed } from '@sudosos/sudosos-frontend-common';
import { useAdminNav } from '@/modules/admin/navbar';
import { useFinancialNav } from '@/modules/financial/navbar';
import { useSellerNav } from '@/modules/seller/navbar';
import NavbarMenu from '@/components/NavbarMenu.vue';
import { useProfileNav } from '@/composables/profileNavbar';
import { useSizeBreakpoints } from '@/composables/sizeBreakpoints';
import GewisLogo from '@/components/GewisLogo.vue';
import { useIsWrapped } from '@/composables/isWrapped';

const { t } = useI18n();
const { isLg } = useSizeBreakpoints();

// If you can override maintenance mode, you are an admin
const isAdmin = computed(() => isAllowed('override', ['all'], 'Maintenance', ['any']));

const adminNav = useAdminNav();
const financialNav = useFinancialNav();
const sellerNav = useSellerNav();
const profileNav = useProfileNav();
const { isWrapped } = useIsWrapped();

const navItems = computed(() => [
  {
    label: t('common.navigation.transactions'),
    route: '/transaction',
  },
  {
    label: t('common.navigation.wrapped'),
    route: '/wrapped',
    visible: isWrapped.value,
  },
  ...adminNav.value,
  ...financialNav.value,
  ...sellerNav.value,
]);

const mobileItems = computed(() => [...navItems.value, ...profileNav.value]);
</script>

<style scoped lang="scss">
.navbar-background {
  background-color: var(--p-menubar-background);
  z-index: 5;
  position: relative;
}
</style>
