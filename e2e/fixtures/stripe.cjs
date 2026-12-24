// Preloaded by verify only. Leave the SDK's webhook verifier untouched.
const { createRequire } = process.getBuiltinModule('node:module');
const { join } = process.getBuiltinModule('node:path');
const Stripe = createRequire(join(__dirname, '../../backend/package.json'))('stripe');
if (process.env.NODE_ENV !== 'test' || process.env.STRIPE_PRIVATE_KEY !== 'sk_test_sudosos_verify') {
  throw new Error('Synthetic verification keys required');
}
let sequence = 0;
Stripe.resources.PaymentIntents.prototype.create = async function ({ amount, currency, metadata }) {
  const id = `pi_verify_${++sequence}`;
  return { id, amount, currency, metadata, client_secret: `${id}_secret_verify` };
};
const { existsSync, readFileSync } = process.getBuiltinModule('node:fs');
const cancelled = new Set();
const processing = (id) => {
  const file = process.env.VERIFY_STRIPE_PROCESSING_FILE;
  return Boolean(file) && existsSync(file) && readFileSync(file, 'utf8').split('\n').includes(id);
};
Stripe.resources.PaymentIntents.prototype.retrieve = async function (id) {
  if (processing(id)) return { id, status: 'processing' };
  return { id, status: cancelled.has(id) ? 'canceled' : 'requires_payment_method' };
};
Stripe.resources.PaymentIntents.prototype.cancel = async function (id) {
  cancelled.add(id);
  return { id, status: 'canceled' };
};
