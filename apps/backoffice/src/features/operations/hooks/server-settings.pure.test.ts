import { describe, expect, it } from 'vitest';
import { canChangeMaintenance, maintenanceHint, settingsErrorMessage, settingsReadState } from './server-settings.pure';

describe('settingsReadState', () => {
  it('keeps loaded data visible even when a refetch failed', () => {
    expect(settingsReadState({ hasValue: true, isError: false })).toBe('loaded');
    expect(settingsReadState({ hasValue: true, isError: true })).toBe('loaded');
  });

  it('distinguishes an unknown failed value from loading', () => {
    expect(settingsReadState({ hasValue: false, isError: true })).toBe('error');
    expect(settingsReadState({ hasValue: false, isError: false })).toBe('loading');
  });
});

describe('maintenance access', () => {
  it('requires the update permission before anything else', () => {
    const access = { canManage: false, overrideMaintenance: true, currentValue: false };
    expect(maintenanceHint(access)).toBe('permission');
    expect(canChangeMaintenance(access)).toBe(false);
    expect(maintenanceHint({ ...access, currentValue: true })).toBe('permission');
    expect(canChangeMaintenance({ ...access, currentValue: true })).toBe(false);
  });

  it('requires the override claim to enable maintenance but still allows disabling it', () => {
    const off = { canManage: true, overrideMaintenance: false, currentValue: false };
    expect(maintenanceHint(off)).toBe('override');
    expect(canChangeMaintenance(off)).toBe(false);

    const on = { ...off, currentValue: true };
    expect(maintenanceHint(on)).toBeNull();
    expect(canChangeMaintenance(on)).toBe(true);
  });

  it('allows both directions for an override administrator and disables unknown values', () => {
    const access = { canManage: true, overrideMaintenance: true, currentValue: false };
    expect(maintenanceHint(access)).toBeNull();
    expect(canChangeMaintenance(access)).toBe(true);
    expect(canChangeMaintenance({ ...access, currentValue: true })).toBe(true);
    expect(maintenanceHint({ ...access, currentValue: null })).toBeNull();
    expect(canChangeMaintenance({ ...access, currentValue: null })).toBe(false);
  });
});

describe('settingsErrorMessage', () => {
  it('uses non-empty error messages and falls back otherwise', () => {
    expect(settingsErrorMessage(new Error('Forbidden'), 'Fallback')).toBe('Forbidden');
    expect(settingsErrorMessage({ message: 'Service unavailable' }, 'Fallback')).toBe('Service unavailable');
    expect(settingsErrorMessage(new Error('   '), 'Fallback')).toBe('Fallback');
    expect(settingsErrorMessage({ message: '' }, 'Fallback')).toBe('Fallback');
    expect(settingsErrorMessage(null, 'Fallback')).toBe('Fallback');
  });
});
