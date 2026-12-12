<template>
  <div class="onboarding-page">
    <div ref="card" class="onboarding-card" :class="{ fit: cardFit }">
      <header v-if="authStore.pinSet !== true" class="card-head">
        <ol class="stepper">
          <li
            :aria-current="step === 'tos' ? 'step' : undefined"
            class="step"
            :class="step === 'tos' ? 'active' : 'done'"
          >
            <span class="num">
              <i v-if="step === 'pin'" aria-hidden="true" class="pi pi-check" />
              <!-- eslint-disable-next-line @intlify/vue-i18n/no-raw-text -->
              <template v-else>1</template>
            </span>
            <span class="label">{{ t('modules.auth.tos.stepTerms') }}</span>
          </li>
          <li aria-hidden="true" class="step-line" :class="{ done: step === 'pin' }" />
          <li :aria-current="step === 'pin' ? 'step' : undefined" class="step" :class="{ active: step === 'pin' }">
            <!-- eslint-disable-next-line @intlify/vue-i18n/no-raw-text -->
            <span class="num">2</span>
            <span class="label">{{ t('modules.auth.tos.stepPin') }}</span>
          </li>
        </ol>
      </header>

      <Transition mode="out-in" name="step" @before-leave="lockHeight" @enter="animateHeight">
        <section v-if="step === 'tos'" key="tos" class="step-content">
          <div class="card-body">
            <h1 class="text-3xl font-bold mb-2">{{ t('modules.auth.tos.acceptFirst') }}</h1>
            <p class="lead">{{ t('modules.auth.tos.description') }}</p>

            <div v-if="tosStore.fetchFailed" class="flex flex-col items-start gap-4 my-4">
              <Message severity="error">{{ t('modules.auth.tos.fetchFailed') }}</Message>
              <Button severity="secondary" type="button" @click="retryFetchTermsOfService">
                {{ t('modules.auth.tos.retry') }}
              </Button>
            </div>
            <div v-else class="tos-box">
              <div class="tos-version">
                {{ t('components.general.termsOfService.header', { version: tosStore.version, date: tosStore.date }) }}
              </div>
              <div aria-hidden="true" class="tos-progress">
                <div :style="{ width: `${readProgress}%` }" />
              </div>
              <!-- eslint-disable vue/no-v-html -->
              <div
                ref="tosScroll"
                class="tos-scroll prose prose-inherit max-w-none"
                tabindex="0"
                @scroll="updateReadProgress"
                v-html="tos"
              />
              <!-- eslint-enable vue/no-v-html -->
              <div aria-hidden="true" class="tos-fade" :class="{ faded: hasReadToS }" />
            </div>

            <p class="note">
              <i18n-t keypath="modules.auth.tos.alwaysAvailable" scope="global" tag="span">
                <template #link>
                  <b>{{ t('components.footer.termsOfService') }}</b>
                </template>
              </i18n-t>
            </p>
          </div>

          <div class="card-actions">
            <div class="flex items-center gap-2">
              <Checkbox
                v-model="acceptsExtensiveDataProcessing"
                :binary="true"
                :disabled="tosStore.fetchFailed"
                input-id="extensiveDataProcessing"
              />
              <label for="extensiveDataProcessing">{{ t('modules.auth.tos.agreeData') }}</label>
            </div>
            <div class="buttons">
              <Button severity="secondary" type="button" @click="handleLogout">
                {{ t('common.signOut') }}
              </Button>
              <Button
                :disabled="tosStore.fetchFailed || !hasReadToS"
                :loading="accepting"
                type="button"
                @click="acceptTermsOfService"
              >
                {{ t('modules.auth.tos.agreeToS') }}
              </Button>
            </div>
            <p v-if="!tosStore.fetchFailed && !hasReadToS" class="read-hint">
              {{ t('modules.auth.tos.readToTheEnd') }}
            </p>
          </div>
        </section>

        <AuthSetPinStep v-else key="pin" class="step-content" @done="goHome" />
      </Transition>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { AxiosError } from 'axios';
import { marked } from 'marked';
import { useAuthStore, useUserStore } from '@sudosos/sudosos-frontend-common';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useToast } from 'openvue/usetoast';
import router from '@/router';
import apiService from '@/services/ApiService';
import { handleError } from '@/utils/errorUtils';
import { useTermsOfServiceStore } from '@/stores/termsOfService.store';
import AuthSetPinStep from '@/modules/auth/components/AuthSetPinStep.vue';

