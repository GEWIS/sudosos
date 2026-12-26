# Key Workflows

This chapter shows how SudoSOS behaves in practice. It does not try to document every endpoint; it explains the flows that keep the system correct.

**After reading this page, you should know** which entities and services are involved when money moves.

## Purchase (create a transaction)

**Trigger + actor**
- Member buys items (self-service) or an authorised cashier enters the purchase (staffed borrel mode).

**API surface**
- `POST /transactions` (create)
- `POST /transactions/validate` (validate without creating; used by some clients)
- `GET /transactions` and `GET /transactions/:id` (read)
- `GET /points-of-sale/:id/transactions` and `GET /users/:id/transactions` list sales without products by default; `includeProducts=true` adds the same `subTransactions` as `GET /transactions/:id`. The point of sale list also takes `fromId` to filter on buyer.

**Entities touched**
- `Transaction`, `SubTransaction`, `SubTransactionRow`
- `TransactionIdempotencyKey` when the request carries an `Idempotency-Key`
- product/container/POS revisions referenced by rows and sub-transactions
- `Balance` cache (updated from transaction rows and transfers)

**Critical checks**
- product revisions exist and match the request
- container/POS configuration matches (what is available where)
- debt rules (`canGoIntoDebt` for the buyer)
- the buyer is not an organ or an `INTEGRATION` account and is never one of the sellers (`TransactionService.verifyTransaction`)
- the buyer is not a `POINT_OF_SALE` account, which has no balance. Only a terminal payment books a sale on one. Creating, validating and correcting a transaction answer `400 INVALID_TRANSACTION`
- POS mode and cashier authorisation (`TransactionService.verifyPosAuthorization`)
- POS token restrictions for “lesser” POS tokens (a token carrying `posId` must match the transaction's POS)
- `GET /transactions/:id` allows a point of sale's own `POINT_OF_SALE` account to read a sale of that point of sale; `PUT` and `DELETE` still require the normal relation
- unpairing a point of sale (`POST /points-of-sale/:id/unpair`) keeps the point of sale, removes the API key of its `POINT_OF_SALE` user, cancels QR sessions that are pending or can still be claimed, and closes approved till pairing sessions. Its till token and lesser tokens scoped to it are refused with `401 INVALID_TOKEN`, also over WebSocket; tokens of other points of sale and ordinary user tokens keep working

**Idempotent creates**

`POST /transactions` accepts an optional `Idempotency-Key` header of 1 to 255 visible ASCII characters. An invalid header answers `400 VALIDATION_ERROR`; without the header every request creates a sale as before. The key is scoped to the point of sale of the request, not to the caller, so another authorised person at the same till can repeat it. The same key at another point of sale is unrelated.

A repeat with the same key and the same requested order answers `201` with the current `TransactionResponse` of the first sale. It records no sale and emits no `transaction:created` event. It is checked before the sale is verified again, so it succeeds after the buyer's balance is spent, a buyer or cashier is deactivated, or the catalogue changed. RBAC, request body validation and the POS token check still apply. The order is compared by a SHA-256 fingerprint of `from`, `createdBy`, the point of sale id and revision, each sub-transaction's `to` and container id and revision, each row's product id and revision and amount, and the totals. Property order, sub-transaction and row order, and unknown extra fields do not affect the fingerprint. A sale corrected since is returned as corrected.

A repeat with the same key but another order answers `409 IDEMPOTENCY_KEY_REUSED`. A repeat of the same order whose sale was deleted answers `409 TRANSACTION_DELETED` and records nothing. A refused or rolled-back request does not keep the key.

**POS checkout policy**

`PointOfSaleRevision.useAuthentication` selects the balance checkout mode:

| `useAuthentication` | Mode | Intended checkout | Backend enforcement |
|---|---|---|---|
| `true` | Self-service | The buyer authenticates at the POS (PIN, NFC, EAN or QR) and charges their own balance. An `AuthorizedBuyer` can charge another account with a token bound to that POS. | A self-purchase (`from = createdBy = caller`) passes. A non-self purchase requires a POS-bound token (`posId` equals the POS id) with `createdBy` equal to the caller, or the POS's dedicated `POINT_OF_SALE` account. Otherwise `TransactionService.verifyPosAuthorization` rejects it with `403 POS_REQUIRES_AUTHENTICATION`. |
| `false` | Staffed (borrel mode) | An authorised cashier selects the buyer and rings up the purchase without the buyer authenticating. | A self-purchase (`from = createdBy = caller`) passes. For a non-self purchase, `createdBy`, and the caller when different, must pass `TransactionService.isAuthorizedForPos`: the POS owner, the POS's dedicated `POINT_OF_SALE` account, a member of the owning organ, a holder of one of the POS's `cashierRoles`, a user whose type is bound to one of those roles, or, when those include the default `Seller` role, a member of any non-deleted organ. Otherwise `403 NOT_POS_CASHIER`. The involved users must also be active and have accepted the current terms of service when required (`TransactionService.loadVerifiedUsers`), or the transaction is invalid (`400 INVALID_TRANSACTION`). |

`GET /points-of-sale/{id}/associates` returns the users who may sell for someone else at the POS: eligible members of the owning organ as `ownerMembers` and eligible users authorised through the cashier roles as `cashiers`. Its `owner` is always the owning organ and is not itself a seller.

Pairing a till is separate from buyer sign-in. An unpaired till shows a code; an organ member confirms it in the wallet and the till claims its own `POINT_OF_SALE` token. See [Pairing a till](#pairing-a-till).

- **Guest card-reader exception.** A visitor without a SudoSOS account can pay by card at a staffed till through the **Terminal Payment** flow. The sale is booked on the POS's dedicated `POINT_OF_SALE` account (`from` and `createdBy` are both that account). When the payment succeeds, the terminal payment creates a transfer from outside SudoSOS to that account for the same amount, so the transaction debit and transfer credit cancel out and the POS balance is unchanged.
- **Current enforcement.** `POST /transactions` and `POST /transactions/validate` apply the matrix above (`POST /transactions/validate` only accepts full tokens; lesser `posId` tokens receive `403 LESSER_TOKEN_FORBIDDEN`), and `LOCAL_ADMIN` callers bypass `verifyPosAuthorization`. RBAC still applies first: by default `Buyer` may create `own` transactions and `AuthorizedBuyer` may create `all` transactions. `POST /terminal-payments` requires `create:own:TerminalPayment` (the `Point of Sale` role or an admin), rejects lesser `posId` tokens, and enforces the staffed guest card-reader exception: the POS must have `useAuthentication: false` (`403 POS_REQUIRES_AUTHENTICATION`), `from` must be that POS's own `POINT_OF_SALE` account (`400 UNSUPPORTED_USER_TYPE` or `400 INVALID_TERMINAL_PAYMENT`), and both `createdBy` and the authenticated caller must be authorised cashiers for that POS or `LOCAL_ADMIN` (`403 NOT_POS_CASHIER`).

**Who receives the money**
- Revenue is split by `SubTransaction`: the **container owner is the seller** for that part of the purchase.
  The POS owner and product creator are not used to decide who is paid.

**Listing and correcting purchases**
- `GET /transactions` computes each row's `value` from the sub-transaction rows that survive the filters. With a seller (`toId`) or product filter it is that seller's or product's share, not the full purchase total.
- `PATCH /transactions/:id` corrects in place without changing the id or `createdAt`. It re-verifies every container and product against the stored point of sale revision and prices rows at their original revisions. A purchase with a row on an invoice or in a seller payout cannot be changed or deleted.

**Side effects**
- receipts/notifications may be sent by subscribers after persistence

```mermaid
flowchart TD
  Client[Frontend] -->|POST_/transactions| Controller[TransactionController]
  Controller --> Service[TransactionService]
  Service -->|DB_transaction| Persist[Create_entities]
  Persist --> Cache[Balance_cache_updated]
  Persist --> Response[Transaction_response]
  Response --> Client
```

## Pairing a till

A till without a token starts a pairing session with `POST /authentication/till-pairing/sessions`. The response holds the session ID, a device secret and a six-character code. The till shows the code, and `pairUrl` as a QR code. The code is not in `pairUrl`, so a forwarded link alone pairs nothing.

The signed-in user picks the point of sale and confirms the code at `POST /authentication/till-pairing/confirm`. A user who owns the point of sale or is a member of its owning organ may confirm it; admins may confirm any. Approval extends the session by ten minutes and records `point_of_sale.pair` in the audit log.

The till collects its `POINT_OF_SALE` token at `POST /authentication/till-pairing/sessions/:sessionId/claim` with the device secret. The user's token never reaches the till. A wrong code counts toward five attempts; the fifth closes the session. After approval the till may claim its token again with the same secret. Unpairing or deleting the point of sale closes approved sessions.

## Invoice

**Trigger + actor**
- Finance/admin groups eligible purchase rows into an invoice. Conceptually this is a **top-up** paid via bank transfer.

**API surface**
- `GET /invoices/eligible-transactions` (discover what can be invoiced; the list is paged, so a client must fetch all pages before totalling an invoice)
- `POST /invoices` (create)
- `GET /invoices/:id` and `GET /invoices` (read)
- `POST /invoices/preview` (stateless draft PDF or HTML)
- `GET /invoices/:id/pdfs` (list stored PDF versions, newest first)
- `GET /invoices/:id/pdfs/:pdfId/download` (download one stored PDF version)
- `GET /invoices/:id/pdf/download` (download the current PDF)
- `PATCH /invoices/:id` (addressing updates and forward state changes `CREATED` -> `SENT` -> `PAID`; it cannot delete)
- `DELETE /invoices/:id` (delete/cancel invoice; needs `delete:all:Invoice`)

A `CREATED` invoice is rendered live and never stored. Sending, changing or deleting an invoice stores a PDF. Stored PDFs are never overwritten.

**Entities touched**
- `Invoice` (and invoice entries)
- `SubTransactionRow` links to invoices (to prevent double invoicing)
- an invoice transfer (void → user) that increases the user balance

**Critical checks**
- which rows are eligible (and for which user)
- linking/unlinking rows is consistent (no row belongs to multiple invoices)
- states only move forward; a `PAID` or `DELETED` invoice cannot be updated
- details printed on an invoice can be corrected until it is `PAID`; the audit log records the change and the invoice gets a new PDF version
- a `PAID` invoice, or one whose recipient is soft-deleted, cannot be deleted (`DELETE` answers 409)

**VAT note**
- VAT does not live on the invoice transfer. VAT is recorded via the underlying transactions and is reflected in seller-side settlement (seller payouts).

## Deposit (Stripe top-up)

**Trigger + actor**
- Member tops up their balance via Stripe.

**API surface**
- `POST /stripe/deposits` requires `amount` in safe integer minor units, with the server currency and precision. A 400 includes `code` (`AMOUNT_TOO_LOW` or `AMOUNT_TOO_HIGH`) and `message`. The minimum allows exact debt repayment, except for a debt under €0.50, which Stripe cannot charge. The balance cap still applies. A 409 `USER_INACTIVE` means that the account may not start this payment now (see the checks below).
- `GET /stripe/deposits/{depositId}` uses the deposit `id` from creation. It requires `get:own:Transfer:*` and returns 404 for unknown or other recipients' deposits, including for admins.
- Only `POSTED` returns a `transferId`: success must agree with a linked credit from outside SudoSOS to the recipient for the exact amount. Missing or conflicting evidence stays `PENDING`. Explicit processing, failure and cancellation return `PROCESSING`, `FAILED` and `CANCELLED`. A failure only ends one attempt: Stripe can still complete or cancel the same payment intent, for example when the member tries another card, and that outcome replaces `FAILED`. A success after a failure is credited.
- `POST /stripe/webhook` (Stripe notifies the backend about payment intent updates)
- `GET /stripe/public` (frontend fetches Stripe public key and return URL)

**Entities touched**
- Stripe payment intent records (backend-owned representation)
- a top-up transfer (void → user) that credits the user when the payment succeeds
- balance cache (derived from transfers)

**Critical checks**
- webhook event authenticity (signature verification)
- inactive accounts: an inactive account can only pay off its exact debt, by top-up or payment link, and never adds money. `PaymentStartService.assertMayStart` checks this with the user locked, before the payment intent is created and again when it is saved. It answers 409 `USER_INACTIVE` for any other amount, at a balance of €0.00 or more, and while another deposit or payment-link intent of the account is open. Repeating a start with the same `Idempotency-Key`, or resuming the same payment link, does not count as another payment. An unpaid checkout of more than an hour old does not count either: it is cancelled at Stripe before the next payment starts
- waiting payout requests: no deposit or payment link can start for an account with a payout request in state `CREATED`, active or not. A deposit answers 409 `PAYOUT_REQUEST_OPEN`. A payment link answers 409 `USER_INACTIVE`, so it does not reveal the payout request to whoever has the link. Repeating or resuming a start that can still be paid is refused too
- event routing: only accept events intended for this service
- idempotency: the same Stripe event may be delivered multiple times
- a success that cannot be booked: the credit and the `SUCCEEDED` status roll back together, the webhook answers 500 and Stripe delivers the event again. `StripePaymentIntent.settlementFailedAt` holds the first failure until a delivery books the payment, and the audit log gets one `stripe_deposit.settle_failed`, `terminal_payment.settle_failed` or `payment_request.settle_failed` with the Stripe id. A success after a stored cancellation is recorded the same way, but it answers 204 and is never booked, so it needs a manual refund in Stripe
- account closure: `UserService.resolveOpenDeposits` cancels the recipient's unpaid deposits and payment-link intents at Stripe before the transaction that deletes them opens; `UserService.closeUser` then refuses any deposit or payment-link intent that is still open, such as one started since. A processing or paid deposit or payment-link intent blocks `DELETE /users/{id}` and `POST /write-offs` with 409 `DEPOSIT_PENDING`. `POST /write-offs` checks the account, its balance and the high VAT group first, so a write-off refused for one of those cancels no deposits or intents. A deposit payment that still races the deletion is credited and logged as `stripe_deposit.deleted_recipient` for a refund; a payment-link payment that races the deletion is not credited (see payment requests).

## Terminal Payment (Stripe physical payment)
**Trigger +actor**
- A customer wants to perform an (anonymous) transaction and pay for it directly by card at a staffed till (the guest card-reader exception in the purchase checkout policy).

**API surface**
- `POST /terminal-payments` (create transaction to be paid, booked on the POS's own `POINT_OF_SALE` account as payer)
- `POST /terminal-payments/{id}/start` (assign terminal payment to Stripe Terminal Reader and start physical transaction)
- `GET /terminal-payments/terminals` (get all Stripe Terminal Readers)

**Entities touched**
- `TerminalPayment`
- Everything from `Purchase (create a transaction)`
- Everything from `Deposit (Stripe top-up)`

**Critical checks**
- Amount is fixed at creation. When transaction needs to be edited, a new TerminalPayment must be created.
- Terminal payments are only allowed at a staffed point of sale (`useAuthentication: false`). The payer (`from`) must be the point of sale's own dedicated `POINT_OF_SALE` account, and the transaction creator and authenticated caller must be authorised for that point of sale.
- A guest payment booked on the POS's own `POINT_OF_SALE` account is balance-neutral: the transaction debits that account and its transfer credits the same amount.
- Once the card is charged, the sale is always booked: deleting the point of sale, a container or a product, or deactivating a user, after the payment started does not block the settlement.
- A Stripe Terminal reader can process only one TerminalPayment at a time. A start claims the reader in the database before asking Stripe, so a second start while another start is in flight or the reader is in use answers 409 `TERMINAL_UNAVAILABLE`.
- Cancelling answers 409 `TERMINAL_PAYMENT_NOT_CANCELLABLE` also when the card was or is being charged, and the client loads the TerminalPayment to see its state.
- The point of sale's account keeps `own` access to a TerminalPayment after it is cancelled, also when a cashier created it. Cancelling removes the temporary transaction, so the account is stored in `TerminalPayment.from`.
- A failed reader action (`terminal.reader.action_failed`) takes a TerminalPayment off its reader. A decline (`card_declined`, `expired_card` or `processing_error`) makes it `declined`: it keeps its temporary transaction and its payment intent, so the cashier sends it to a reader again or cancels it. A late `payment_intent.succeeded` still pays it. A lost connection or an unknown failure code leaves it `processing` for the cashier to cancel. A customer cancel on the reader makes it `cancelled` and also cancels the intent at Stripe. `payment_intent.payment_failed` alone does not change it: a soft decline (PIN required) fails the intent while the reader continues.

**Simplified flow**
1. Temporary transaction is created (as if you are creating an actual transaction).
2. Balance is topped up with the amount to be paid for that transaction.
3. Temporary transaction is transformed into an actual transaction. Temporary transaction is removed.

## Payment request (shareable payment link)

**Trigger + actor**
- Treasurer (or a user for themself) creates a fixed-amount top-up request with an expiry. The recipient opens a share link (no login), pays via Stripe, and the money is credited to the linked user's balance.

**API surface**
- `POST /payment-requests` (create and email the link to the beneficiary; admin can create for anyone, regular users only for themselves)
- `GET /payment-requests` (admin only: list all)
- `GET /users/:id/payment-requests` (admin for any user, regular users only for themselves)
- `GET /payment-requests/:id` (read a single request; admin sees all, user sees own)
- `POST /payment-requests/:id/cancel` (cancel a PENDING request; admin can cancel any, regular users can only cancel requests they created themselves)
- `POST /payment-requests/:id/start` (authenticated: start a Stripe session)
- `POST /payment-requests/:id/mark-fulfilled` (admin escape hatch for out-of-band payment)
- `GET /public/payment-requests/:id` (unauthenticated: fetch a trimmed view via share link; the beneficiary is shown as first name and initial, e.g. `John D.`, also in the Stripe description)
- `POST /public/payment-requests/:id/start` (unauthenticated: start a Stripe session via share link)

**Entities touched**
- `PaymentRequest` (UUID pk, immutable amount, derived status)
- `PaymentRequestAttempt` (join table) links a `PaymentRequest` to each `StripePaymentIntent` it spawned — one request can have many intents (retries)
- Each credit records its source in `Transfer.paymentRequest`. A request is credited once. Requests closed before this rule may have two credits: one from an external fulfilment and one from a later Stripe payment. Older Stripe-backed requests may also have a `StripeDeposit`; their credits count in the payment-request category.

**Lifecycle (derived status)**
- `PENDING` → `PAID` when a linked Stripe intent succeeds.
- `PENDING` → `CANCELLED` when an authorized user cancels.
- `PENDING` → `EXPIRED` when `expiresAt` passes without payment.
- Status is derived from `paidAt` / `cancelledAt` / `expiresAt`; precedence is `PAID` > `CANCELLED` > `EXPIRED` > `PENDING`.

**Critical checks**
- amount is fixed at creation — a corrected amount means cancelling and creating a fresh request
- the amount must be at least 0.50 euro, the smallest charge Stripe accepts, and in the system currency and precision (`400 INVALID_AMOUNT`)
- a request for an inactive user must be for their exact debt, when it is created and each time its payment starts. A link that no longer matches the debt answers `409 USER_INACTIVE`, and so does every link while a payout request of the beneficiary waits. The deposit checks above have the full rule. Marking a request fulfilled does not start a payment, so it is not limited
- a request of a deleted user cannot be marked fulfilled (`409 USER_DELETED`), because that would credit a closed account
- the email is mandatory, so notification preferences cannot turn it off. It links to `/pay/{id}` on the frontend. A beneficiary without an email address, or a failed email, does not undo the request: the response then has `emailSent: false` and the creator shares the link
- `startPayment` rejects non-`PENDING` requests. Starting again returns the checkout that is still open, on any device, so a request has one payable intent; while a payment is processing it answers `409 PAYMENT_IN_PROGRESS`.
- cancelling and marking fulfilled first cancel every open Stripe intent of the request, so an abandoned checkout cannot be paid later. While a payment is processing they answer `409 PAYMENT_IN_PROGRESS` and change nothing
- once a Stripe payment settles the request, its other open checkouts are cancelled at Stripe
- a Stripe payment that succeeds after the request was paid or cancelled, or after its beneficiary was deleted, is not credited. It is logged as `payment_request.settle.already_closed` or, when the beneficiary is deleted, `payment_request.settle.deleted_beneficiary`, and recorded in the audit log as `payment_request.settle_refused`, both with the Stripe id, and needs a manual refund in Stripe
- expired-but-settled requests are credited and become `PAID` (the money arrived, the clock is secondary)

**Invoices vs. payment requests**
- Invoices create their own credit transfer on behalf of the user (a "paper-trail top-up").
- Payment requests do not pre-create a credit transfer, and no `StripeDeposit` is involved. The succeeded Stripe intent settles the request: `PaymentRequestService.settlePaidStripeIntent` creates the credit transfer and marks the request `PAID`. A future "invoice via payment link" flow will compose by leaving the settlement to the payment request.

## Payout request (withdraw balance)

**Trigger + actor**
- Member requests a payout of their full balance; admin approves and processes it. Nobody chooses an amount.

**API surface**
- `POST /payout-requests` (create request)
- `POST /payout-requests/:id/approve` (treasurer approves the request, with the `amount` they saw)
- `POST /payout-requests/:id/deny` (treasurer denies the request)
- `POST /payout-requests/:id/cancel` (requester cancels their own request)
- `GET /payout-requests` (admin only: list all)
- `GET /users/:id/payout-requests` (admin for any user, others only for themselves with an `own` grant)
- `GET /payout-requests/:id` (read a single request; admin sees all, user sees own)
- `GET /payout-requests/:id/pdf/download` (download the PDF of an approved request)

The default `User` role grants `get`, `create` and `update` on `PayoutRequest` with relation `own`. With these, members can create, read and cancel their own request and download its PDF. The full list, approving, denying and creating a request for someone else need relation `all`. A login at a point of sale cannot use any of these endpoints. Organs and invoice accounts have the `User` role too, but their own request is refused (see the checks below).

**Entities touched**
- `PayoutRequest` and `PayoutRequestStatus` records
- payout transfers (user → void) that move money out of the user account
- `User.active` of the requester
- unpaid `StripeDeposit` and payment request intents of the requester, which are cancelled at Stripe

**Someone who does not accept the terms**
- Someone who has not accepted the current terms of service can still get their money back. For themselves, they can use `POST /payout-requests`, `GET /users/:id/payout-requests`, `GET /payout-requests/:id`, `POST /payout-requests/:id/cancel` and `GET /balances`. Anything for or of someone else answers 403 `TOS_NOT_ACCEPTED`, also with an `all` grant and also for an id that does not exist. The PDF, the full list, approving and denying stay closed.
- With `closeAccount: true` in `POST /payout-requests`, approving the request also closes the account. This is only for your own account and only while you have not accepted the current terms, otherwise 400 `CLOSE_ACCOUNT_NOT_ALLOWED`. The service reads this from the database, because a token can be out of date.
- While a request with `closeAccount` waits, `POST /users/accept-tos` answers 409 `PAYOUT_REQUEST_OPEN`. Cancel the request first. A request without `closeAccount` does not block it.
- Approving a request with `closeAccount` first checks the request and the amount, then cancels unpaid deposits and payment links at Stripe, outside the transaction. If one is processing or paid but not credited yet, the answer is 409 `DEPOSIT_PENDING` and nothing changes. The transaction locks the user, checks again, saves `APPROVED`, makes the transfer, closes the account with `UserService.closeUser` and writes a `user.delete` audit entry. Closing the account before `APPROVED` is saved would cancel the request itself.
- After that the requester cannot sign in anymore and their tokens are refused. The approved request, its PDF and the data export of the user stay available to administrators.
- Denying or cancelling closes nothing and restores the account like any other request.

**The account while a request waits**
- Creating a request makes the requester inactive in the same transaction, so they cannot buy. Only `active` changes; `canGoIntoDebt` and the NFC card stay as they are. `PayoutRequest.requesterWasActive` stores whether the account was active.
- Nothing makes the account active before the request is handled. A GEWIS Web sign-in, the GEWISDB sync and the LDAP sync still update the other fields (`UserService.updateAndActivate`). `PATCH /users/:id` with `active: true` answers 409 `PAYOUT_REQUEST_OPEN`.
- Denying or cancelling makes the account active again, but only if it was active before the request. If the membership ended or the account expired in the meantime, the nightly job makes it inactive again and sends its usual email.
- After an approval the account stays inactive, unless the request also closed it. A current member becomes active at the next GEWIS Web sign-in or GEWISDB sync. A local user stays inactive until an administrator changes that.

**Critical checks**
- the bank account number is a valid IBAN from any country supported by `validator`'s `isIBAN`, including its check digits
- the bank account name is not blank and at most 255 characters
- creating a request checks in this order: `USER_NOT_FOUND`, `INVALID_USER_TYPE`, `CLOSE_ACCOUNT_NOT_ALLOWED`, `OPEN_REQUEST_EXISTS`, `INSUFFICIENT_BALANCE`, `DEPOSIT_PENDING`
- the requester is a member or local user, otherwise 400 `INVALID_USER_TYPE`. An inactive local admin cannot sign in, so a request would lock them out. Organs are paid out through seller payouts and invoice accounts are settled with invoices.
- no open top-ups: unpaid deposits and payment links of the requester are cancelled at Stripe. If one is processing or paid but not credited yet, the answer is 409 `DEPOSIT_PENDING` and the account stays active. A cancellation cannot be undone, so the order is: check the user type, the waiting request and the balance; cancel at Stripe, outside the transaction; lock the user and check everything again, also for a payment that started in between.
- a new request is refused while one is waiting for a decision, whoever creates it; a second one answers 409 `OPEN_REQUEST_EXISTS`. After an approval, denial or cancellation a new one is allowed.
- the balance is above zero at request time and at approval time, otherwise 409 `INSUFFICIENT_BALANCE`
- an approval pays out the exact balance at that moment, read with the user locked, so the balance is zero afterwards. If it is not the `amount` that the treasurer sent, the answer is 409 `AMOUNT_CHANGED` and nothing changes. The order of the checks is: `INVALID_STATE_TRANSITION`, `USER_DELETED`, `INSUFFICIENT_BALANCE`, `AMOUNT_CHANGED`, and for a request with `closeAccount` then `DEPOSIT_PENDING`.
- `amount` in every response is the current balance while the request waits, also when that is zero or negative. Approving, denying or cancelling stores the balance of that moment, and later changes of the balance no longer count.
- only admins can move a request to non-cancel states
- only the requesting user can cancel their own request
- only an `APPROVED` request has a PDF, because the PDF states that the money was paid out; any other state answers `409`
- account closure: `UserService.closeUser` cancels the open requests of a user it deletes, in the same transaction, and the account stays inactive. Approving a request of a deleted user answers 409 `USER_DELETED`, also when a late deposit credited the account. Denying it is still possible.
- every status in `GET /payout-requests/:id` names who set it in `changedBy`. It is absent when a sync deleted the requester, or for older statuses that are not in the audit log.

**Emails**
- The requester gets a `PayoutRequestApproved` or `PayoutRequestDenied` email, also when their account is inactive. Both are mandatory, so notification preferences cannot turn them off. Creating or cancelling a request sends no email.
- The approval email says that the treasurer makes the bank transfer by hand. SudoSOS does not know whether that transfer was made, so the email never says that the money was sent. When the approval closed the account, the email says that too.
- The denial email gives the address in `FINANCIAL_RESPONSIBLE` for questions. Without that setting it names the treasurer without an address.
- The email is sent after the commit. A failed email, or a requester without an email address, does not undo the approval or denial.

## Fine round (debt warnings and fines)

**Trigger + actor**
- An admin with the `create` and `notify` permissions on `Fine` runs a fine round from the dashboard (Financial → Debtors), usually once a week. The debtor overview lists all users in debt. The "Start fine round" button opens a stepper for the dates, the users to fine, the users to warn and a confirmation.

**Flow**
- The admin picks a **measurement date** (usually now) and the **previous measurement date** (defaults to when the last `FineHandoutEvent` was created).
- `A`: users at or below -5 EUR on the measurement date (`GET /fines/eligible` with one reference date).
- `F`: users at or below -5 EUR on both dates (`GET /fines/eligible` with the previous measurement date first, then the measurement date). These users are fined.
- `GET /fines/eligible` covers `MEMBER` and `LOCAL_USER` accounts, unless `userTypes` says otherwise. It includes inactive accounts; `active=true` leaves them out.
- `GET /fines/eligible` is paged. Fetch all pages of both lists before handing out fines, otherwise the later users are skipped.
- `W = A \ F`: users in debt now, but not at the previous measurement. These users only get a warning.
- The dashboard first calls `POST /fines/handouts` for `F` with the previous measurement date as `referenceDate`, then `POST /fines/notify` for `W` with the measurement date. If the handout fails, no warnings are sent.
- The handout is called even when `F` is empty. The empty `FineHandoutEvent` is still created, so the next round's previous measurement date defaults to this round and not an older one.

**Emails**
- Users in `F` get one `UserGotFined` email. It also says they will be fined again if they are still in debt at the next measurement.
- Users in `W` get one `UserWillGetFined` email.
- Nobody gets both emails in the same round.

**Entities touched**
- `FineHandoutEvent`, `Fine`, `UserFineGroup`
- fine transfers (user → void)
- waiver transfers (void → user), possibly several per `UserFineGroup`

**Critical checks**
- the fine amount is based on the balance on the first reference date (the previous measurement date), capped at 5 EUR
- `POST /fines/handouts` locks the listed users and checks again that they are at or below -5 EUR, both now and on the `referenceDate`. Users who paid after the review are skipped: they get no `Fine` and no email, and the audit entry does not list them.
- a round covers the time from its `referenceDate` until now. If another round was handed out in that time, `POST /fines/handouts` returns `409` with code `FINES_ALREADY_HANDED_OUT`, so a double submit or a second admin cannot fine everyone twice. Delete the earlier round to run it again.

**Fine reports and waivers**
- `GET /fines/report` previews a date range. `POST /fines/reports` stores it; `GET /fines/reports` lists stored reports, `GET /fines/reports/:id` reads one, `GET /fines/reports/:id/pdf` returns the current PDF, `GET /fines/reports/:id/pdfs` lists stored PDF versions newest first and `GET /fines/reports/:id/pdfs/:pdfId/download` returns one. There is no `/fines/report/pdf`.
- A stored report is numbered `SDS-FR-####`; its period, totals, `count`, `handedOut`, `waivedCount`, `waived` and VAT percentage are frozen when it is stored. `waivedCount` counts fine groups with a waiver in the period. The VAT percentage comes from the `highVatGroupId` server setting; the preview uses the current setting. The preview and storing a report answer `409 VAT_GROUP_NOT_CONFIGURED` when that setting has no valid VAT group.
- `PATCH /fines/reports/:id` (permission `update` on `Fine`) corrects only the `reference`, which adds a PDF version; an unchanged reference writes nothing. A wrong period is corrected by deleting the report and storing a new one, which gets a new number.
- `DELETE /fines/reports/:id` (permission `delete` on `Fine`) cancels the report: it stays visible with `cancelledAt`, keeps its PDFs and gets a PDF version with a CANCELLED watermark. No transfer is made. Its period is free, and its fines, fine handouts and waivers are unreported again. A cancelled report is final: changing or deleting it again answers `409 FINE_REPORT_CANCELLED`, and its number is not used again. The audit entries are `fine_report.create`, `fine_report.update` (the reference before and after) and `fine_report.delete` (period, reference and totals).
- The report period may not overlap a report that is not cancelled or lie in the future (`409 OVERLAPPING_REPORT` / `400 INVALID_DATE_RANGE`).
- Waiving fines targets an amount. Target above the current waived sum adds one new waiver transfer for the difference and keeps earlier ones. Target equal to the sum changes no transfers (and clears `currentFines` when it equals the fine total). Lowering removes unreported waiver transfers; lowering below the sum covered by a stored report that is not cancelled is `409 REPORTED_WAIVER`. Reported waivers stay on the group.
- A fine or fine handout in a stored report that is not cancelled cannot be deleted (`409 REPORTED_FINE` / `REPORTED_FINE_HANDOUT`). Deleting a fine or fine handout is also refused with `409 REPORTED_WAIVER` when a waiver in such a report would become higher than the fines that are left.
- Storing a report, deleting a fine or fine handout, changing a waiver and `POST /fines/handouts` lock the `highVatGroupId` setting in the same transaction, so a report never misses fines from a handout that is still running.

## Inactive administrative costs (yearly charge on idle accounts)

**Trigger + actor**
- An admin with the `notify` and `create` permissions on `InactiveAdministrativeCost` warns and charges members and local users that stopped using their account, usually once a year.

**Flow**
- Activity is the user's newest purchase or transfer. The transfer of an `InactiveAdministrativeCost` does not count.
- **Warn:** `GET /inactive-administrative-costs/eligible-users?notification=true` lists users without activity for 2 years or more that were not warned since. `POST /inactive-administrative-costs/notify` emails them and stores the date in `User.inactiveNotificationSentAt`. A user whose email cannot be sent or queued does not count as warned, and stays in the list.
- **Charge:** `GET /inactive-administrative-costs/eligible-users` lists users without activity for 3 years or more that were warned at least a year ago and not charged in the last year. `POST /inactive-administrative-costs/handout` charges and emails them.
- After the first charge, the user is charged every year until the balance is 0 EUR, without a new warning.
- New activity starts the cycle over: the user is warned again before the next charge.
- Both emails say how to avoid the costs. An active user can buy something or top up. An inactive account can do neither, so its email says to ask the treasurer for a payout.

**Entities touched**
- `InactiveAdministrativeCost`, `User`
- the charge's transfer (user → void)

**Critical checks**
- the amount is the `administrativeCostValue` server setting, capped at the balance; users without a positive balance are never warned or charged. `GET /inactive-administrative-costs/eligible-users` returns the setting as `administrativeCostValue`, and the balance, last activity and capped fee (`chargeAmount`) of each user, so the admin sees what will be charged
- both `POST` endpoints check eligibility again with the users locked, and skip users that are not eligible, so a second run charges nobody twice
- `POST /inactive-administrative-costs` charges one user by hand: it skips the inactivity and warning checks, but refuses a user without a positive balance with `409 INSUFFICIENT_BALANCE`

## Inactive administrative cost reports

**Inactive administrative cost reports (stored snapshots)**
- `GET /inactive-administrative-costs/report` is a live preview over a date range. `POST /inactive-administrative-costs/reports` stores it; `GET /inactive-administrative-costs/reports` lists stored reports, `GET /inactive-administrative-costs/reports/:id` reads one, `GET /inactive-administrative-costs/reports/:id/pdf` returns the current PDF, `GET /inactive-administrative-costs/reports/:id/pdfs` lists stored PDF versions newest first and `GET /inactive-administrative-costs/reports/:id/pdfs/:pdfId/download` returns one. There is no `/inactive-administrative-costs/report/pdf`.
- A stored report is numbered `SDS-IC-####`; its period, totals, count and VAT percentage are frozen when it is stored. The preview and stored report take the VAT percentage from the `highVatGroupId` server setting; creating a stored report stores the setting current at that time, and issuing its PDF never recalculates it.
- The total is split over the period with that percentage (`splitVat`), not per unit like purchases.
- The report period may not overlap a report that is not cancelled or lie in the future (`409 OVERLAPPING_REPORT` / `400 INVALID_DATE_RANGE`).
- The preview and creating a report answer `409 VAT_GROUP_NOT_CONFIGURED` when `highVatGroupId` does not point to a VAT group.
- Costs whose transfer falls in the period of a stored report that is not cancelled are reported. Deleting a reported cost is refused (`409 REPORTED_COST`).
- `PATCH /inactive-administrative-costs/reports/:id` (permission `update` on `InactiveAdministrativeCost`) corrects only the `reference`, which adds a PDF version; an unchanged reference writes nothing. A wrong period is corrected by deleting the report and storing a new one, which gets a new number.
- `DELETE /inactive-administrative-costs/reports/:id` (permission `delete` on `InactiveAdministrativeCost`) cancels the report: it stays visible with `cancelledAt`, keeps its PDFs and gets a PDF version with a CANCELLED watermark. No transfer is made. Its period is free, and its costs are unreported again and can be deleted. A cancelled report is final: changing or deleting it again answers `409 COST_REPORT_CANCELLED`, and its number is not used again.
- Creating or cancelling a report, and charging or deleting an inactive administrative cost, lock the `highVatGroupId` setting in the same transaction. The audit entries of a report are `inactive_administrative_cost_report.create`, `inactive_administrative_cost_report.update` (the reference before and after) and `inactive_administrative_cost_report.delete` (period, reference and totals).

## Personal data export (GDPR access request)

**Trigger + actor**
- A member or local user asks for all data SudoSOS holds about them (GDPR Art. 15 and 20). They download it themselves, or an admin downloads it for them.

**API surface**
- `GET /users/:id/export` returns a `UserDataExportResponse`. The RBAC resource is `UserDataExport`, separate from `User`, so a role that may read other users (such as sellers) cannot export them.
- The `User` role may export its own data. The admin role may export anyone.
- Only `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN` users can be exported (`DataExportUserTypes`). Other types return 400. Deleted users can still be exported by an admin.

**What is included**
- Profile, authenticator status (never secrets), roles, organ memberships, settings, notification preferences and terms of service history.
- Current balance, purchases, transfers, online deposits (also ones that never completed), payout requests, payment requests for and by the user, Wrapped, and the log of notifications sent.
- Transactions the user rang up for someone else, and sales credited to the user as container owner. These only hold id, date, point of sale and total, without buyer or products.
- Audit log entries the user performed, without `changes`.

**Redaction** (`redactOtherUsers` in `user-data-export-service.ts`)
- Every user reference that is not the subject or an `ORGAN`, `POINT_OF_SALE` or `INTEGRATION` account becomes `Redacted` with id 0. Unknown ids and user types are redacted too.
- Free text typed by someone else is replaced with `Redacted`: the description of a manual transfer (one not linked to any record), the description of a payment request the subject did not create, the reason of an external payment request fulfilment the subject did not do, invoice `attention` and `description`, seller payout `reference`, and the reference suffix (or full non-standard description) of a seller payout transfer.

**Not included**
- Terminal payments that never got a final transaction, and files the user uploaded (`BaseFile.createdBy`).
- Sales of organs the user is a member of, since those hold other people's purchases.

## Next pages

- **[System Architecture](/general/3-system-architecture)**
- **[External Integrations](/general/4-external-integrations)**
- **[Understanding the Codebase](/general/5-understanding-codebase)**
