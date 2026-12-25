import { loadStripe } from '@stripe/stripe-js/pure';
import type { Appearance, Stripe, StripeElementLocale, StripeElements } from '@stripe/stripe-js';
import type { ColorMode } from '@sudosos/ui';

export interface Payment {
  stripe: Stripe;
  elements: StripeElements;
  returnUrl: string;
  amount: number;
}

function paymentAppearance(mode: ColorMode): Appearance {
  const styles = getComputedStyle(document.documentElement);
  const color = (token: string) => styles.getPropertyValue(token).trim();
  return {
    theme: mode === 'dark' ? 'night' : 'stripe',
    variables: {
      colorBackground: color('--surface-card'),
      accordionItemSpacing: '0px',
      colorText: color('--surface-foreground'),
      colorTextSecondary: color('--surface-muted-foreground'),
      colorTextPlaceholder: color('--surface-muted-foreground'),
      colorPrimary: color('--brand-accent-text'),
      colorDanger: color('--status-destructive'),
    },
    rules: {
      '.AccordionItem': {
        backgroundColor: 'transparent',
        border: 'none',
        borderBottom: `1px solid ${color('--surface-border')}`,
        borderRadius: '0',
        boxShadow: 'none',
      },
      '.Input': { backgroundColor: color('--surface-muted'), boxShadow: 'none' },
      '.Input:focus': { outline: `2px solid ${color('--brand-accent-text')}` },
    },
  };
}

export async function openStripe(publicKey: string, language: string): Promise<Stripe> {
  const stripe = await loadStripe(publicKey, { locale: language as StripeElementLocale });
  if (!stripe) throw new Error('Stripe unavailable');
  return stripe;
}

export function createPayment({
  stripe,
  clientSecret,
  colorMode,
  amount,
  returnUrl,
}: {
  stripe: Stripe;
  clientSecret: string;
  colorMode: ColorMode;
  amount: number;
  returnUrl: string;
}): Payment {
  return {
    stripe,
    elements: stripe.elements({ clientSecret, appearance: paymentAppearance(colorMode) }),
    amount,
    returnUrl,
  };
}