const { t } = useI18n();
const toast = useToast();

const authStore = useAuthStore();
const userStore = useUserStore();
const tosStore = useTermsOfServiceStore();

const tos = computed(() => marked(tosStore.getTermsOfService));

const step = ref<'tos' | 'pin'>('tos');
const acceptsExtensiveDataProcessing = ref(false);
const accepting = ref(false);

const tosScroll = ref<HTMLElement | null>(null);
const readProgress = ref(0);
const hasReadToS = ref(false);
const updateReadProgress = () => {
  const el = tosScroll.value;
  if (!el || !tosStore.getTermsOfService) return;
  const max = el.scrollHeight - el.clientHeight;
  readProgress.value = max > 0 ? Math.round((el.scrollTop / max) * 100) : 100;
  if (readProgress.value >= 99) hasReadToS.value = true;
};
// The ToS text can arrive after the page is shown, so measure again once it is rendered.
watch(tos, () => void nextTick(updateReadProgress), { immediate: true });

const acceptTermsOfService = async () => {
  accepting.value = true;
  try {
    await authStore.updateUserToSAccepted(acceptsExtensiveDataProcessing.value, tosStore.version, apiService);

    if (authStore.getUser) {
      apiService.user
        .getIndividualUser({ id: authStore.getUser.id })
        .then((res) => {
          userStore.setCurrentUser(res.data);
        })
        .catch((err) => {
          handleError(err, toast);
        });
      await userStore.fetchCurrentUserBalance(authStore.getUser.id, apiService);
    }
    // pinSet is fresh here: accepting the ToS refreshes the token, which returns it.
    if (authStore.pinSet === true) {
      goHome();
    } else {
      step.value = 'pin';
    }
  } catch (err) {
    handleError(err as AxiosError, toast);
  } finally {
    accepting.value = false;
  }
};

const goHome = () => {
  void router.push({ name: 'home' });
};

const retryFetchTermsOfService = async () => {
  await tosStore.fetchTermsOfService().catch((err) => {
    handleError(err, toast);
  });
};

const handleLogout = () => {
  authStore.logout();
  void router.push({ name: 'login' });
};

/*
 * Smooth step change: the card animates from the height of the ToS step to the height of the PIN step.
 * 1. Before the old step leaves, lock the card at its current height in pixels.
 * 2. When the new step enters, measure its natural height and animate the card towards it.
 * 3. When the animation ends, remove the inline height so CSS is in control again.
 */
const card = ref<HTMLElement | null>(null);
// Only true once the PIN step enters: switching earlier would make the card grow around the ToS before shrinking.
const cardFit = ref(false);
const HEIGHT_TRANSITION = '0.5s cubic-bezier(0.22, 0.9, 0.24, 1)';
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const lockHeight = () => {
  if (!card.value || prefersReducedMotion()) return;
  card.value.style.height = `${card.value.offsetHeight}px`;
};

const animateHeight = () => {
  cardFit.value = true;
  const el = card.value;
  if (!el || prefersReducedMotion()) return;
  const from = el.offsetHeight;
  el.classList.add('fit'); // apply now (Vue would only add it on the next render) so we can measure the new height
  el.style.height = '';
  const to = el.offsetHeight;
  if (from === to) return;

  el.style.height = `${from}px`;
  void el.offsetHeight; // force a reflow so the transition starts from `from`
  // Inline styles, not a class: Vue re-renders the class list when `cardFit` changes and would drop an extra class.
  el.style.overflow = 'hidden';
  el.style.transition = `height ${HEIGHT_TRANSITION}`;
  el.style.height = `${to}px`;

  const cleanUp = () => {
    el.removeEventListener('transitionend', onTransitionEnd);
    el.style.overflow = '';
    el.style.transition = '';
    el.style.height = '';
  };
  // transitionend also bubbles up from the fading content, so only react to the card's own height.
  const onTransitionEnd = (e: TransitionEvent) => {
    if (e.target === el && e.propertyName === 'height') cleanUp();
  };
  el.addEventListener('transitionend', onTransitionEnd);
  // Safety net in case transitionend never fires (e.g. the tab is in the background).
  setTimeout(cleanUp, 700);
};
</script>

