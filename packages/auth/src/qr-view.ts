import { ApiError, type QrStatusResponse } from '@sudosos/api';

export type QrView =
  | 'loading'
  | 'confirmable'
  | 'confirmed'
  | 'used'
  | 'cancelled'
  | 'expired'
  | 'not-found'
  | 'error';

export function qrStatusView(input: {
  status?: QrStatusResponse['status'];
  statusError?: unknown;
  confirmed?: boolean;
  confirmError?: unknown;
}): QrView {
  if (input.confirmed) return 'confirmed';
  const confirmStatus = input.confirmError instanceof ApiError ? input.confirmError.status : null;
  if (confirmStatus === 410) return 'expired';
  if (confirmStatus === 404) return 'not-found';
  if (input.statusError instanceof ApiError && input.statusError.status === 404) return 'not-found';
  if (input.statusError) return 'error';
  switch (input.status) {
    case 'PENDING':
      return 'confirmable';
    case 'CONFIRMED':
      return 'used';
    case 'CANCELLED':
      return 'cancelled';
    case 'EXPIRED':
      return 'expired';
    default:
      return 'loading';
  }
}
