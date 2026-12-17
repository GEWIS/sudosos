export interface SwitchSave {
  enabled: boolean;
  previous: boolean;
  status: 'pending' | 'saved' | 'failed';
  at: number;
}

export interface SavedSwitch {
  checked: boolean;
  pending: boolean;
  failed: boolean;
}

export function savedSwitch(stored: boolean, save: SwitchSave | undefined, readAt: number): SavedSwitch {
  const ahead = !!save && (save.status === 'pending' || readAt < save.at);
  const checked = !save || !ahead ? stored : save.status === 'failed' ? save.previous : save.enabled;
  return { checked, pending: save?.status === 'pending', failed: save?.status === 'failed' };
}
