// Preloaded by verify only. Leave the SDK's webhook verifier untouched.
const { createRequire } = process.getBuiltinModule('node:module');
const { join } = process.getBuiltinModule('node:path');
const Stripe = createRequire(join(process.cwd(), 'package.json'))('stripe');
if (process.env.NODE_ENV !== 'test' || process.env.STRIPE_PRIVATE_KEY !== 'sk_test_sudosos_verify') {
  throw new Error('Synthetic verification keys required');
}
let sequence = 0;
Stripe.resources.PaymentIntents.prototype.create = async function ({ amount, currency, metadata }) {
  const id = `pi_verify_${++sequence}`;
  return { id, amount, currency, metadata, client_secret: `${id}_secret_verify` };
};
