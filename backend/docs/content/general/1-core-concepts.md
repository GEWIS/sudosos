# Core Concepts

This chapter defines the domain language used throughout SudoSOS. It is intentionally implementation-light, so non-developers can reason about the flows too.

**After reading this page, you should know** what “transaction”, “transfer”, “balance”, “invoice”, and “revision” mean in SudoSOS.

## Accounts and user types

Most “actors” in SudoSOS are represented as a `User`, but with different `UserType` values (members, organs, local admins, integration accounts, etc.).

In practice, this means:
- the buyer of a transaction is a `User`
- the seller of a sub-transaction is a `User` (often an organ)
- invoice recipients are `User`s as well (including dedicated invoice users)

Local accounts (`LOCAL_USER` and `LOCAL_ADMIN`) sign in with their email address, and a `LOCAL_USER` can also request a password reset through it. These rules therefore apply to that address, but not to the address of a member:

- no other local account can use it (`409 EMAIL_ALREADY_IN_USE`)
- users who change their own address send their current password along, if they have one (`403 CURRENT_PASSWORD_REQUIRED` or `INVALID_CURRENT_PASSWORD`)
- a change cancels open password reset links and is reported to the old address

Capitals do not count: changing only those is not a change of address.

## Money representation (Dinero)

Amounts are handled as integers via Dinero (no floating-point money). When you see fields like `amountInclVat` or `priceInclVat`, they are integer amounts including VAT.

VAT is explicit. A `ProductRevision` carries a VAT group, and transaction rows reference the product revision that was current when the purchase was made.

A VAT group cannot be deleted while a product uses it (`409 VAT_GROUP_IN_USE`) or while it is the `highVatGroupId` server setting (`409 VAT_GROUP_CONFIGURED`). Deleting one locks the setting and the group first; creating or changing a product takes a shared lock on its group, so a product never ends up with a deleted group.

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

**Corrections re-price against the original revisions.** `PATCH /transactions/:id` updates a purchase in place (same id and `createdAt`). Each row must belong to the stored point of sale, container and product revisions, and is priced at those revisions, never at current catalogue prices.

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

**A transfer's category comes from the record that references it.** `Transfer` has no type column: a linked deposit, invoice, payout request, fine or other domain record determines its category. A transfer with `reversesId` is a reversal. Any other transfer with no link is manual: a credit from outside SudoSOS (`void → user`), a debit to outside SudoSOS (`user → void`), or a transfer between two accounts. Direction follows the money: a credit invoice (the undone invoice) moves money out of the account (`user → void`), and a seller payout transfer is dated at the end of its window.

**Summary totals are gross volume.** `GET /transfers/summary` sums positive amounts and counts per category; the overall total also includes manual transfers between accounts and their reversals, which have no category row.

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
- deleting a fine also lowers the waiver of its `UserFineGroup` to the total of the fines that are left, or deletes the waiver with the last fine; if the fines that are left are then waived in full, `currentFines` is cleared
- the fines and inactivity fees of a deleted user cannot be deleted (`409 USER_DELETED`), because that would credit a closed account; one deleted user blocks the deletion of the whole fine round, but the other fines in it can still be deleted one by one
- a correction, deletion or incoming transfer that leaves an account at or above €0.00 clears its `currentFines`; a later charge, including the reversal of the transfer, does not bring cleared fines back

## Revisions (historical truth)

Some catalogue configuration is immutable and versioned:
- `ProductRevision` (name, `priceInclVat`, VAT group, flags)
- `ContainerRevision` (name, which products it contains)
- `PointOfSaleRevision` (name, which containers it contains, authentication mode)

Revisions are immutable (updates are rejected). When configuration changes, a new revision is created. Transactions and their rows keep referencing the revision numbers that were current at the time.

A new revision propagates upwards. A new product revision gives every container that holds the product a new revision, and each of those gives every point of sale that holds the container a new revision. Deleting a product or container does the same, without the deleted item. `ProductService` and `ContainerService` run the change and all its propagation in one database transaction, so a failure leaves no half-updated catalogue.

`PATCH /points-of-sale/{id}` replaces the name, mode and container list, so it takes the `revision` the caller edited. It answers `409 POS_REVISION_OUTDATED` when the point of sale has a newer one, also when that came from a changed product or container.

