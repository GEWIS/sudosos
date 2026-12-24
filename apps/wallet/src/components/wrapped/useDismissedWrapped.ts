import { useState } from 'react';

const storageKey = (userId: number) => `sudosos_wrapped_dismissed_${userId}`;

function readDismissedYear(userId: number): number | null {
  const stored = Number(localStorage.getItem(storageKey(userId)));
  return Number.isInteger(stored) && stored > 0 ? stored : null;
}

export function useDismissedWrapped(userId: number) {
  const [dismissedYear, setDismissedYear] = useState(() => readDismissedYear(userId));
  return {
    dismissedYear,
    dismiss: (year: number) => {
      localStorage.setItem(storageKey(userId), String(year));
      setDismissedYear(year);
    },
  };
}
