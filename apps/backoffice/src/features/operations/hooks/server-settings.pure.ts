import { z } from 'zod';

export const SERVICE_MESSAGE_MAX_LENGTH = 500;

export const serviceMessageFormSchema = z.object({
  message: z.string().trim().max(SERVICE_MESSAGE_MAX_LENGTH),
});

export type ServiceMessageFormValues = z.infer<typeof serviceMessageFormSchema>;

import type { OpeningCategoriesResponse } from '@sudosos/api';

export type SettingsReadState = 'loading' | 'error' | 'loaded';
export type MaintenanceHint = 'permission' | 'override';

export interface SettingsReadInput {
  hasValue: boolean;
  isError: boolean;
}

export interface MaintenanceAccess {
  canManage: boolean;
  overrideMaintenance: boolean;
  currentValue: boolean | null;
}

export function settingsReadState(input: SettingsReadInput): SettingsReadState {
  if (input.hasValue) return 'loaded';
  return input.isError ? 'error' : 'loading';
}

export function maintenanceHint(access: MaintenanceAccess): MaintenanceHint | null {
  if (!access.canManage) return 'permission';
  if (access.currentValue === false && !access.overrideMaintenance) return 'override';
  return null;
}

export function canChangeMaintenance(access: MaintenanceAccess): boolean {
  if (!access.canManage) return false;
  if (access.currentValue === false) return access.overrideMaintenance;
  return access.currentValue === true;
}

export function settingsErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  return fallback;
}

export interface CategoryOption {
  id: number;
  name: string;
}

export function changeOpeningCategories(
  current: OpeningCategoriesResponse,
  change: Partial<OpeningCategoriesResponse>,
  options: CategoryOption[],
): OpeningCategoriesResponse {
  const existing = (id: number | null) => (options.some((option) => option.id === id) ? id : null);
  const next = { ...current, ...change };
  return {
    beforeAlcoholTimeId: existing(next.beforeAlcoholTimeId),
    fromAlcoholTimeId: existing(next.fromAlcoholTimeId),
  };
}
