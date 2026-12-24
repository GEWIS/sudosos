import { useTranslation } from 'react-i18next';
import { DEBT_SCREEN_ROUTE, type DebtScreen, type DebtTab } from './access.pure';

export interface ScreenCrumb {
  label: string;
  to: (typeof DEBT_SCREEN_ROUTE)[DebtScreen];
  search: { tab: DebtTab };
}

export function useScreenCrumb(screen: DebtScreen, tab: DebtTab): ScreenCrumb {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.screens' });
  return { label: t(screen), to: DEBT_SCREEN_ROUTE[screen], search: { tab } };
}