<style scoped lang="scss">
.onboarding-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2rem 1rem;
}

.onboarding-card {
  width: 100%;
  max-width: 55rem;
  height: calc(100vh - 4rem);
  min-height: 35rem;
  max-height: 56rem;
  display: flex;
  flex-direction: column;
  background: var(--p-content-background);
  border: 1px solid var(--p-content-border-color);
  border-radius: 1rem;
  box-shadow: 0 8px 30px rgb(0 0 0 / 6%);

  &.fit {
    height: auto;
    min-height: 0;
  }
}

.card-head {
  padding: 1.5rem 2rem 0;
}

.stepper {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.step {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 700;
  white-space: nowrap;
  color: var(--p-text-muted-color);

  .num {
    width: 1.75rem;
    height: 1.75rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 2px solid var(--p-content-border-color);
    font-size: 0.8rem;
    transition:
      background-color 0.35s ease,
      border-color 0.35s ease,
      color 0.35s ease;
  }

  &.active {
    color: var(--p-text-color);

    .num {
      background: var(--p-primary-color);
      border-color: var(--p-primary-color);
      color: var(--p-primary-contrast-color);
    }
  }

  &.done .num {
    border-color: var(--p-primary-color);
    color: var(--p-primary-color);
  }
}

.step-line {
  flex: 1;
  height: 2px;
  border-radius: 2px;
  background: var(--p-content-border-color);
  transition: background-color 0.35s ease;

  &.done {
    background: var(--p-primary-color);
  }
}

.step-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.onboarding-card.fit .step-content {
  flex: none;
}

:deep(.card-body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 1rem 2rem 0;
}

:deep(.lead) {
  margin: 0 0 1rem;
  line-height: 1.5;
  color: var(--p-text-muted-color);
}

.tos-box {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--p-content-border-color);
  border-radius: 0.75rem;
}

.tos-version {
  padding: 0.6rem 1.25rem;
  font-size: 0.8rem;
  color: var(--p-text-muted-color);
  border-bottom: 1px solid var(--p-content-border-color);
}

.tos-progress {
  height: 3px;
  background: var(--p-content-border-color);

  > div {
    height: 100%;
    background: var(--p-primary-color);
    transition: width 0.1s linear;
  }
}

.tos-scroll {
  overflow-y: auto;
  padding: 0.25rem 1.25rem 1.5rem;
  font-size: 0.95rem;
  color: var(--p-text-color) !important;

  :deep(:is(h1, h2, h3, h4, h5, h6, b, strong)) {
    color: var(--p-text-color) !important;
  }
}

.tos-fade {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2.5rem;
  pointer-events: none;
  background: linear-gradient(transparent, var(--p-content-background));
  transition: opacity 0.2s;

  &.faded {
    opacity: 0;
  }
}

.note {
  margin: 0.9rem 0 0;
  padding: 0.6rem 0.9rem;
  border-radius: 0.6rem;
  font-size: 0.875rem;
  line-height: 1.45;
  background: color-mix(in srgb, var(--p-primary-color) 8%, transparent);

  b {
    color: var(--p-primary-color);
  }
}

:deep(.card-actions) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1rem;
  padding: 1rem 2rem 1.5rem;
  border-top: 1px solid var(--p-content-border-color);

  .buttons {
    display: flex;
    gap: 0.75rem;
    margin-left: auto;
  }

  .read-hint {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.85rem;
    text-align: right;
    color: var(--p-text-muted-color);
  }
}

.step-enter-active,
.step-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.3s ease;
}

.step-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.step-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (max-width: 640px) {
  .onboarding-page {
    padding: 0;
  }

  .onboarding-card,
  .onboarding-card.fit {
    height: 100vh;
    height: 100dvh;
    max-height: none;
    min-height: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }

  .onboarding-card.fit .step-content {
    flex: 1;
  }

  .card-head {
    padding: 1rem 1rem 0;
  }

  :deep(.card-body) {
    padding: 0.75rem 1rem 0;
  }

  .step:not(.active) .label {
    display: none;
  }

  :deep(.card-actions) {
    flex-direction: column;
    align-items: stretch;
    margin-top: auto;
    padding: 0.75rem 1rem 1rem;

    .buttons {
      margin-left: 0;
      flex-direction: column-reverse;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .step-enter-active,
  .step-leave-active {
    transition: none;
  }
}
</style>
