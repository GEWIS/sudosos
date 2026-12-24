import { useSession, useWrappedEnabled, useWrappedPreview } from '@sudosos/api';
import { wrappedPermissions, type WrappedAvailability, type WrappedPermissions } from './wrapped-access.pure';

export function useWrappedAvailability({ enabled = true }: { enabled?: boolean } = {}): {
  availability: WrappedAvailability;
  permissions: WrappedPermissions;
} {
  const session = useSession();
  const permissions = wrappedPermissions(session);
  const mayAsk = enabled && (permissions.open || permissions.preview);
  const setting = useWrappedEnabled({ enabled: mayAsk });
  const isOn = mayAsk && setting.data?.enabled === true;
  const mayPreview = isOn && permissions.preview;
  const preview = useWrappedPreview(session.user?.id ?? 0, { enabled: mayPreview });
  return { availability: { isOn, year: mayPreview ? (preview.data?.year ?? null) : null }, permissions };
}
