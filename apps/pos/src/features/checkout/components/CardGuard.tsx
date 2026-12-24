import { useTillKeys } from '../../../layouts/useTillKeys';

const ignoreCard = () => undefined;

export function CardGuard() {
  useTillKeys({ onCard: ignoreCard });
  return null;
}
