# Deposits

A deposit is a top-up that a user pays online through Stripe. When Stripe reports that the payment succeeded, the user gets a transfer for the amount.

## What it is

| Status | Meaning |
|---|---|
| `PENDING` | The payment has not been made, or the records do not agree yet. |
| `PROCESSING` | Stripe is handling the payment. |
| `POSTED` | The money is on the balance. |
| `FAILED` | An attempt failed. The user can still try again with the same payment. |
| `CANCELLED` | The payment was cancelled. |

Only `POSTED` means that the money was added. A client must not conclude that from Stripe's own page.

## Rules

### Starting

- A deposit is at least €10 (`MIN_TOPUP`), and the balance cannot go above €150 (`MAX_BALANCE`). Open deposits count towards that maximum: processing and settlement-failed ones at any age, and other unpaid ones only in their first hour.
- Someone in debt may also deposit exactly their debt, from €0.50. Stripe does not accept less.
- A client can send an `Idempotency-Key`. Repeating the request then does not start a second deposit.
- Users only see their own deposits.

### Inactive accounts

- An inactive user can only pay off their exact debt, with a deposit or a [payment request](/topics/payment-requests).
- They can have one open payment at a time. An unpaid one older than an hour does not count. It is cancelled when the next one starts.
- While a [payout request](/topics/payout-requests) of a user waits for a decision, no new payment can start for them.

### When Stripe reports back

- Stripe can report the same payment more than once. It is added once.
- A success after a failed attempt is added.
- If a payment succeeded but cannot be saved, SudoSOS answers with an error, so Stripe reports it again. The audit log gets one entry that ends in `settle_failed`.
- A success after a cancellation is never added, and Stripe is not asked to report it again. Someone has to refund it in Stripe by hand.

### Closing an account

- Closing an account first cancels the open Stripe payment attempts for unpaid deposits and payment requests of the user. The payment request records themselves stay open unless cancelled separately.
- If a deposit succeeds while the account is being deleted, SudoSOS still credits it and logs `stripe_deposit.deleted_recipient` so someone can refund it in Stripe by hand.
- It is refused while a payment is being processed or has been paid but not added yet.

## Why it works this way

- **Exact debt for inactive users:** they cannot buy anything, so nobody should top up their account. They can still settle what they owe.
- **Check when it starts and again when it is saved:** Stripe is called in between, and the balance can change meanwhile.
- **Cancel at Stripe first:** a cancellation cannot be undone, so SudoSOS first checks everything that could refuse the request.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Deposits and Stripe payments | `entity/stripe/` |
| Limits, starting and adding the money | `service/stripe-service.ts` |
| Rules for inactive accounts | `service/payment-start-service.ts` |
| Reports from Stripe | `service/stripe-webhook-service.ts` |
| Cancelling before closing an account | `service/user-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