A new point of sale must be owned by an organ. A point of sale can only get a container that is public (`Container.public`) or owned by the owner of the point of sale. Making a public container private removes it from the points of sale of other owners: each of those gets a new revision without the container.

## Invoices

An **invoice** is best understood as a **top-up with a paper trail**.

- The invoice creates a transfer that increases the user’s balance (think: “top-up by bank transfer”, instead of Stripe).
- The invoice entries (purchase rows) are the **reason** for the top-up amount.
- Transactions on an invoice cannot be updated or deleted.

**VAT note**: the invoice transfer itself is **not** VAT-applicable. VAT is handled by the underlying transactions and shows up in the relevant seller payouts.

## Payment requests (shareable payment links)

A **payment request** is a fixed-amount, time-bounded invitation to top up a specific user's balance. End-users recognise it as a "payment link": an email with an amount and a URL that anyone (including the user themselves from a different device) can open to pay via Stripe.

- The request is created in `PENDING` state and carries an `expiresAt` plus an immutable `amount`.
- A user can retry: a retry continues the open `StripePaymentIntent`, and a new intent is only created after the earlier one was cancelled. The request becomes `PAID` when one of those intents succeeds.
- A successful payment **always credits the recipient's balance** with one transfer (void → user) that records the request in `Transfer.paymentRequest`. No `StripeDeposit` settles it: the webhook lets `PaymentRequestService.settlePaidStripeIntent` create the transfer. It is a pure top-up primitive.
- Cancellation is explicit and audit-tracked (`cancelledBy`, `cancelledAt`). To "change the amount", cancel and create a new one.
- An admin escape hatch marks a request fulfilled out-of-band (e.g. bank transfer) — this creates the credit transfer manually.
- A request for an inactive user can only be for their exact debt. If the debt changes, the request can no longer be paid.

Payment requests and **invoices** overlap conceptually (both top up a balance) but differ in who owns settlement: invoices pre-create their own credit transfer, a payment request gets its credit transfer only when its payment succeeds. A future "invoice via payment link" flow will compose them by having the invoice skip pre-creating a transfer when a payment request is attached.

## Seller payouts (settling sellers and recording VAT)

A **seller payout** is a payout transfer for a seller over a time range:

- pick a seller (`requestedById`) and a date range (`startDate` → `endDate`)
- take all sales in that range for that seller (across all transactions)
- link those sales to the payout (`SubTransaction.sellerPayoutId`)
- create a **User → void** transfer for the total amount (`description: Seller payout: <reference>`)

Only an organ that is not deleted can get a seller payout, and only over a range with sales. The amount is always the total of the linked sales, also after `PATCH /seller-payouts/:id`, so it cannot be set by hand. The `PATCH` can also change the reference, which is printed in the PDF and the description of the transfer.

The seller payout PDF prints the linked sales. Its stored versions work like invoice PDFs: `GET /seller-payouts/:id/report/pdfs` lists them, `GET /seller-payouts/:id/report/pdfs/:pdfId/download` returns one, `GET /seller-payouts/:id/report/pdf/download` returns the current one, and `GET /seller-payouts/:id/report` is the live report over the window, with the totals of the linked sales in `linkedSales`. A reversed payout keeps its stored PDFs, but has no live report. The PDF prints the first and last day of the window in Dutch time.

A transaction with a linked sale cannot be updated or deleted. A sale can still be added to a range that was already paid out, by correcting a transaction so that it belongs to this seller. That sale is not linked and shows up as a difference with the live report. `PATCH /seller-payouts/:id` settles it: it sets the new amount, links the sale, and adds a PDF version.

`GET /seller-payouts/preview` shows what a payout over a range would settle before it is created: the sales report over that range, and the days with sales. Each day (in Dutch time) has the number of transactions and the total, split into sales that are already paid out and sales that are not.

A deleted seller payout is **reversed**, not removed: the payout stays visible with `reversedAt`, and a transfer dated now returns the money to the seller. Its sales are unlinked, so they can be corrected or refunded, and the same range can be paid out again with a new number and PDF. The reversed payout keeps the PDFs it already had, but no PDF is made for the reversal, and none is made for a payout that was reversed before it had one.

This is where VAT is practically accounted for. A single transaction can contain multiple sellers, so VAT reporting is done **per seller payout** rather than “per transaction”.

## The SudoSOS balance in the BAC books

