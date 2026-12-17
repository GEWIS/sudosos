export function contactAddresses() {
  return {
    financial: import.meta.env.WALLET_FINANCIAL_RESPONSIBLE || 'bacpm@gewis.nl',
    secretary: import.meta.env.WALLET_SECRETARY_EMAIL || 'secretary@gewis.nl',
    privacy: import.meta.env.WALLET_PRIVACY_EMAIL || 'privacy@gewis.nl',
  };
}
