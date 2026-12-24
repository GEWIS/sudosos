const GROUP_LENGTH = 3;

export function formatPairingCode(code: string): string {
  return `${code.slice(0, GROUP_LENGTH)}-${code.slice(GROUP_LENGTH)}`;
}

export function pairingAddress(pairUrl: string): string {
  const { host, pathname } = new URL(pairUrl);
  return `${host}${pathname}`;
}