The BAC treasurer (BAC PM) records the total SudoSOS balance as **one balance post** in the BAC books. The treasurer reconciles this post with SudoSOS during the year. The Financial Audit Committee repeats the check annually. SudoSOS keeps periods open, so a late seller payout can change a past balance.

**Compare the balances.** Call `GET /balances/summary` with `date` and `includeDeleted=true` for each end of the period. Add `totalPositive.amount` and `totalNegative.amount` in cents. The negative total already carries its sign. Including closed accounts keeps a later account closure from changing a past balance. The summary excludes point of sale accounts.

**Check the change.** Opening balance + credit − debit = closing balance. Use the categories from `GET /transfers/summary`. Its overall `total` also includes transfers between accounts. Those transfers and purchases move money within SudoSOS, so they leave the total balance unchanged.

**Count seller payouts in the period they cover.** `SellerPayoutService.createSellerPayout` dates the transfer at the end of the payout range. For June, that is 1 July at 00:00 Dutch time. Compare the balances at midnight on 1 June and 1 July. The balance includes entries at that instant. The transfer query includes `fromDate` and excludes `tillDate`, so set both bounds one millisecond after the corresponding midnight. This counts June’s payout once, in June. A reversal leaves the original payout in June and credits the seller on the reversal date.

**Allow for Stripe payout delays.** SudoSOS records top-ups, terminal payments and payment requests before fees. The BAC books record the Stripe payout days later. At each boundary, subtract payments already in SudoSOS that the books do not yet include. For example, a €20 top-up on 30 June that Stripe pays out in July reduces the expected June closing balance in the books by €20. A payment request marked as fulfilled externally also counts in the payment request category, but never reaches Stripe.

## Fine reports (stored snapshots)

A **fine report** is a stored snapshot of fines handed out and fines waived over a period (`[fromDate, toDate)`). A report that is not cancelled covers fines whose transfer falls in the period and waivers whose waiver transfers do. Reports are numbered `SDS-FR-####` (four padded digits) and carry the treasurer's `reference`.

- `GET /fines/report` is a live preview over a period. `POST /fines/reports` stores a report; `GET /fines/reports` lists stored reports, `GET /fines/reports/:id` reads one, `PATCH /fines/reports/:id` corrects the reference and `DELETE /fines/reports/:id` cancels one.
- A stored report's period, totals, count, waived amount and VAT percentage are frozen when it is stored. Only the `reference` can be corrected, with `PATCH /fines/reports/:id` (permission `update` on `Fine`), which adds a PDF version.
- Deleting a report cancels it (permission `delete` on `Fine`): it stays visible with `cancelledAt`, keeps its PDFs and gets a version with a CANCELLED watermark. No transfer is made, because a report never moved money. Its period is free, and its fines, fine handouts and waivers are unreported again. A cancelled report is final: changing or deleting it again answers `409 FINE_REPORT_CANCELLED`. A wrong period is corrected by deleting the report and storing a new one, which gets a new number; the number of a cancelled report is not used again.
- Stored PDF versions work like invoice PDFs: `GET /fines/reports/:id/pdfs` lists them, newest first, `GET /fines/reports/:id/pdfs/:pdfId/download` returns one, and `GET /fines/reports/:id/pdf` returns the current one. Stored PDFs are never overwritten. The PDF prints the first and last day of the period in Dutch time, so a report over March says 1-3 till 31-3.
- The VAT percentage comes from the `highVatGroupId` server setting at creation. The stored total including VAT is `handedOut - waived`, split with that percentage (`splitVat`). A preview uses the current setting. The preview and creating a report answer `409 VAT_GROUP_NOT_CONFIGURED` when that setting has no valid VAT group.
- Stored reports never create transfers. A report that is not cancelled marks the fines, fine handouts and waiver transfers in its period as reported, which protects them from later deletion or rollback. `REPORTED_FINE`, `REPORTED_FINE_HANDOUT`, `REPORTED_WAIVER` and `OVERLAPPING_REPORT` ignore cancelled reports.
- Periods may not overlap a report that is not cancelled or lie in the future.

VAT on a fine report splits the total of the period, unlike the per-unit rule used for purchases.

## Inactive administrative cost reports (stored snapshots)

An **inactive administrative cost report** is a stored snapshot of administrative costs charged to inactive users over a period (`[fromDate, toDate)`). A report that is not cancelled covers costs whose transfer falls in the period. Reports are numbered `SDS-IC-####` (four padded digits) and carry the treasurer's `reference`.

