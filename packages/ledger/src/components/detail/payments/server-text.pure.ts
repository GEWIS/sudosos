const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const serverTemplates: readonly RegExp[] = [
  /^pi_[A-Za-z0-9]+$/,
  /^Terminal Payment for transaction "\d+"$/,
  /^Deletion of Invoice$/,
  /^Payout Request$/,
  /^Invoice Transfer$/,
  /^Waived fines$/,
  /^Write off$/,
  /^InactiveAdministrativeCost Transfer$/,
  /^Seller payout: /,
  new RegExp(`^PaymentRequest ${uuid} fulfilled externally by \\d+: `, 'i'),
];

export function isServerTemplate(description: string): boolean {
  const text = description.trim();
  return serverTemplates.some((template) => template.test(text));
}

export function writtenDescription(description: string | null | undefined): string | undefined {
  if (description == null || description.trim() === '') return undefined;
  return isServerTemplate(description) ? undefined : description;
}
