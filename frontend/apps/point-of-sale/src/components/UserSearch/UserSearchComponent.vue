<template>
  <div class="point-of-sale">
    <div class="header min-h-[4rem] flex items-center">
      <div class="flex flex-row gap-4 w-full">
        <Button class="border-none" @click="cancelSearch()">
          <i class="pi pi-times" style="font-size: 2rem" />
        </Button>
        <input
          ref="searchInput"
          v-model="searchValue"
          autocomplete="off"
          class="flex-sm-grow-1 min-w-0 shadow-md p-2 rounded border-2 border-transparent search-input"
          placeholder="Search user to charge..."
          type="text"
          @input="updateSearchQuery($event as InputEvent)"
        />
        <Button v-if="!settings.isBorrelmode" class="text-xl whitespace-nowrap" @click="selectSelf()">
          Charge yourself
        </Button>
        <Button v-else-if="settings.isBorrelmode" class="text-xl whitespace-nowrap" @click="selectNone()">
          Select no one
        </Button>
        <!-- Opening a tab is not part of searching, so it sits apart on the right. -->
        <Button v-if="settings.isBorrelmode" class="text-xl whitespace-nowrap ml-auto" @click="showOpenTab = true">
          <i class="pi pi-plus pr-2" />
          Open tab
        </Button>
      </div>
    </div>
    <div>
      <ScrollPanel class="custombar" style="width: 100%; height: 25rem">
        <!-- Tabs only exist at the borrel-mode POS: listing, opening and paying them. -->
        <template v-if="settings.isBorrelmode && matchingTabs.length">
          <div class="grid grid-cols-2 gap-x-2 suggestions-grid">
            <div
              v-for="tab in matchingTabs"
              :key="`tab-${tab.id}`"
              class="rounded-xl flex flex-col items-center justify-center font-semibold text-lg my-1 md:my-3 py-3 shadow-sm text-white cursor-pointer tab-row"
              @click="selectTab(tab)"
            >
              <span>
                <i :class="['pi', tab.status === 'LOCKED' ? 'pi-lock' : 'pi-receipt', 'pr-2']" />{{ tab.name }}
              </span>
              <span class="text-sm font-normal">{{ formatDineroObjectToString(tab.outstanding) }}</span>
            </div>
          </div>
        </template>
        <template v-if="!searchValue && !settings.isBorrelmode && getUsers.length">
          <div class="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-widest opacity-50">Quick suggestions</div>
          <div class="grid grid-cols-2 gap-x-2 suggestions-grid">
            <UserSearchRowComponent
              v-for="user in getUsers"
              :key="user.id"
              :user="user as UserResponse"
              @click="selectUser(user as UserResponse)"
            />
          </div>
        </template>
        <template v-else>
          <UserSearchRowComponent
            v-for="user in getUsers"
            :key="user.id"
            :user="user as UserResponse"
            @click="selectUser(user as UserResponse)"
          />
        </template>
      </ScrollPanel>
    </div>
    <OpenTabDialog :show="showOpenTab" @opened="selectTab" @update:show="showOpenTab = $event" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, Ref, ref, watch } from 'vue';
import { BaseUserResponse, PaginatedUserResponse, TabResponse, UserResponse } from '@gewis/sudosos-client';
import { useAuthStore } from '@sudosos/sudosos-frontend-common';
import { debounce } from 'lodash';
import { useToast } from 'openvue/usetoast';
import type { AxiosResponse } from 'axios';
import Fuse from 'fuse.js';
import { useSettingStore } from '@/stores/settings.store';
import { useCartStore } from '@/stores/cart.store';
import UserSearchRowComponent from '@/components/UserSearch/UserSearchRowComponent.vue';
import apiService from '@/services/ApiService';
import { usePointOfSaleStore } from '@/stores/pos.store';
import { useTabStore } from '@/stores/tab.store';
import OpenTabDialog from '@/components/Tab/OpenTabDialog.vue';
import { formatDineroObjectToString } from '@/utils/FormatUtils';

const searchValue = ref<string>('');
const searchQuery = computed(() => searchValue.value.split(' ')[0]);

const users = ref<UserResponse[]>([]);
const cartStore = useCartStore();
const authStore = useAuthStore();
const settings = useSettingStore();
const posStore = usePointOfSaleStore();
const tabStore = useTabStore();
const toast = useToast();
const showOpenTab = ref(false);

/** Open tabs whose name matches the search, or all of them when not searching. */
const matchingTabs = computed<TabResponse[]>(() => {
  const query = searchValue.value.trim().toLowerCase();
  if (!query) return tabStore.openTabs;
  return tabStore.openTabs.filter((t) => t.name.toLowerCase().includes(query));
});

const getRecentUsers = async () => {
  if (settings.isBorrelmode) {
    // Borrelmode: derive recent users from POS transactions (existing behavior)
    if (!posStore.getPos?.id) return;
    // The transactions do not say whether a buyer is a tab. Open tabs are
    // listed above already, and a closed tab can no longer be charged, so the
    // users of recent tabs are left out. Without that list, all are shown;
    // selectUser still refuses a closed tab.
    const [transactions, tabUserIds] = await Promise.all([
      apiService.pos.getTransactions({ id: posStore.getPos.id, take: 100 }),
      tabStore.fetchRecentTabUserIds().catch(() => new Set<number>()),
    ]);
    const recentUsers: BaseUserResponse[] = [];
    const ids = new Set<number>(tabUserIds);
    transactions.data.records.forEach((u) => {
      if (!ids.has(u.from.id)) {
        recentUsers.push(u.from);
        ids.add(u.from.id);
      }
    });
    return recentUsers;
  } else {
    // Authenticated POS: use pre-fetched store value (populated at login), or fall back to fetching now
    if (posStore.recentUsers === null) {
      await posStore.fetchRecentUsers();
    }
    return posStore.recentUsers ?? [];
  }
};