- `GET /inactive-administrative-costs/report` is a live preview over a period. `POST /inactive-administrative-costs/reports` stores a report; `GET /inactive-administrative-costs/reports` lists stored reports, `GET /inactive-administrative-costs/reports/:id` reads one, `PATCH /inactive-administrative-costs/reports/:id` corrects the reference and `DELETE /inactive-administrative-costs/reports/:id` cancels one. There is no `/inactive-administrative-costs/report/pdf`.
- A stored report's period, totals, count and VAT percentage are frozen when it is stored. Only the `reference` can be corrected, with `PATCH /inactive-administrative-costs/reports/:id` (permission `update` on `InactiveAdministrativeCost`), which adds a PDF version.
- Deleting a report cancels it (permission `delete` on `InactiveAdministrativeCost`): it stays visible with `cancelledAt`, keeps its PDFs and gets a version with a CANCELLED watermark. No transfer is made, because a report never moved money. Its period is free, and its costs are unreported again. A cancelled report is final: changing or deleting it again answers `409 COST_REPORT_CANCELLED`. A wrong period is corrected by deleting the report and storing a new one, which gets a new number; the number of a cancelled report is not used again.
- Stored PDF versions work like invoice PDFs: `GET /inactive-administrative-costs/reports/:id/pdfs` lists them, newest first, `GET /inactive-administrative-costs/reports/:id/pdfs/:pdfId/download` returns one, and `GET /inactive-administrative-costs/reports/:id/pdf` returns the current one. Stored PDFs are never overwritten. The PDF prints the first and last day of the period in Dutch time, so a report over March says 1-3 till 31-3.
- The VAT percentage comes from the `highVatGroupId` server setting at creation and is stored with the report; a preview uses the current setting. The total is split over the period with that percentage (`splitVat`).
- Stored reports never create transfers. Costs whose transfer falls in the period of a report that is not cancelled are reported: deleting one is refused (`409 REPORTED_COST`). Charging or deleting an inactive administrative cost locks the `highVatGroupId` setting first, like creating or cancelling a report, so a report never misses a cost in its period.
- Periods may not overlap a report that is not cancelled or lie in the future.
- Creating, changing and cancelling a stored report are recorded in the audit log. The entry of a change holds the reference before and after, the entry of a cancellation holds the period, reference and figures.

VAT on an inactive administrative cost report splits the total of the period, unlike the per-unit rule used for purchases.

## Wrapped (yearly look back)

A **Wrapped** is a stored overview of one user's purchases in one calendar year: how much they bought and spent, when, their most bought products, and what they rang up for organs at the bar. Clients show it as SudoSOS Wrapped. The statistics are described in `src/entity/wrapped.ts`.

Who gets one:
- Only active users who allow extensive data processing (`User.extensiveDataProcessing`). The user type does not matter.
- Withdrawing that consent deletes the Wrapped of **every** year at once. Giving consent again does not bring them back.
- Someone who becomes inactive keeps an existing Wrapped until the next nightly run removes the one of the current year.

When it is made:
- Every night at 01:45 in December, and once more on 1 January at 06:15, the backend makes or refreshes the Wrapped of everyone who may have one (`src/cron.ts`).
- `POST /users/{id}/wrapped` returns the Wrapped of the current year. If there is none yet, it makes one on the spot and writes `user.compute_wrapped` to the audit log. It never replaces an existing one.
- `GET /users/{id}/wrapped` only reads. Without `year` it returns the most recent one, which can be of an earlier year.

The current year is the calendar year, and in January the year before. `WRAPPED_YEAR` overrides it. A day runs from 06:00 to 06:00 in the time zone of the server, so the server must run with `TZ=Europe/Amsterdam`.

When to show it: the server setting `wrappedEnabled` only tells clients whether to show Wrapped. It does not stop the endpoints and deletes nothing. Switch it on after the first nightly run in December and off again after January. A Wrapped made earlier in the year holds only part of the year and is not refreshed until December.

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

