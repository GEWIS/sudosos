# Slice Spec: `backoffice/transactions-transfers`

- **App:** `backoffice`
- **Domain:** Ledger & Accounting (`ledger`, order 5 in `backoffice/shell`)
- **Wave:** `3`
- **Status:** `Draft`
- **Baseline:** `next` (`39e95471`), which includes the backend fixes from this spec (PRs #483-#487, synced in `fcecc9fc`). Backend citations are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/transaction-controller.ts` (`/v1/transactions/**`), `controller/transfer-controller.ts` (`/v1/transfers/**`). Read-only lookups: `controller/point-of-sale-controller.ts` (`GET /v1/pointsofsale`, `GET /v1/pointsofsale/:id/:revision`), `controller/user-controller.ts` (`GET /v1/users`), `controller/product-controller.ts` (`GET /v1/products`), `controller/seller-payout-controller.ts` (`GET /v1/seller-payouts`), `controller/audit-controller.ts` (`GET /v1/audit-logs`).
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (Transactions, Transfers, Balance, Revisions, Invoices, Seller payouts), `2-key-workflows.md` (Purchase, Invoice), `3-system-architecture.md` (Audit log, Where correctness is enforced), module JSDoc in `entity/transactions/transaction.ts`, `entity/transactions/sub-transaction.ts`, `entity/transactions/transfer.ts`, `entity/transactions/payout/seller-payout.ts`, plus `docs/frontend-architecture.md`, `docs/backend-nuance-audit.md`, `specs/backoffice/shell.md`, `specs/backoffice/users.md` and `specs/BACKEND_ISSUES.md`.
- **Depends on:** `backoffice/shell` (PR #352). `BE-transaction-filter-organ` (PR #367) and `BE-transaction-get-relation-seller` (PR #361) are already on `next`. The eight backend issues found during Stage A, including the Tier 1 fixes for `N2` and `N4`, are fixed on `develop` and synced to `next` (§8).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` + fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`) on 2026-12-21. Confirmed `file:line` findings are folded into §0-§8; maintainer calls `N1`-`N5` are recorded in §5.

> **Quarantine rule:** Authored strictly from backend code, backend docs, `docs/`, `specs/` and git history. Nothing under legacy `frontend/` was opened.

## 0. Intent, roles and domain realities

`backoffice/transactions-transfers` is the Ledger & Accounting workspace for correcting the books. The member-facing history already lives in `@sudosos/ledger` (wallet activity, and a user's ledger in `backoffice/users`). This slice is the cross-account view a treasurer uses when something went wrong at the bar or in a payment flow:

1. **Find purchases** across all accounts by buyer, seller, cashier, point of sale, product and period.
2. **Inspect a purchase** as it was rung up: each seller's share, the till and its revision, who entered it, card-terminal and invoice status, and its change history.
3. **Correct a purchase:** change the buyer, change quantities, remove or add products, priced at the till revision of the original sale. Or delete it.
4. **Find transfers** by category, account and period, and read per-category totals for a period.
5. **Record or remove a manual transfer:** a correction that is not a purchase and not created by another domain.

**Domain rules that shape the UI:**

- **A purchase splits per seller.** A `Transaction` debits its buyer (`from`); each `SubTransaction` credits its container owner (`to`) for its rows (`entity/transactions/transaction.ts:22-60`, `entity/transactions/sub-transaction.ts:22-52`). `createdBy` is the cashier who entered it and differs from `from` on shared bar shifts.
- **Prices are frozen by revision.** The transaction references a `PointOfSaleRevision`, sub-transactions reference `ContainerRevision`s and rows reference `ProductRevision`s (`entity/transactions/transaction.ts:43-52`). A correction must price rows at those revisions, never at today's prices. `PATCH /transactions/:id` re-verifies the request against the stored point of sale revision: every container revision must be in it and every product revision must be in its container revision, and every `to` must be its container's owner (`service/transaction-service.ts:270-359`).
- **A correction updates in place.** `TransactionService.updateTransaction` replaces the sub-transactions and keeps the transaction id and `createdAt`, so no purchase notification fires again (`service/transaction-service.ts:1280-1355`). Only the buyer and the rows can change: a request with another `createdBy` or point of sale revision, or one that moves the purchase onto a deleted buyer, answers `400 INVALID_TRANSACTION` (`:1310-1326`). A buyer deleted since the purchase can still have it corrected. It refuses terminal-paid transactions (`409 TERMINAL_PAID_TRANSACTION`), transactions with invoiced rows (`400 TRANSACTION_UPDATE_FAILED`), and charging a buyer who cannot go into debt beyond their balance when the buyer changes or the total rises (`400 INSUFFICIENT_BALANCE`). On update it skips the active, ToS and point-of-sale authorization checks that a new purchase gets (`:330,521-528,658-664`).
- **Invoiced purchases are locked.** `PATCH` and `DELETE /transactions/:id` both refuse a purchase with any row on an invoice (`400 TRANSACTION_UPDATE_FAILED`), and every row carries `invoiceId`, so the UI knows without `get:all:Invoice` (`service/transaction-service.ts:1273-1277,1306,1372`, `controller/response/transaction-response.ts:97-110`).
- **Deleted catalogue limits corrections.** Verification loads the point of sale and containers with `deletedAt IS NULL` and requires every product to be undeleted (`service/transaction-service.ts:283,600,632`). `GET /pointsofsale/:id/:revision` answers `404 POS_NOT_FOUND` for a deleted till and otherwise leaves out deleted containers, deleted products and containers with no undeleted products left (`controller/point-of-sale-controller.ts:269-272`, `service/point-of-sale-service.ts:339-356`). So a purchase from a deleted till can only be deleted, and rows from a deleted container or of a deleted product must be removed before a correction saves.
- **The buyer is never a seller.** Verification refuses any sub-transaction whose `to` is the buyer (`service/transaction-service.ts:538-542`). Legacy containers owned by users make this reachable when changing the buyer.
- **Corrections and deletions settle fines.** `DebtorService.clearSettledFines` clears `currentFines` of every account at €0.00 or above after a correction, a delete or an incoming transfer, so refunding a fined buyer clears their fines as a deposit would (`service/debtor-service.ts:414-432`, `service/transaction-service.ts:1349-1352,1377`, `subscriber/transfer-subscriber.ts:38-41`). A correction that raises the total never brings a cleared fine back.
- **Purchases are only audited when changed.** `transaction.update` and `transaction.delete` are written in the same database transaction as the change; purchases themselves are not (`backend/docs/content/general/3-system-architecture.md:96-143`).
- **The list `value` is the filtered sum.** `GET /transactions` sums `amount × priceInclVat` over the sub-transaction rows that survive the filters (`service/transaction-service.ts:946-1010`). With a seller (`toId`) or product filter, `value` is that seller's or product's share, not the purchase total.
- **Transfers are typed by their back-reference.** `Transfer` has no type column; a transfer's category is whichever domain record points at it (`entity/transactions/transfer.ts:22-60`). `TransferResponse` exposes every link (`service/transfer-service.ts:157-183`). A transfer with no link is manual: `manualCreation` when `from` is empty, `manualDeletion` when `to` is empty (`entity/transactions/transfer.ts:92-114`, `service/transfer-service.ts:375-385`). A manual transfer between two accounts falls in no category. Direction follows the domain, not the name: a credit invoice moves money out of the account (`service/invoice-service.ts:267-273`), and a seller payout transfer is dated at the end of its window (`service/seller-payout-service.ts:123-124`).
- **Only manual transfers can be deleted, and deleting is not a full undo.** `DELETE /transfers/:id` hard-deletes and answers `400 TRANSFER_REFERENCED` for any linked transfer (`service/transfer-service.ts:517-547`, `controller/transfer-controller.ts:410-411`). Transfers created by deposits, payouts, fines, invoices, write-offs, terminal payments and payment requests are changed in their own slices. Creating a transfer resets the inactivity-warning flag of both sides (`service/transfer-service.ts:190-207`) and a credit can clear the receiver's fines (`subscriber/transfer-subscriber.ts:38-41`); deleting the transfer restores neither.
- **Summary totals are gross volume.** `GET /transfers/summary` returns a sum and count per category plus an overall `total`; amounts are always positive, regardless of direction (`service/transfer-service.ts:453-511`). The overall total includes manual transfers between accounts, which have no category row.

**Who uses it:**

- **Treasurers, BAC PM and admins (`all` scope):** `LOCAL_ADMIN` (`Super admin`, every checked permission, `rbac/default-roles.ts:213-216`) and members holding the DB-only role `SudoSOS - BAC PM`, which holds the `Transaction` and `Transfer` writes (`N5`). The UI still gates on grants, never on role names. Search, inspect, correct and delete purchases; browse, create and delete manual transfers.
- **Committee sellers (`Seller`, `organ` scope):** `get:organ:Transaction:*` and `get:organ:Transfer:*` (`rbac/default-roles.ts:242-247`), no write grants. They read their organ's sales and open purchase details read-only. They cannot list fellow members' personal purchases: `organ` scope on `GET /transactions` only covers filters on an organ in their token. They have no `get:all:Transfer`, so the transfer list and summary are not available to them; their organ's transfers stay in the organ ledger in `backoffice/users`. Stage B narrows `canOpenTransactionsTransfers` to `get` (`organ` or `all`) on `Transaction` or `get:all:Transfer`, so a role holding only `get:organ:Transfer` does not open an empty workspace (update the `backoffice/shell` §3 row with it).
- **Custom narrow roles:** every tab, filter lookup and action is gated on its exact `can(...)` check so a narrow role never triggers a `403`.

## 1. User Stories (Parity Checklist)

- [ ] A treasurer finds purchases by buyer, seller, cashier, point of sale, product and period, and the search survives a reload (`S1: a treasurer finds purchases with filters that stay in the URL`).
- [ ] A treasurer opens a purchase and sees each seller's share, the till revision, the cashier, invoices and change history (`S2: a treasurer reads a purchase as it was rung up`).
- [ ] A treasurer corrects quantities and products on a purchase at the prices of the till at the time of sale (`S3: a correction uses the prices from the time of sale`).
- [ ] A treasurer moves a purchase to the right buyer, and a buyer who cannot go into debt is refused when their balance is too low (`S4: moving a purchase to another buyer respects their debt limit`).
- [ ] A purchase paid at the card terminal, on an invoice, or rung up at a deleted till cannot be corrected, and the treasurer sees why; rows from a deleted container can still be removed (`S5: locked purchases explain what can still be changed`).
- [ ] A treasurer deletes a mistaken purchase and the buyer and sellers get their balances back (`S6: deleting a purchase restores the balances`).
- [ ] A treasurer browses transfers by category, account and period, with totals per category (`S7: a treasurer reviews transfers by category for a period`).
- [ ] A treasurer records a manual correction transfer and removes it again (`S8: a manual correction can be recorded and removed`).
- [ ] A transfer created by another part of SudoSOS links to its source and cannot be deleted here (`S9: a transfer created by a deposit or fine cannot be deleted here`).
- [ ] A committee member sees their organ's sales read-only, and narrow or missing permissions never cause a `403` (`S10: a committee member reads their organ's sales without editing`, `S11: narrow roles see only what they may use`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`organ` + `all`, full token) under `/backoffice/transactions-transfers`, `.../transactions/$transactionId` and `.../transfers/$transferId`. Both controllers mount after `TokenMiddleware`. | `index.ts:197,343-344` |
| **RBAC permissions** | Entry: `canOpenTransactionsTransfers(can)`, narrowed in Stage B to `get` (`organ` or `all`) on `Transaction` or `get:all:Transfer` (§0). **Transactions:** `GET /transactions` needs `get:<filterRelation>:Transaction:*`; `filterRelation` checks `own` first (a `fromId`/`toId`/`createdById` filter is the caller), then `organ` (one of them is an organ in the caller's token; sharing an organ with a user no longer counts, `N4`), else `all`, and answers `all` on any parse error. `GET /transactions/:id` and `/:id/pdf` need `get:<getRelation>`; `getRelation` checks `organ` first (buyer, cashier, a seller or the till owner in the caller's organs), then `own`, and answers `all` for a missing id. `PATCH` needs `update` on both `getRelation` and `postRelation` (from the body's `createdBy` and `from`, with `areInSameOrgan`); the client cannot compute either (the till owner is not in the response), so it offers corrections and deletes only with `update:all`/`delete:all:Transaction:*` (`N5`). `GET /:id/invoices` needs `get:all:Invoice:*`. **Transfers:** list, `/summary` and `/aggregate` need `get:all:Transfer:*`; `POST` needs `create:all:Transfer:*`; `GET`, `DELETE` and `/:id/pdf` need `get`/`delete:<getRelation>:Transfer:*` (`organ` first when either side is in the caller's organs, then `own`, `all` for a missing id). **Lookups:** the till revision needs `get:<pos relation>:PointOfSale:*`, gated client-side on `get:all:PointOfSale:*`; account pickers need `get:all:User` (`id`, `firstName`, `lastName`); seller payouts need `get:all:SellerPayout:*`; history needs `get:all:AuditLog:*`. | `controller/transaction-controller.ts:117-171,587-665`; `controller/transfer-controller.ts:95-161`; `controller/point-of-sale-controller.ts:116-121,578-597`; `helpers/revision-to-response.ts:73-84`; `rbac/default-roles.ts:72-119,213-247` |
| **Allowed `UserType`s (actor)** | Any backoffice account passing the entry predicate (`LOCAL_ADMIN`; `MEMBER` with a DB role or `Seller` via organ membership; `LOCAL_USER` with a custom role). `POINT_OF_SALE` and `INTEGRATION` tokens are full tokens, kept out by the shell (`isBackofficeSession`) and by RBAC (`Point of Sale` holds only `get:own:Transaction`). Lesser customer tokens (`posId`) are refused with `403 LESSER_TOKEN_FORBIDDEN` everywhere here except `GET /transactions/:id`. | `specs/backoffice/shell.md` §2; `rbac/default-roles.ts:181-210`; `middleware/restriction-middleware.ts:132-135`; `controller/transaction-controller.ts:133-137` |
| **Allowed `UserType`s (subjects)** | Purchase buyer: any existing non-`ORGAN` account that is not one of the purchase's sellers. Manual transfer sides: existing, non-deleted `MEMBER`, `ORGAN`, `LOCAL_USER`, `LOCAL_ADMIN` or `INVOICE` accounts, two different sides, at least one side set (`400 USER_TYPE_NOT_ALLOWED`, `USER_NOT_FOUND`, `SAME_PARTY`, `MISSING_PARTY`). | `service/transaction-service.ts:534-542`; `service/transfer-service.ts:411-446` |
| **`active: false` behavior** | Actors: allowed, except an inactive `LOCAL_ADMIN`, whose every request is refused with `403 INVALID_TOKEN`. Subjects: a correction may move a purchase to an inactive buyer, and keep inactive sellers, because update skips the active check. Transfers to and from inactive accounts are allowed. | `middleware/token-middleware.ts:110-115`; `service/transaction-service.ts:330,521-528` |
| **`acceptedToS: NOT_ACCEPTED`** | Actors: `403 TOS_NOT_ACCEPTED` on every route; the shell sends them to `/backoffice/tos`. Subjects: a correction skips the ToS check, so a purchase can move to a buyer who has not accepted the current terms. | `middleware/restriction-middleware.ts:150-154`; `service/transaction-service.ts:521-528` |
| **`deleted: true` behavior** | Deleted actors cannot sign in. Purchases and transfers of deleted accounts stay listed and openable. A correction cannot move a purchase onto a deleted buyer (`400 INVALID_TRANSACTION`), but a buyer deleted since the purchase keeps it correctable; the UI excludes deleted accounts from pickers. Transfers refuse deleted sides (`400 USER_NOT_FOUND`). A deleted purchase or manual transfer opened from a stale link answers `404` for `all` holders and `403` for organ users, because `getRelation` falls back to `all`. Deleted tills, containers and products limit corrections (§0). | `middleware/token-middleware.ts:110-115,163-171`; `service/transaction-service.ts:521-534,1322-1326`; `service/transfer-service.ts:421-424`; `controller/transaction-controller.ts:654`; `controller/transfer-controller.ts:152` |
| **Maintenance mode (`503`)** | No route here sets `availableDuringMaintenance`. Non-override sessions see the shell maintenance notice; `overrideMaintenance` admins can read and correct. | `middleware/restriction-middleware.ts:104-111` |
| **Client-enforced-only rules** | (1) The buyer picker lists only `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN` and `INVOICE` accounts; the backend also takes `POINT_OF_SALE` and `INTEGRATION` buyers. (2) A correction with no rows left is not sent; the UI offers delete instead. (3) Manual transfers never send `createdAt` or `vatId` (`N3`); the backend accepts a past `createdAt` and any active VAT group. (4) Delete is offered only for manual transfers (no link set) and for purchases with no invoiced row. The form also mirrors the server rules so they rarely surface as errors: request bodies hold only schema fields (`{ id, revision }` references, `{ amount, currency, precision }` money; extra properties answer `400 VALIDATION_ERROR`), the original `createdBy` and till revision are sent unchanged, each kept container keeps its owner as `to`, totals match the revision prices to the cent, and manual transfers have a positive amount in cents, a trimmed description of 1 to 255 characters, two different sides and the empty side omitted (not `0`). | `service/transaction-service.ts:270-359,494-542,1310-1326`; `controller/policy.ts:49-52`; `middleware/request-validator-middleware.ts:76-92`; `service/transfer-service.ts:411-446` |

## 3. Scope & Non-Goals

- **In scope:**
  - Auto-registered routes, EN/NL locales and one sidebar entry (`"Transactions & transfers"` / `"Transacties & overboekingen"`) under the `ledger` domain in `apps/backoffice/src/features/transactions-transfers/`.
  - `/backoffice/transactions-transfers` with URL-synced tabs `?tab=transactions|transfers`, server filters and offset pagination.
  - Transaction detail page, correction dialog and delete confirmation.
  - Transfer list with per-category summary, transfer detail page, manual transfer dialog and delete confirmation.
  - Read-only lookups for filters and pickers, each fired only when its `can(...)` holds.
  - `packages/api/src/domains/transactions.ts` and `packages/api/src/domains/transfers.ts` wrappers with exact invalidation.
- **Out of scope:**
  - Ringing up new purchases (`pos/checkout`) and `POST /transactions/validate`.
  - A single account's history (`@sudosos/ledger` in `wallet/activity` and `backoffice/users`).
  - Changing or reversing linked transfers: invoices and credit notes (`backoffice/invoices`), payout requests (`backoffice/member-payouts`), seller payouts (`backoffice/seller-settlements`), fines, waivers, write-offs and inactive administrative costs (`backoffice/debt-and-fines`), payment requests (`backoffice/payment-requests`), deposits and terminal payments (no admin mutation exists).
  - Balances overview, VAT groups and the audit log viewer (`backoffice/financial-reporting`). This slice only reads audit entries for one transaction or transfer.
  - Per-till transaction lists and sales summaries (`backoffice/points-of-sale`).
  - `GET /transfers/aggregate` as a separate view: the summary covers the same numbers per category.

### 3a. Layout and navigation

Follows `docs/design/DESIGN.md`: desktop-first, full width (`max-w-[90rem]`), `PageHeader` with no subtext, right-aligned tabular `Money`, URL-synced state and size-matched loading skeletons.

**Workspace (`/backoffice/transactions-transfers`)**

- Heading `"Transactions & transfers"`. Header action `"New transfer"` on the transfers tab when `can('create', 'all', 'Transfer', '*')`.
- Tabs render only when permitted: `transactions` when `can('get', ['organ', 'all'], 'Transaction', '*')`, `transfers` when `can('get', 'all', 'Transfer', '*')`. The default tab is the first permitted one. Switching tabs drops the other tab's params.

**Transactions tab, `all` mode** (`can('get', 'all', 'Transaction', '*')`)

- Filters (URL-synced, changing one resets `?page=1`): period (`?since=`, `?until=` as local dates, sent as Europe/Amsterdam day boundaries: `fromDate` inclusive, `tillDate` exclusive), buyer (`?buyer=` → `fromId`), seller (`?seller=` → `toId`), cashier (`?cashier=` → `createdById`), point of sale (`?pos=` → `pointOfSaleId`), product (`?product=` → `productId`), transaction number (`?id=` → `transactionId`). Account pickers show only with `get:all:User` (`id`, `firstName`, `lastName`); the till picker with `get:all:PointOfSale`; the product picker with `get:all:Product`. `"Clear filters"` when any is set.
- Table (`GET /transactions`, `take=25`, `?page=`): date and time, number, buyer, cashier (shown only when it differs from the buyer), point of sale, amount, a `"Card"` badge when `paidByTerminal`. When a seller or product filter is set the amount column is titled `"Share"` and a note says the amount is the filtered part of each purchase.
- A row opens the transaction detail.

**Transactions tab, `organ` mode** (`organ` grant without `all`)

- An organ picker (non-deleted `session.organs`, preselected when there is one, `?organ=`) replaces the seller filter. The list always sends `toId=<organ>`, so the relation resolves to `organ` (or `own` when another filter is the caller) and never to `all`. The other filters work as in `all` mode, each gated on its own lookup grant (`Seller` holds `get:all:User` and `get:all:PointOfSale`). The amount column is `"Share"`.

**Transaction detail (`/backoffice/transactions-transfers/transactions/$transactionId`)**

- `BackofficeBreadcrumb` (`apps/backoffice/src/layouts/BackofficeBreadcrumb.tsx`): list rows link with `breadcrumbLinkState(extendBreadcrumbTrail(...))` carrying the list and its search params, so the crumb returns to the same filters; a direct visit falls back to the plain list. Heading `"Transaction #<id>"`. The transfer detail does the same.
- Summary card: date, buyer (linked to `/backoffice/users/$id` when `canOpenUsers`), cashier, point of sale name and revision, total, `"Paid by card"` when `paidByTerminal`.
- One card per seller: container name and revision, seller, rows (product, quantity, unit price, line total, VAT percentage) and the seller's subtotal. Reuse `@sudosos/ledger` purchase receipt parts where they fit; do not fork them.
- Invoices card when `can('get', 'all', 'Invoice', '*')`: `GET /transactions/:id/invoices`, each linked to `backoffice/invoices` once that slice exists.
- History card when `can('get', 'all', 'AuditLog', '*')`: `GET /audit-logs?entityType=Transaction&entityId=<id>`, showing actor, time and changed fields.
- `"Download PDF"` (`GET /transactions/:id/pdf`).
- Actions rail, each shown only when permitted and possible:
  - `"Correct"` when `can('update', 'all', 'Transaction', '*')` and `can('get', 'all', 'PointOfSale', '*')`, and the transaction is not paid by card. When the till revision answers `404` (deleted till) the rail explains that the purchase can only be deleted.
  - `"Delete"` when `can('delete', 'all', 'Transaction', '*')`, not paid by card, and no row has an `invoiceId`. An invoiced purchase explains that it is on an invoice and links to it. The confirmation names the buyer refund and each seller debit.
  - Paid by card: a note that the card payment is already captured by Stripe, so the purchase cannot be changed (`service/transaction-service.ts:819-827`).
  - Seller payout notice (`N1`): when `can('get', 'all', 'SellerPayout', '*')`, call `GET /seller-payouts?requestedById=<seller>` per seller with `fromDate`/`tillDate` around the purchase time. Both filters test window overlap (`service/seller-payout-service.ts:203`, `controller/seller-payout-controller.ts:117-118`). Warn on the detail and in both dialogs that changing the purchase makes that payout drift.

**Correction dialog (`PATCH /transactions/:id`)**

- Loads `GET /pointsofsale/:posId/:revision` (`staleTime: 0`) and shows the purchase grouped by container, with quantity steppers and remove buttons, plus `"Add product"` listing products of that revision's containers at their revision prices.
- Buyer field: a picker when `get:all:User` holds, otherwise read-only.
- A row whose product, or a seller card whose container, is missing from the loaded revision (deleted since) is shown as `"No longer available"` and must be removed before saving.
- The buyer picker leaves out the purchase's sellers (§2).
- Live new total and difference against the original total.
- While the dialog has unsaved changes, `UnsavedChangesGuard` (`apps/backoffice/src/layouts/UnsavedChangesGuard.tsx`) asks before navigating away.
- Save sends `from`, the original `createdBy`, the original `pointOfSale` revision, one sub-transaction per container with its original container revision and owner (`to`), and exact totals. Disabled until something changed; disabled with `"Delete instead"` guidance when no rows are left.
- Errors map to plain messages: `400 INSUFFICIENT_BALANCE` (buyer cannot go into debt and lacks balance; the same code is `403` on `POST /transactions`), `400 TRANSACTION_UPDATE_FAILED` (rows are on an invoice), `409 TERMINAL_PAID_TRANSACTION`, `400 INVALID_TRANSACTION` (catalogue changed or the new buyer was deleted; reload). A `400 VALIDATION_ERROR` is a client bug and shows a generic error.
- On success the detail updates in place.

**Transfers tab** (`can('get', 'all', 'Transfer', '*')`)

- Filters (URL-synced): period (`?since=`, `?until=`), category (`?category=` → `category`), from (`?from=` → `fromId`) and to (`?to=` → `toId`) account pickers (with `get:all:User`).
- Summary strip (`GET /transfers/summary` with the period and account filters, not the category): one tile per category with count and total, plus `"Between accounts"` derived as `total` minus the sum of the category tiles (counts and amounts). Tiles are grouped by the account side they touch: credited (deposits, invoices, payment requests, terminal payments, waived fines, write-offs, manual creations) and debited (payout requests, seller payouts, credit invoices, fines, inactive administrative costs, manual deletions). A tile sets `?category=`. A note says seller payouts count on the last day of their window.
- Table (`GET /transfers`, `take=25`, `?page=`): date, number, category badge, from, to, description, amount.
- A row opens the transfer detail.

**Transfer detail (`/backoffice/transactions-transfers/transfers/$transferId`)**

- Heading `"Transfer #<id>"`. Amount, from, to (`"Outside SudoSOS"` for an empty side), description, date, VAT group when set, category.
- Source card for linked transfers, naming the record and linking to its slice when available (for a terminal payment, the paid transaction's detail here).
- History card from `GET /audit-logs?entityType=Transfer&entityId=<id>` when `can('get', 'all', 'AuditLog', '*')`.
- `"Download PDF"` only for manual, seller payout, credit invoice and terminal payment transfers, and payment request transfers without a `deposit` (`TransferPdfService` rejects any transfer with a deposit, invoice, payout request, fine, write-off, waiver or inactive administrative cost with `400`, `service/pdf/transfer-pdf-service.ts:84-85`).
- `"Delete"` only for manual transfers when `can('delete', 'all', 'Transfer', '*')`, with a confirmation naming both balances that change and saying that cleared fines and inactivity warnings do not come back.
- A `403` on a detail route is shown as `"Not found or not permitted"`, because `getRelation` answers `all` for a missing id.

**New transfer dialog (`POST /transfers`)**

- Direction: `"Credit an account"` (outside → account), `"Debit an account"` (account → outside), `"Between accounts"`.
- Account pickers (non-deleted `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE` and `ORGAN` accounts; the two sides differ), amount in euros (> €0.00), description (trimmed, not blank, at most 255 characters). The outside side is left out of the request.
- Server refusals map to the field they concern: `SAME_PARTY`, `MISSING_PARTY`, `USER_NOT_FOUND` and `USER_TYPE_NOT_ALLOWED` to the account pickers, `INVALID_AMOUNT` to the amount, `DESCRIPTION_REQUIRED` and `DESCRIPTION_TOO_LONG` to the description.
- A confirmation line: `"€5.00 will be added to Jane Doe's balance."`.
- On success navigates to the new transfer's detail.

## 4. Acceptance Scenarios

One Playwright test per scenario in `e2e/specs/backoffice/transactions-transfers.spec.ts`, named `<ID>: <title>`, under `pnpm verify` (`NODE_ENV=test`, real RBAC). "Treasurer" is a seeded `LOCAL_ADMIN`. The shared fixture is a till `"Bar"` with two containers: `"Drinks"` owned by organ `"BAC"` (Cola €1.00, Beer €2.00) and `"Snacks"` owned by organ `"Cie"` (Crisps €0.80).

### S1: A treasurer finds purchases with filters that stay in the URL
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** `arrange-till-sales` rings up five purchases at `"Bar"` over three days: Anna buys Cola and Crisps on Monday, Bram buys Beer on Monday and Tuesday, Carla buys Crisps on Wednesday entered by Eva as cashier, and Anna buys Beer on Wednesday.
- **Action:** Opens the transactions tab, filters by buyer Anna, then clears it and filters by seller `"Cie"`, then by cashier Eva, then sets the period to Tuesday only. Reloads the page, then goes back.
- **Visible outcome:** The buyer filter shows Anna's two purchases with totals €1.80 and €2.00. The seller filter shows Anna's Monday purchase and Carla's purchase, each with a `"Share"` of €0.80, because the amount is the filtered part. The cashier filter shows Carla's purchase only. The period filter shows Bram's Tuesday purchase. Reload restores the same view; Back restores the previous filter.
- **Backend side effect:** None. `GET /transactions` is called with `fromId`, `toId`, `createdById`, `fromDate`/`tillDate` (local midnight boundaries), `take` and `skip`.

### S2: A treasurer reads a purchase as it was rung up
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** Carla's purchase from S1 (Crisps €0.80, entered by Eva) plus one purchase by Anna of 2 Cola and 1 Crisps. An admin then raises the Cola price to €1.20, which creates new revisions of the product, container and till.
- **Action:** Opens Anna's purchase from the list, then Carla's.
- **Visible outcome:** The detail shows buyer Anna, the till `"Bar"` at its old revision, a `"BAC"` card with 2 Cola at €1.00 (€2.00) and a `"Cie"` card with 1 Crisps (€0.80), total €2.80, and an empty history. Carla's purchase shows Eva as cashier.
- **Backend side effect:** None. `GET /transactions/:id` returns the old product revision with price €1.00.

### S3: A correction uses the prices from the time of sale
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** Anna's purchase from S2 (2 Cola at €1.00, 1 Crisps), Cola now costs €1.20. Anna's balance is €10.00 before the purchase.
- **Action:** Opens `"Correct"`, lowers Cola to 1, adds 1 Beer from the same till, and saves.
- **Visible outcome:** The dialog shows the new total €3.80 (+€1.00) before saving. After saving, the detail shows 1 Cola at €1.00, 1 Beer at €2.00 and 1 Crisps, total €3.80, and the history card lists the change by the treasurer. The purchase keeps its number and date.
- **Backend side effect:** `PATCH /transactions/:id` returns 200 with the same `createdAt`. Anna's balance goes from €7.20 to €6.20, `"BAC"` gains €1.00, `"Cie"` is unchanged. One `transaction.update` audit entry. The balance invariant holds.

### S4: Moving a purchase to another buyer respects their debt limit
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** Anna bought Beer (€2.00) that Bram actually drank. Bram has €1.00 and cannot go into debt; Carla has €5.00.
- **Action:** Opens `"Correct"`, picks Bram as buyer, saves; then picks Carla and saves.
- **Visible outcome:** Saving for Bram shows `"Bram does not have enough balance and cannot go into debt."` and keeps the dialog open. Saving for Carla closes it, and the detail shows Carla as buyer.
- **Backend side effect:** The first `PATCH` returns `400 INSUFFICIENT_BALANCE` and changes nothing. The second returns 200: Anna +€2.00, Carla −€2.00, the seller unchanged, one `transaction.update` audit entry with the `fromId` change.

### S5: Locked purchases explain what can still be changed
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** four purchases: one paid at the card terminal (`arrange-transaction-lock --terminal`), one with a row on an invoice (`--invoiced`), one rung up at a till that was deleted afterwards (`--deleted-till`), and Anna's Cola and Crisps from a till whose `"Snacks"` container was deleted afterwards (`--deleted-container`).
- **Action:** Opens each purchase. On the invoiced one opens `"Correct"` and saves a quantity change. On Anna's opens `"Correct"`, removes the Crisps card and saves.
- **Visible outcome:** The terminal purchase has a `"Paid by card"` badge, no correct or delete actions, and explains that the card payment is already captured. The invoiced purchase has no `"Delete"` action and links to its invoice, and its correction save shows that rows on an invoice cannot be changed. The deleted-till purchase has no `"Correct"` action and explains it can only be deleted. In Anna's correction the Crisps card is marked `"No longer available"` and save stays disabled until it is removed; afterwards the purchase holds only Cola (€1.00).
- **Backend side effect:** `PATCH` on the invoiced purchase returns `400 TRANSACTION_UPDATE_FAILED`, and so does a direct `DELETE`; nothing changes. A direct `PATCH`/`DELETE` on the terminal purchase returns `409 TERMINAL_PAID_TRANSACTION`. `GET /pointsofsale/:id/:revision` for the deleted till returns `404`. Anna's `PATCH` returns 200: Anna +€0.80, `"Cie"` −€0.80.

### S6: Deleting a purchase restores the balances
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** Bram bought Beer (€2.00) by mistake; `"BAC"` has a seller payout covering last month only.
- **Action:** Opens the purchase, chooses `"Delete"`, and confirms.
- **Visible outcome:** The confirmation names the buyer refund (€2.00) and the seller debit. After confirming, the list opens without the purchase. No seller payout warning shows, because the payout window does not contain the purchase date.
- **Backend side effect:** `DELETE /transactions/:id` returns 204. Bram +€2.00, `"BAC"` −€2.00. One `transaction.delete` audit entry holding the deleted rows. The balance invariant holds.

### S7: A treasurer reviews transfers by category for a period
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** `arrange-transfers` creates these through their owning services, then moves them into the right month and clears the balance caches (owning services stamp the current time). Last month: a €20.00 deposit for Anna; a €5.00 fine for Bram, whose purchases left him at €−25.00 (the smallest debt that yields a €5.00 fine); a €3.00 waiver of part of that fine; a €10.00 payout request for Carla; and a €4.00 manual transfer from Anna to Carla. This month: a €7.50 deposit for Anna.
- **Action:** Opens the transfers tab, sets the period to last month, reads the summary, clicks the `"Deposits"` tile, then opens the deposit.
- **Visible outcome:** Tiles show Deposits 1 / €20.00, Fines 1 / €5.00, Waived fines 1 / €3.00, Payout requests 1 / €10.00 and Between accounts 1 / €4.00; this month's deposit is absent. The tile filters the table to the €20.00 deposit, whose detail names the deposit as source and has no delete action.
- **Backend side effect:** None. `GET /transfers/summary` and `GET /transfers?category=deposit` carry the same `fromDate`/`tillDate`.

### S8: A manual correction can be recorded and removed
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** member Anna with €3.00.
- **Action:** Chooses `"New transfer"`, `"Credit an account"`, Anna, €5.00, description `"Refund for broken glass deposit"`, confirms. Then opens the new transfer and deletes it.
- **Visible outcome:** The dialog confirms that €5.00 will be added to Anna's balance. The detail shows the transfer as a manual creation from outside SudoSOS with the history entry. The delete confirmation says Anna's balance goes down by €5.00 and that cleared fines and inactivity warnings do not come back. After deleting, the list no longer shows it.
- **Backend side effect:** `POST /transfers` returns 200 with no `createdAt` or `vatId` in the request. Anna goes to €8.00, then back to €3.00 after `DELETE /transfers/:id` (204). `transfer.create` and `transfer.delete` audit entries. The balance invariant holds.

### S9: A transfer created by a deposit or fine cannot be deleted here
- **Actor:** treasurer.
- **Precondition (Scenario CLI):** a deposit and a fine transfer from S7.
- **Action:** Opens each detail.
- **Visible outcome:** Each names its source (the deposit, the fine and its handout date), shows no delete action, and the fine has no PDF button.
- **Backend side effect:** A direct `DELETE /transfers/:id` returns `400 TRANSFER_REFERENCED`; nothing changes.

### S10: A committee member reads their organ's sales without editing
- **Actor:** `MEMBER` Dirk in organ `"BAC"`, no admin roles.
- **Precondition (Scenario CLI):** the S1 purchases.
- **Action:** Opens the back office, then `"Transactions & transfers"`, filters by period, and opens Anna's Monday purchase.
- **Visible outcome:** Only the transactions tab shows, for `"BAC"`, listing the purchases with Drinks and their `"BAC"` share. The detail shows the whole purchase read-only, with no correct, delete, invoice or history cards.
- **Backend side effect:** Every `GET /transactions` carries `toId=<BAC>`. Zero `403` responses. A direct `GET /transactions?fromId=<Anna>` with Dirk's token returns `403`, although Anna is also in `"BAC"`.

### S11: Narrow roles see only what they may use
- **Actor:** `LOCAL_USER` with a custom role holding only `get:all:Transaction:*`; and a `LOCAL_USER` without ledger permissions.
- **Precondition (Scenario CLI):** `arrange-custom-role`; the S1 purchases.
- **Action:** The first opens the slice, filters by period and opens a purchase. The second opens `/backoffice/transactions-transfers` directly. A slow-response run compares the loading and loaded sizes.
- **Visible outcome:** The first sees only the transactions tab with period and number filters, no account, till or product pickers, and a read-only detail. The second gets no sidebar entry and the shell's no-access screen. Skeletons keep the loaded size.
- **Backend side effect:** No requests to `/users`, `/pointsofsale`, `/products`, `/audit-logs` or `/transfers` from the first user. Zero `403`s. Direct `GET /transactions` and `GET /transfers` with the second user's token return `403`.

Proof screenshots: S1 (filtered list, light and dark, `1280x800`), S3 (correction dialog), S7 (transfer summary), S10 (committee view), and narrow widths (`768x900`, `390x844`).

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | A seller payout snapshots its window's revenue; changing or deleting a purchase inside the window makes the payout drift, which `GET /seller-payouts/:id/report` can only detect afterwards (`entity/transactions/payout/seller-payout.ts:37-47`). PR #220 blocked such changes on the backend but was closed unmerged. Should corrections and deletes inside a paid-out window be allowed? | Allow them, and warn on the detail and in both dialogs naming the affected seller payout when `get:all:SellerPayout` holds. | Agreed: drift warning only, no block. |
| `N2` | `PATCH /transactions/:id` refused invoiced rows, but `DELETE` removed them and left drift for `GET /invoices/drift`, and rows did not say which invoice they were on. Should `DELETE` refuse invoiced purchases like `PATCH`, and should rows expose their invoice? | Yes: fix on `develop` before Stage B (`BE-transaction-delete-invoiced`). The UI then hides delete for purchases with an invoiced row. | Agreed. Fixed in PR #483: both answer `400 TRANSACTION_UPDATE_FAILED` and rows carry `invoiceId` (`service/transaction-service.ts:1273-1277,1372`, `controller/response/transaction-response.ts:97-110`). |
| `N3` | `POST /transfers` accepts a past `createdAt` and an active `vatId` (`service/transfer-service.ts:196-225,434-443`). Since PR #485 a backdated transfer clears both balance caches, so it counts at once, and the other request rules are enforced on the server. A VAT group on a manual transfer still reaches no VAT report. Deleting a manual credit does not bring back fines it cleared or the inactivity-warning flag it reset (`subscriber/transfer-subscriber.ts:38-41`, `service/transfer-service.ts:190-207`). | The form never sends `createdAt` or `vatId`. Deleting stays allowed; the confirmation says what does not come back. | Agreed: no backdating and no VAT in the form. |
| `N4` | `GET /transactions` resolved `organ` when a `fromId` or `createdById` filter was anyone sharing an organ with the caller, so any committee `Seller` could list fellow members' personal purchases through the API. Fix before Stage B, or track as hardening? | Track `BE-transaction-filter-same-organ` as hardening; it does not block this slice. | Fix it. Fixed in PR #486: only filters on an organ in the caller's token resolve to `organ` (`controller/transaction-controller.ts:587-608`), and `areInSameOrgan` ignores deleted organs (`service/user-service.ts:748-756`). The UI keeps sending `toId=<own organ>`. |
| `N5` | Corrections and deletes need `update`/`delete` on two server-computed relations, one of which depends on the till owner, which the response does not carry (`controller/transaction-controller.ts:139-151,618-665`). `docs/backend-nuance-audit.md` §4 does not list which `SudoSOS - *` roles hold `Transaction` or `Transfer` writes. | Offer correct and delete only to holders of `update:all`/`delete:all:Transaction:*`, and manual transfer create and delete only to `create:all`/`delete:all:Transfer:*`. Please name the DB roles that hold these (Admin only, or also Board or BAC PM?). | `SudoSOS - BAC PM` holds these grants. The proposal stands: the UI gates on the exact grants, never on the role name, and S11 covers roles without them. |

## 6. API & Data Contract

- **Generated hooks (`packages/api/src/generated/@tanstack/react-query.gen.ts`):** `getAllTransactionsOptions`, `getSingleTransactionOptions`, `updateTransactionMutation`, `deleteTransactionMutation`, `getTransactionInvoicesOptions`, `getTransactionPdfOptions`; `getAllTransfersOptions`, `getSingleTransferOptions`, `createTransferMutation`, `deleteTransferMutation`, `getTransferSummaryOptions`, `getTransferPdfOptions`; lookups `getSinglePointOfSaleRevisionOptions`, `getAllPointsOfSaleOptions`, `getAllUsersOptions`, `getAllProductsOptions`, `getAllSellerPayoutsOptions`, `getAllAuditLogEntriesOptions`.
- **Domain wrappers:**
  - `packages/api/src/domains/transactions.ts`: `useTransactions(filters)`, `useTransaction(id)`, `useTransactionInvoices(id)`, `usePointOfSaleRevision(id, revision)` (all `staleTime: 0`, money), `useUpdateTransaction`, `useDeleteTransaction` (`retry: false`). Both mutations invalidate `getAllTransactions`, `getSingleTransaction(id)`, `getTransactions` (per till), `getUsersTransactions`, `getUsersFinancialMutations`, `getBalanceId` and `getAllBalance` for every affected account (old and new buyer, every seller), and `getAllAuditLogEntries`.
  - `packages/api/src/domains/transfers.ts`: `useTransfers(filters)`, `useTransfer(id)`, `useTransferSummary(filters)` (`staleTime: 0`), `useCreateTransfer`, `useDeleteTransfer` (`retry: false`). Both mutations invalidate `getAllTransfers`, `getSingleTransfer(id)`, `getTransferSummary`, `getTransferAggregate`, `getUsersTransfers`, `getUsersFinancialMutations`, `getBalanceId` and `getAllBalance` for both sides, and `getAllAuditLogEntries`.
  - Error mapping through `ApiError` codes listed in §3a (transaction codes, and the `TransferErrorResponse` codes from `controller/response/error-response.ts:286-303`). `400 VALIDATION_ERROR` (`ValidationResponse` with `errors`) is handled apart from the domain codes. A `403` on a detail route reads as "not found or not permitted" (§3a); other `403`/`404`/`503` surface distinctly.
- **`packages/api/src/backoffice-access.ts`:** `canOpenTransactionsTransfers` becomes `can('get', ['organ', 'all'], 'Transaction', '*') || can('get', 'all', 'Transfer', '*')`, with the matching row in `specs/backoffice/shell.md` §3.
- **Pure logic (`apps/backoffice/src/features/transactions-transfers/hooks/*.pure.ts`, unit-tested):**
  - `correction.pure.ts`: build the `TransactionRequest` from the original transaction, the loaded revision and the edited quantities. Only schema fields: `{ id, revision }` references and `{ amount, currency, precision }` money, never echoed response objects. Exact cent totals per row, sub-transaction and transaction; drop empty sub-transactions; flag rows and containers missing from the revision; refuse a buyer who is one of the sellers.
  - `transferCategory.pure.ts`: the category of a `TransferResponse`, mirroring `TransferCategory` (`deposit` only without `paymentRequest`; `manualCreation`/`manualDeletion`/between accounts for unlinked transfers).
  - `summary.pure.ts`: tile order and grouping, and the derived `"Between accounts"` tile.
  - `searchParams.pure.ts`: URL params to API queries, including Europe/Amsterdam day boundaries.
  - `transferForm.pure.ts`: zod schema for the new transfer dialog.
- **Client state:** TanStack Router search params only (`tab`, `page`, `since`, `until`, `buyer`, `seller`, `cashier`, `pos`, `product`, `id`, `organ`, `category`, `from`, `to`). No store libraries, no raw `useEffect`.
- **New `@sudosos/ui` primitives:** a searchable account picker (combobox over `GET /users?search=`) if `backoffice/catalog` has not landed one; reuse `Tabs`, `DataTable`, `Dialog`, `Money` and the date range control from `wallet/activity` if it is generic enough.
- **Scenario CLI (`backend/cli/scenario/backoffice-transactions-transfers.ts`, on `next`):**
  - `arrange-till-sales --sales <json>`: till `"Bar"` with the two organ containers, then purchases through `TransactionService` (buyer, cashier, products, quantities), moved to pinned timestamps with the balance caches cleared afterwards; prints ids.
  - `arrange-transaction-lock --transaction-id <id> --terminal | --invoiced | --deleted-till | --deleted-container | --seller-payout`: marks a purchase as terminal-paid, puts a row on an invoice through `InvoiceService`, soft-deletes its till or one of its containers, or creates a seller payout whose window contains it.
  - `arrange-transfers --kinds`: transfers through the owning services (a fine needs a debt of at least €25.00, built from purchases), then moved to pinned timestamps with the balance caches cleared, because those services stamp the current time. Never waive twice: a second waiver deletes the first waiver transfer.
  - `inspect-transaction --id` and `inspect-transfer --id`: existence, rows, balances of every affected account, and audit entries.
  - Reuses `arrange-user`, `arrange-organ-member` and `arrange-custom-role`, and `verify-balances` for the balance invariant.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on this spec (2026-12-21); confirmed findings folded in.
- [x] `N1`-`N5` answered (§5).
- [x] `BE-transaction-delete-invoiced` (`N2`, PR #483) and `BE-transaction-filter-same-organ` (`N4`, PR #486) merged on `develop`, synced to `next` (`fcecc9fc`), and `@sudosos/api` regenerated (`invoiceId`, manual transfer codes).
- [ ] Doc-only nuances backported to `backend/docs/content/general/` (filtered `value` on `GET /transactions`, corrections priced at the original revision, summary totals as gross volume, credit invoices as money out, deleting a manual transfer not restoring fines).
- [ ] Playwright specs in `e2e/specs/backoffice/transactions-transfers.spec.ts` cover `S1`-`S11` with ARIA handles under `NODE_ENV=test`.
- [ ] Unit tests cover every `*.pure.ts` and the domain wrappers' invalidation.
- [ ] Each data view has loading, empty, failed and loaded stories, with a test that loading and loaded have the same size.
- [ ] `pnpm check` passes (types, lint, EN/NL parity, ledger check).
- [ ] `pnpm verify backoffice/transactions-transfers` passes with proof in `e2e/proof/`.
- [ ] Project #14 Draft card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

All keys are mirrored in `specs/BACKEND_ISSUES.md`. All eight are fixed on `develop` and synced to `next` in `fcecc9fc`.

| ID | Tier | Defect (before the fix) | Fixed in | Effect on this slice |
|---|---|---|---|---|
| `BE-transaction-delete-invoiced` | Blocker (`N2`) | `DELETE /transactions/:id` removed invoiced rows while `PATCH` refused them; rows did not expose their invoice. | [PR #483](https://github.com/GEWIS/sudosos/pull/483) (`58b725f2`) | Delete is hidden for purchases with an `invoiceId` row. |
| `BE-transaction-update-deleted-buyer` | Hardening | `PATCH /transactions/:id` could move a purchase onto a deleted account and accepted another `createdBy` and till revision. | [PR #483](https://github.com/GEWIS/sudosos/pull/483) (`219285c2`) | Map `400 INVALID_TRANSACTION`; pickers still leave out deleted accounts. |
| `BE-transaction-invoice-history` | Hardening | Correcting or deleting a purchase erased a deleted invoice's record of its rows. | [PR #483](https://github.com/GEWIS/sudosos/pull/483) (`5857cc7d`) | None. |
| `BE-transaction-refund-keeps-fines` | Hardening | A correction or delete that settled a fined buyer kept `currentFines`. | [PR #484](https://github.com/GEWIS/sudosos/pull/484) (`6c822e70`) | None; no fine warning in the delete dialog. |
| `BE-transfer-backdate-balance` | Hardening | A backdated transfer was missing from the live balance until the nightly recompute. | [PR #485](https://github.com/GEWIS/sudosos/pull/485) (`e5081fcc`) | None; the form still sends no `createdAt` (`N3`). |
| `BE-transfer-request-validation` | Hardening | `POST /transfers` accepted self-transfers, system-account sides and blank or over-long descriptions; the audit entry missed fields. | [PR #485](https://github.com/GEWIS/sudosos/pull/485) (`40eaa48e`) | Map the new `400` codes to fields (§3a). |
| `BE-transaction-filter-same-organ` | Blocker (`N4`) | `GET /transactions` gave `organ` scope over anyone sharing an organ with the caller. | [PR #486](https://github.com/GEWIS/sudosos/pull/486) (`23e95078`) | None; organ mode always filters on `toId=<own organ>`. |
| `BE-seller-payout-date-filter-swagger` | Hardening | `GET /seller-payouts` documented its date filters as creation-date bounds. | [PR #487](https://github.com/GEWIS/sudosos/pull/487) (`0a6248f4`) | None. |
