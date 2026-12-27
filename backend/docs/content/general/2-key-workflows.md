# Key Workflows

This chapter shows how SudoSOS behaves in practice. It does not try to document every endpoint; it explains the flows that keep the system correct.

**After reading this page, you should know** which entities and services are involved when money moves.

## Terminal Payment (Stripe physical payment)

- **Guest card-reader exception.** A visitor without a SudoSOS account can pay by card at a staffed till through the **Terminal Payment** flow. The sale is booked on the POS's dedicated `POINT_OF_SALE` account (`from` and `createdBy` are both that account). When the payment succeeds, the terminal payment creates a transfer from outside SudoSOS to that account for the same amount, so the transaction debit and transfer credit cancel out and the POS balance is unchanged.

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
- The API keys the user created that are not revoked: id, name and creation date.

**Redaction** (`redactOtherUsers` in `user-data-export-service.ts`)
- Every user reference that is not the subject or an `ORGAN`, `POINT_OF_SALE`, `INTEGRATION` or `API_KEY` account becomes `Redacted` with id 0. Unknown ids and user types are redacted too.
- Free text typed by someone else is replaced with `Redacted`: the description of a manual transfer (one not linked to any record), the description of a payment request the subject did not create, the reason of an external payment request fulfilment the subject did not do, invoice `attention` and `description`, seller payout `reference`, and the reference suffix (or full non-standard description) of a seller payout transfer.

**Not included**
- Terminal payments that never got a final transaction, and files the user uploaded (`BaseFile.createdBy`).
- Sales of organs the user is a member of, since those hold other people's purchases.

## Next pages

- **[System Architecture](/general/3-system-architecture)**
- **[External Integrations](/general/4-external-integrations)**
- **[Understanding the Codebase](/general/5-understanding-codebase)**
