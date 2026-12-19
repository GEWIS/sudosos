export function financialContactEmail(): string {
  return import.meta.env.BACKOFFICE_FINANCIAL_RESPONSIBLE || 'bacpm@gewis.nl';
}
