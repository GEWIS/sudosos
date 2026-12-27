# Core Concepts

This chapter defines the domain language used throughout SudoSOS. It is intentionally implementation-light, so non-developers can reason about the flows too.

**After reading this page, you should know** what “transaction”, “transfer”, “balance”, “invoice”, and “revision” mean in SudoSOS.

## Accounts and user types

Most “actors” in SudoSOS are represented as a `User`, but with different `UserType` values (members, organs, local admins, integration accounts, etc.).

In practice, this means:
- the buyer of a transaction is a `User`
- the seller of a sub-transaction is a `User` (often an organ)
- invoice recipients are `User`s as well (including dedicated invoice users)

## Money representation (Dinero)

Amounts are handled as integers via Dinero (no floating-point money). When you see fields like `amountInclVat` or `priceInclVat`, they are integer amounts including VAT.

VAT is explicit. A `ProductRevision` carries a VAT group, and transaction rows reference the product revision that was current when the purchase was made.

VAT is rounded to whole cents **per unit** and then multiplied by the quantity, not “per transaction” (see `splitVat` in `src/helpers/vat.ts` and `ReportService.addSelectTotals`). Invoices, seller payouts, sales reports and transaction PDFs all use this, so their amounts agree. The fine report and the inactive administrative cost report split the total of the period instead. Do not change either rule: it would change the amounts of documents that are already issued.

## Transactions (purchases)

A **transaction** is a purchase event.

The important structure is:

- **Transaction**: one buyer (`fromId`), created by a user (`createdById`), at a point of sale.
- **SubTransaction**: the part of the purchase sold by a single seller (`toId`) from a single container.
  **The container owner is the seller**. This is who receives the money for the rows in that sub-transaction.
  The transaction total is split by sub-transactions, so the sub-transaction structure defines how spent money is divided.
- **SubTransactionRow**: one product line. It references a **product revision**, not just a product id.

Why this structure exists:
- one purchase can involve multiple sellers (e.g. bar + committee snacks)
- containers control what is offered at a point of sale, and **who receives the revenue**
  (not the creator of the product, and not the owner of the point of sale)
- revisions ensure historical correctness (prices and availability should not change retroactively)

## Transfers (non-purchase money movement)

A **transfer** is money movement that is not a product purchase. Examples:
- deposits/top-ups (e.g. Stripe)
- payouts
- invoices and invoice payments
- fines and write-offs

Transfers can be **between two users**, but many transfers use a “void” side (represented as a missing `fromId`/`toId`, or a special system id).

- **Void → user**: money enters a user’s SudoSOS balance (e.g. top-ups, invoice transfers, write-offs, waived fines).
- **User → void**: money leaves a user’s SudoSOS balance (e.g. payouts, fines).

In day-to-day language we usually call:
- **Void → user** transfers a **top-up**.
- **User → void** transfers a **payout**.

  (A fine is effectively a payout in this sense: it is money leaving the user’s balance, even though it is not user-initiated.)

If you need to move money without a product row, you will almost always end up in the transfer model.

A manual transfer that turns out to be wrong is **reversed**, not removed. `DELETE /transfers/{id}` keeps it and adds a transfer of the same amount in the opposite direction, dated now. `reversesId` on the reversal and `reversedById` on the original link the two. The user's balance is restored, balances on earlier dates do not change, and both lines stay visible in the history. A reversal has no PDF. Reversing a transfer twice, reversing a reversal, or reversing a transfer of a deleted user answers 409. Transfers that belong to another record, such as an invoice, a fine or a seller payout, are undone through that record.

## Balance (computed from the ledger)

A user's balance is not stored. `BalanceService` computes it from:
- transaction rows (purchases and sales)
- transfers (topups/payout money movement)

The `balance_period` table keeps this fast. It holds each user's net change per closed day and per closed month. A read adds events from open days and backdated rows that the nightly job has yet to count. Reads never write.

The job records the highest included ids for `sub_transaction_row` and `transfer` in `balance_period_state`. MariaDB assigns ids before commit, so a lower id can commit later. If a new row is locked, the job keeps the previous cutoff for that table. Reads keep counting those rows directly from the ledger until a later refresh includes them.

Changes to existing events cannot be detected on read. The service that makes the change must call `BalanceService.clearBalanceCache(userIds, createdAt)`, which rebuilds that day and month.

Practical implications:
- do not add a “balance” column to `User`
- money-changing features must update the event tables correctly; balances follow from that
- a feature that hard-deletes or edits a transaction or transfer must call `clearBalanceCache` with the event's `createdAt`
- the inactivity fees of a deleted user cannot be deleted (`409 USER_DELETED`), because that would credit a closed account

## Revisions (historical truth)

Some catalogue configuration is immutable and versioned:
- `ProductRevision` (name, `priceInclVat`, VAT group, flags)
- `ContainerRevision` (name, which products it contains)
- `PointOfSaleRevision` (name, which containers it contains, authentication mode)

Revisions are immutable (updates are rejected). When configuration changes, a new revision is created. Transactions and their rows keep referencing the revision numbers that were current at the time.

## RBAC (who may do what)

Authorisation checks are expressed as permission strings of the form:

`<action>:<relation>:<resource>:<attributes>`

- **action**: `get`, `create`, `update`, `delete`
- **relation**: `all`, `organ`, `own`
- **resource**: e.g. `Transaction`, `Invoice`, `PayoutRequest`
- **attributes**: which fields may be accessed

Relation is computed per request (for example: “is this payout request requested by the current user?”). These checks live in controller policies.

Two resources look alike but guard different things:
- **`Role`** is the role definition itself: creating, renaming and deleting roles under `/rbac/roles` (`RbacController`). Its only relation is `all`.
- **`Roles`** is the roles assigned to a user: `GET`/`POST /users/{id}/roles` and `DELETE /users/{id}/roles/{roleId}` (`UserController`). The relation is about that user, so `own` lets a user see their own roles.

Editing the permissions of a role is guarded by the separate `Permission` resource.

An API key has its own permissions, called scopes. They do not come from the roles of the person who made it. See “API keys” in [System Architecture](/general/3-system-architecture).

## Deletion and audit trail

SudoSOS keeps financial history. Deletion is therefore conservative:
- many models are soft-deleted (or have a `deleted` flag)
- invoices and payouts keep records even when cancelled/deleted

When in doubt, prefer “make it inactive” over “remove it from the database”.

## Next pages

- **[Key Workflows](/general/2-key-workflows)**
- **[System Architecture](/general/3-system-architecture)**
- **[External Integrations](/general/4-external-integrations)**
- **[Understanding the Codebase](/general/5-understanding-codebase)**
