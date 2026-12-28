# Payment requests

A payment request asks for a fixed amount of money to top up one user's balance. Users know it as a payment link: anyone who has the link can pay it online, without signing in.

## What it is

Someone creates a request for a user, with an amount, an expiry date and an optional description. The backend emails the link to that user. When the payment succeeds, the user gets one transfer from outside SudoSOS for that amount.

| Status | Meaning |
|---|---|
| `PENDING` | The request can be paid. |
| `PAID` | The money arrived through Stripe, or an administrator marked the request as paid. |
| `CANCELLED` | Someone cancelled the request, or reopened the closed account it was for. |
| `EXPIRED` | The expiry date passed without a payment. |

The status is not stored. It follows from `paidAt`, `cancelledAt` and `expiresAt`, in that order.

## Rules

### Creating

- Only members, local users, local admins and invoice accounts can get a request, and only while the account is not deleted.
- By default, users can only create requests for themselves. A request for someone else needs permission on all payment requests.
- The amount is at least €0.50, the smallest payment that Stripe accepts. The minimum top-up and the maximum balance do not apply.
- A request cannot be edited. Cancel it and create a new one.
- Users cannot turn the email off. A user without an email address gets no email, and queueing the email can also fail. In either case the response shows `emailSent: false`, so the creator has to share the link. `emailSent: true` means that the email is queued, not that it arrived.
- Do not use a payment request to collect an invoice. Creating the invoice already credited the user, so the payment would credit them twice.

### Paying

- Only a `PENDING` request for a non-deleted account can be started. Deleting an account cancels its open checkouts, leaving the request `PENDING` until it expires, is cancelled, or the account is reopened.
- The link shows the first name and last initial of the user, the amount, the description, the expiry date and the status. Do not put anything private in the description.
- A request has one open checkout at a time. Starting again continues or replaces it. While a payment is being processed, nobody can start another one.
- For an inactive user, the amount must be their exact debt, and no other payment for them may be open. An unpaid checkout older than an hour does not count. This is checked when the request is created and each time a payment starts.
- While a payout request of the user waits for a decision, no payment request can be created or started for them.
- A payment that arrives after the expiry date still counts, and the request becomes `PAID`.

### Closing

- Only a `PENDING` request can be cancelled or marked as paid.
- By default, users can only cancel requests that they created, not one that the treasurer made for them.
- Marking a request as paid is for money that arrived another way, such as a bank transfer. It needs a reason and permission on all payment requests. It credits the user like an online payment does. It is refused for a deleted user.
- Both first cancel the open checkout at Stripe. Both are refused while a payment is being processed.
- Stripe can still report a payment for a request that is already paid or cancelled, or for a deleted user. SudoSOS does not credit it. The audit log gets a `payment_request.settle_refused` entry with the Stripe id, and someone has to refund it in Stripe by hand.

## Why it works this way

- **No sign-in:** the main use is debt of people who often cannot sign in any more, such as alumni. The email with the link is their only way to pay.
- **Fixed amount:** the email names an amount. If SudoSOS calculated it again later, people would pay something else than the email said.
- **Exact debt for inactive users:** an inactive account cannot buy anything, so nobody should top it up. Paying off a debt is the exception.
- **Short name:** anyone can forward a link, so it does not show the full name.
- **Late payments count:** the payer started in time, and the money has arrived.
- **Checkout cancelled first:** otherwise someone could still pay a checkout that they left open.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Request, status and link to Stripe | `entity/payment-request/` |
| Create, cancel, mark as paid, credit the user | `service/payment-request-service.ts` |
| Start a payment, cancel open checkouts | `service/payment-request-checkout-service.ts` |
| Rules for inactive users and waiting payout requests | `service/payment-start-service.ts` |
| Settle a request when Stripe reports success | `service/stripe-webhook-service.ts` |
| Endpoints with a login | `controller/payment-request-controller.ts` |
| Listing a user's payment requests | `controller/user-controller.ts` |
| Endpoints for people with the link | `controller/payment-request-public-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
