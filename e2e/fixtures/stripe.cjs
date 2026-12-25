// Preloaded by verify only. Leave the SDK's webhook verifier untouched.
const { createRequire } = process.getBuiltinModule('node:module');
const { dirname, join } = process.getBuiltinModule('node:path');
const { existsSync, readFileSync, writeFileSync } = process.getBuiltinModule('node:fs');
const Stripe = createRequire(join(__dirname, '../../backend/package.json'))('stripe');
if (process.env.NODE_ENV !== 'test' || process.env.STRIPE_PRIVATE_KEY !== 'sk_test_sudosos_verify') {
  throw new Error('Synthetic verification keys required');
}
let sequence = 0;
Stripe.resources.PaymentIntents.prototype.create = async function ({ amount, currency, metadata }) {
  const id = `pi_verify_${++sequence}`;
  return { id, amount, currency, metadata, client_secret: `${id}_secret_verify` };
};
const cancelled = new Set();
// Each line of the file is "<id>" for a processing intent, or "<id> <status>".
const arrangedStatus = (id) => {
  const file = process.env.VERIFY_STRIPE_PROCESSING_FILE;
  if (!file || !existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .findLast((candidate) => candidate.split(' ')[0] === id);
  return line && (line.split(' ')[1] ?? 'processing');
};
Stripe.resources.PaymentIntents.prototype.retrieve = async function (id) {
  const status = cancelled.has(id) ? 'canceled' : (arrangedStatus(id) ?? 'requires_payment_method');
  return { id, status, client_secret: `${id}_secret_verify` };
};
Stripe.resources.PaymentIntents.prototype.cancel = async function (id) {
  cancelled.add(id);
  return { id, status: 'canceled' };
};

const READER_ID = 'tmr_verify_1';
const READER_LABEL = 'Bar reader';
const terminalReadersPrototype = Object.getPrototypeOf(
  new Stripe(process.env.STRIPE_PRIVATE_KEY).terminal.readers,
);
const activeTerminalActions = new Map();
const recordTerminalPaymentIntent = (paymentIntentId) => {
  const processingFile = process.env.VERIFY_STRIPE_PROCESSING_FILE;
  if (!processingFile) return;
  writeFileSync(join(dirname(processingFile), 'last-terminal-pi.txt'), paymentIntentId, 'utf8');
};
terminalReadersPrototype.list = async function () {
  return {
    data: [{ id: READER_ID, label: READER_LABEL, last_seen_at: Date.now(), action: null }],
  };
};
terminalReadersPrototype.processPaymentIntent = async function (terminalId, { payment_intent }) {
  const action = {
    type: 'process_payment_intent',
    status: 'in_progress',
    process_payment_intent: { payment_intent },
  };
  activeTerminalActions.set(terminalId, action);
  recordTerminalPaymentIntent(payment_intent);
  return { id: terminalId, label: READER_LABEL, last_seen_at: Date.now(), action };
};
terminalReadersPrototype.cancelAction = async function (terminalId) {
  activeTerminalActions.delete(terminalId);
  return { id: terminalId, label: READER_LABEL, last_seen_at: Date.now(), action: null };
};