const updateSearchQuery = (event: InputEvent) => {
  if (event.target) {
    searchValue.value = (event.target as HTMLInputElement).value;
  }
};

const delayedAPICall = debounce(() => {
  void apiService.user
    .getAllUsers({ take: 200, skip: 0, search: searchQuery.value, active: true })
    .then((res: AxiosResponse<PaginatedUserResponse>) => {
      users.value = res.data.records;
    });
}, 50);

watch(searchQuery, () => {
  delayedAPICall();
});

const recent: Ref<BaseUserResponse[]> = ref([]);

const getUsers = computed(() => {
  if (searchValue.value) return sortedUsers.value;
  // A tab opened since the list was read shows above; do not list it twice.
  return recent.value.filter((u) => !tabStore.tabForUser(u.id));
});

const sortedUsers = computed(() => {
  // This fuzzy search allows us to effectively search in the front-end, but this should be done in the backend.
  const full = [...users.value].map((u: UserResponse) => {
    return {
      ...u,
      fullName: `${u.firstName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')} ${u.lastName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`,
    };
  });
  const fuzzed: UserResponse[] = new Fuse(full, {
    keys: [
      { name: 'fullName', weight: 0.3 },
      { name: 'nickname', weight: 0.7 },
    ],
    isCaseSensitive: false,
    shouldSort: true,
    threshold: 0.2,
  })
    .search(searchValue.value)
    .map((r) => r.item);

  const filteredUsers = [...fuzzed].filter((user) =>
    ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE', 'AUTOMATIC_INVOICE'].includes(user.type),
  );
  const validUsers = filteredUsers.filter((user) => user.active && user.acceptedToS !== 'NOT_ACCEPTED');
  const invalidUsers = filteredUsers.filter((user) => !user.active || user.acceptedToS === 'NOT_ACCEPTED');
  return [...validUsers, ...invalidUsers];
});

const searchInput = ref<null | HTMLInputElement>(null);

onMounted(async () => {
  if (searchInput.value) searchInput.value.focus();
  if (settings.isBorrelmode) void tabStore.fetchOpenTabs().catch(() => undefined);
  const rec = await getRecentUsers();

  if (rec) recent.value = rec;
});

const emit = defineEmits(['cancelSearch']);
const selectSelf = () => {
  if (authStore.user) {
    selectUser(authStore.user);
    return;
  }
};

const selectNone = () => {
  selectUser(null);
};

const selectUser = (user: UserResponse | null) => {
  void cartStore
    .setBuyer(user)
    ?.then((buyer) => {
      // A closed tab can still turn up (see getRecentUsers); it cannot be charged.
      if (buyer?.type !== 'TAB' || tabStore.tabForUser(buyer.id)) return;
      void cartStore.setBuyer(null);
      toast.add({
        severity: 'warn',
        summary: `The tab "${buyer.firstName}" is closed and cannot be charged.`,
        life: 5000,
      });
    })
    .catch(() => {
      toast.add({ severity: 'error', summary: 'Could not select the buyer. Please try again.', life: 5000 });
    });
  cancelSearch();
};

/** Charge the tab: its internal user becomes the buyer of the cart. */
const selectTab = (tab: TabResponse) => {
  void cartStore.setBuyer({ id: tab.user.id } as UserResponse)?.catch(() => {
    toast.add({ severity: 'error', summary: `Could not select tab "${tab.name}".`, life: 5000 });
  });
  cancelSearch();
};

const cancelSearch = () => {
  emit('cancelSearch');
};
</script>

<style scoped lang="scss">
.header > div {
  width: 100%;
}

.search-input {
  &:focus {
    outline: none;
    border: 2px solid var(--p-primary-color);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--p-primary-color) 20%, transparent);
  }
}

::v-deep(.p-scrollpanel.custombar .p-scrollpanel-wrapper) {
  border-right: 10px solid var(--surface-ground);
}

// The list only scrolls vertically. Without this, sub-pixel rounding can make
// the content count as 1px too wide and the ScrollPanel draws a horizontal bar.
::v-deep(.p-scrollpanel.custombar .p-scrollpanel-content) {
  overflow-x: hidden;
}

::v-deep(.p-scrollpanel.custombar .p-scrollpanel-bar-x) {
  display: none;
}

::v-deep(.p-scrollpanel.custombar .p-scrollpanel-bar) {
  background-color: var(--p-primary-color);
  opacity: 1;
  transition: background-color 0.3s;
}

::v-deep(.p-scrollpanel.custombar .p-scrollpanel-bar:hover) {
  background-color: var(--p-primary-color);
  filter: brightness(0.85);
}

.suggestions-grid {
  padding-right: 30px;
}

.tab-row {
  // Same base as the user rows (UserSearchRowComponent), but the full primary
  // colour so tabs read as their own group. --accent-color is not defined in
  // the POS, so it cannot be used here.
  background-color: var(--p-primary-color);
  margin-right: 0;
}

.suggestions-grid :deep(.user-row) {
  margin-right: 0;
  padding-left: 0;
  justify-content: center;
}
</style>
