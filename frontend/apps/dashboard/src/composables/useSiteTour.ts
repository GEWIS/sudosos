import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import '@/assets/site-tour.css';
import type { AxiosError } from 'axios';
import { useI18n } from 'vue-i18n';
import { useToast } from 'openvue/usetoast';
import { useAuthStore, useUserSettingsStore } from '@sudosos/sudosos-frontend-common';
import apiService from '@/services/ApiService';
import { handleError } from '@/utils/errorUtils';

/**
 * The short guided tour of the dashboard that new users see once on the home page.
 * The steps point at elements with a matching `data-tour` attribute; steps without one are shown in the middle.
 */
export function useSiteTour() {
  const { t } = useI18n();
  const toast = useToast();
  const authStore = useAuthStore();
  const settingsStore = useUserSettingsStore();

  const step = (key: string, element?: string): DriveStep => ({
    element,
    popover: {
      title: t(`modules.user.tour.${key}.title`),
      description: t(`modules.user.tour.${key}.description`),
    },
  });

  const target = (name: string) => `[data-tour="${name}"]`;

  const buildSteps = (): DriveStep[] => {
    // Same breakpoint as NavbarTop: below it the profile menu sits behind the ☰ button.
    const isLargeScreen = window.matchMedia('(min-width: 1024px)').matches;
    return [
      step('welcome'),
      step('balance', target('balance')),
      step('topUp', target('top-up')),
      step('transactions', target('recent-transactions')),
      isLargeScreen
        ? step('profile', target('profile-menu'))
        : step('profileMobile', `${target('profile-menu')} .p-menubar-button`),
      step('ready'),
    ];
  };

  // Finishing or closing the tour both count as "seen", so it doesn't come back on every visit.
  const markCompleted = async () => {
    const user = authStore.getUser;
    if (!user || settingsStore.getSettings?.onboardingCompleted) return;
    try {
      await settingsStore.updateSetting(apiService, user.id, 'onboardingCompleted', true);
    } catch (err) {
      handleError(err as AxiosError, toast);
    }
  };

  const startTour = () => {
    const tour = driver({
      steps: buildSteps(),
      showProgress: true,
      // driver.js fills in {{current}} and {{total}} itself
      progressText: t('modules.user.tour.progress', { current: '{{current}}', total: '{{total}}' }),
      nextBtnText: t('modules.user.tour.next'),
      prevBtnText: t('modules.user.tour.previous'),
      doneBtnText: t('modules.user.tour.done'),
      popoverClass: 'sudosos-tour',
      onDestroyed: () => {
        void markCompleted();
      },
    });
    tour.drive();
  };

  const startTourIfNew = async () => {
    const user = authStore.getUser;
    if (!user) return;
    try {
      const settings = await settingsStore.fetchSettings(apiService, user.id);
      if (!settings.onboardingCompleted) startTour();
    } catch {
      // If the settings can't be loaded, skip the tour instead of bothering the user with an error.
    }
  };

  return { startTour, startTourIfNew };
}