Role writes are guarded on the server (`RBACService` in `src/service/rbac-service.ts`):
- Role names are trimmed, unique without regard to case, at most 255 characters, and may not use the name of a system default role.
- A permission is identified by its entity, action and relation. Adding one that the role already has is refused; it is never merged or overwritten.
- `POST /users/{id}/roles` and `POST /rbac/roles/{id}/permissions` only grant roles or permissions the requester already has (`ROLE_ESCALATION` otherwise).
- A change that leaves no custom role granting a role management permission (`Role`, `Permission` or `Roles` create/update/delete on `all`) to a user or user type is refused (`ROLE_MANAGEMENT_LOCKOUT`). Deleted users and inactive local admins do not count, because their tokens are refused; other inactive users keep their roles and do count. The LDAP role sync does not fail on this; it keeps the current users of the role and logs a warning.
- System default roles follow from the user type or organ membership. They cannot be assigned to or removed from a user (`SYSTEM_DEFAULT_ROLE`).
- Every role, permission and assignment write is recorded in the audit log with entity type `Role`.

Tokens carry the ids of their roles (`JsonWebToken.roleIds`). The token middleware replaces the role names with the current names of those ids on every request, so a deleted role stops counting at once and a new role never inherits a token through a reused name.

### How a user gets a role

`RoleManager.getRoles` combines four sources:

| Source | Stored in | Changed by |
|---|---|---|
| Given directly | `AssignedRole` | `POST /users/{id}/roles` and `DELETE /users/{id}/roles/{roleId}` |
| AD group with the same name as a custom role | `AssignedRole` | The LDAP role sync, see [External Integrations](/general/4-external-integrations) |
| User type | `RoleUserType` | Code only (`src/rbac/default-roles.ts`) |
| Organ membership | Not stored; gives `Seller` | The organ's members |

### When a role change takes effect

`RoleManager.can` reads the permissions of a role from the database. Which roles a user has comes from the token. A request refreshes the token when at most half of `jwtExpiryDefault` is left before it expires (see [System Architecture](/general/3-system-architecture)). With the default of one hour, a normal login is refreshed after 30 minutes. A point of sale token lives two weeks by default (`jwtExpiryPointOfSale`), so there it can take that long.

| Change | Takes effect |
|---|---|
| Add or remove a permission | On the next request of everyone with the role |
| Rename a role | On the next request; users keep the role |
| Delete a role | On the next request of everyone who had it |
| Assign or unassign a role | When the token is refreshed, or at once after `GET /authentication/refresh-token` or a new login |
| Assign or unassign a cashier role of a point of sale | At once for selling at that point of sale, because `TransactionService` reads `AssignedRole` |

`override:all:Maintenance` is an exception. Its result is stored in the token as `overrideMaintenance`, so adding it, removing it, or deleting a role that grants it takes effect when the token is refreshed.

## Deletion and audit trail

SudoSOS keeps financial history. Deletion is therefore conservative:
- many models are soft-deleted (or have a `deleted` flag)
- invoices and payouts keep records even when cancelled/deleted

A deleted user can be reopened with `POST /users/{id}/reopen`. This takes the permission `delete` on `User` with relation `all`. The relation `organ` is not enough, because a token issued before an organ was deleted still lists that organ.
- find deleted users with `GET /users?deleted=true`, which also takes `search`
- the account comes back with `active: false` and `canGoIntoDebt: false`. A current member becomes active by signing in through GEWIS Web or in the nightly sync; an administrator has to activate a local user
- directly assigned roles work again, so check them; the NFC card has to be linked again
- payment links that could still be paid are cancelled
- an account closed by a write-off can be reopened too. The write-off stays, so the debt does not come back
- an organ that the LDAP sync closed comes back without members, and the sync no longer updates it
- the module page of `src/entity/user/user.ts` describes the rest under "Reopening an account"
- a user that is not deleted answers `409 USER_NOT_DELETED`, and a local account whose email address is now used by another local account answers `409 EMAIL_ALREADY_IN_USE`
- the user of a point of sale cannot be reopened (`400 INVALID_USER_TYPE`), because it is deleted together with its point of sale
- the nightly GEWISDB sync closes the account again when the membership has ended, the balance is zero and the `allowGewisSyncDelete` server setting is on

When in doubt, prefer “make it inactive” over “remove it from the database”.

## Next pages

- **[Key Workflows](/general/2-key-workflows)**
- **[System Architecture](/general/3-system-architecture)**
- **[External Integrations](/general/4-external-integrations)**
- **[Understanding the Codebase](/general/5-understanding-codebase)**
