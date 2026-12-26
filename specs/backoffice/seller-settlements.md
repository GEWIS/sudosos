# Slice Spec: `backoffice/seller-settlements`

- **App:** `backoffice`
- **Domain:** `Money Out`
- **Wave:** `3`
- **Status:** `Implemented` (Stage B, 2026-12-23, PR #657; split into overview and sales tabs in PR #763; `e2e/specs/backoffice/seller-settlements.spec.ts`)
- **Route(s):** `/backoffice/seller-settlements`, `/backoffice/seller-settlements/new`, `/backoffice/seller-settlements/$settlementId`
- **Backend controllers:** `SellerPayoutController` (`/v1/seller-payouts`), `UserController` (`/v1/users` read for organ picker), `BalanceController` (`/v1/balances/:id` and `/v1/balances/all` for organ balances)
- **Domain docs:** `backend/docs/content/general/0-overview.md`, `backend/docs/content/general/1-core-concepts.md`, `backend/docs/content/general/2-key-workflows.md`, `backend/src/entity/transactions/payout/seller-payout.ts` (module JSDoc)
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` + fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`)

> **Quarantine rule:** Author and implement this slice strictly from four backend sources: (1) `backend/docs/content/general/`, (2) entity/service module JSDoc & validators, (3) `git log` / linked issues, and (4) `backend/src/index.ts` mount order + `default-roles.ts`. Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

A seller settlement (`SellerPayout`) sweeps accumulated sales credit from a seller (typically an `ORGAN` account) out of SudoSOS to its real-world bank account. Unlike a member `PayoutRequest`, there is no approval state machine: the BAC PM (treasurer) initiates the settlement, which immediately snapshots the sales total over `[startDate, endDate)`, links unpaid `SubTransaction` rows (`SubTransaction.sellerPayoutId`), posts a debit `Transfer` (`from = seller`, `to = null`, backdated to `endDate`), and stores a versioned disbursement PDF (`SDS-SP-XXXX`). Two distinct GEWIS workflows drive the UI: continuously selling organs (such as BAC) settled by calendar month (e.g. `"Payout May 2026"`), and per-activity organs (such as I.V.V.) settled after an event (e.g. `"Sales I.V.V Borrel October"`) by picking the window since the previous settlement and seeing which days actually had sales.

- [ ] A treasurer can list all seller settlements, filter by organ, overlapping date range, reference search, and active/reversed state, and reload or share the filtered URL (`S1`).
- [ ] A treasurer can create a monthly settlement for a continuously selling organ (such as BAC) by selecting a whole month of unsettled days, previewing the live sales breakdown (products, VAT, categories, POS, containers) before committing (`S2`).
- [ ] A treasurer can create a per-activity settlement for a sporadic organ (such as I.V.V.) by picking from the days that are not settled yet, each with its total (`S3`).
- [ ] Invalid creation input (empty/over-long reference, invalid/future/empty date range, EUR 0.00 window, ineligible payee, or overlapping active settlement window) is rejected cleanly while preserving the form (`S4`).
- [ ] A treasurer can open a settlement detail page to inspect the snapshotted payout amount, period, organ balance, sales report tabs (products, VAT, categories, POS, containers), and any drift warning against live window sales (`S5`).
- [ ] A treasurer can reconcile a drifted settlement (and update its reference) via `PATCH /v1/seller-payouts/:id`, updating the linked transfer in lockstep and storing a new PDF version whenever printed content changes (`S6`).
- [ ] A treasurer can undo (reverse) an active settlement via `DELETE /v1/seller-payouts/:id`, keeping the historical settlement and its PDFs, posting a reversal transfer dated now, unlinking its sales so they can be corrected or settled again, and blocking edits/double-reversals (`S7`).
- [ ] A treasurer, and an organ member viewing their own active organ's settlement, can download the current disbursement PDF and any historical PDF version through authenticated download endpoints (`S8`).
- [ ] Permissions strictly gate navigation, create/edit/reverse controls, secondary balance/user queries (zero 403 noise), and direct API calls, including `Seller` organ-scoped read boundaries (`S9`).
- [ ] During maintenance mode, ordinary sessions are blocked with the maintenance screen while an override administrator keeps working (`S10`).

## 2. Auth Surface & Account-State Eligibility

All `/v1/seller-payouts*` endpoints are mounted behind `TokenMiddleware` (`backend/src/index.ts:214,305,360`) with default `RestrictionMiddleware` settings (`backend/src/controller/seller-payout-controller.ts:61-112`): `503 MAINTENANCE_MODE` (unless `overrideMaintenance`), `403 LESSER_TOKEN_FORBIDDEN` for POS lesser tokens, and `403 TOS_NOT_ACCEPTED` until the caller accepts the current ToS. Note that `RequestValidatorMiddleware` runs before `PolicyMiddleware` (`backend/src/controller/base-controller.ts:112-116`) and returns `400 VALIDATION_ERROR` (`ValidationResponse`) on malformed bodies.

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | `Authenticated (all)` for BAC PM / treasurer management; `Authenticated (organ)` supported by backend on read endpoints (`GET /`, `GET /:id`, `GET /:id/report*`) when caller belongs to `requestedBy` organ (`N1`). | `backend/src/index.ts:214,305,360`, `backend/src/controller/seller-payout-controller.ts:61-112,487-498` |
| **RBAC permissions** | `get:all:SellerPayout:*` or `get:organ:SellerPayout:*` (list requires `requestedById` in `req.token.organs`; `/:id` requires payout's `requestedBy` in `req.token.organs`, returning `403` rather than `404` on unknown IDs for `organ`-only callers); `create:all:SellerPayout:*`; `update:all:SellerPayout:*`; `delete:all:SellerPayout:*`. Secondary reads: `get:all:User:['id','firstName','lastName']` (only used when caller ALSO holds `get:all:SellerPayout:*`), `get:all:Balance:*` / `get:organ:Balance:*` (organ balance). Preview/daily-sales endpoint gated on `SellerPayout:create:all:*` / `get:all:*` (`BE-seller-payout-sales-days`, `N2`). | `backend/src/controller/seller-payout-controller.ts:61-112,487-498`, `backend/src/rbac/default-roles.ts:248-251`, `backend/src/rbac/permission-vocabulary.ts:119-122` |
| **Allowed `UserType`s (payee)** | Strictly `ORGAN` accounts (non-deleted, including deactivated `active: false` organs pending final settlement), enforced server-side in `BE-seller-payout-validation` (`N3`). | `backend/src/entity/transactions/payout/seller-payout.ts:22-28`, `backend/src/service/seller-payout-service.ts:141-145` |
| **`active: false` behavior** | Archived organs are deactivated (`active: false`) by LDAP sync until their balance reaches EUR 0.00 (`user.ts:62-64`) and MUST remain eligible for final settlement (included by `GET /v1/balances/all` when `active` is omitted, `balance-service.ts:375-376`). Inactive `MEMBER`s who hold a custom BAC PM role or organ membership retain JWT access (`token-middleware.ts:108-114`). | `backend/src/entity/user/user.ts:62-64`, `backend/src/service/balance-service.ts:375-376`, `backend/src/middleware/token-middleware.ts:108-114` |
| **`acceptedToS: NOT_ACCEPTED`** | Caller must have accepted the current ToS (`403 TOS_NOT_ACCEPTED`); payee organ has no ToS requirement. | `backend/src/controller/seller-payout-controller.ts:61-112`, `backend/src/middleware/restriction-middleware.ts:141-159` |
| **`deleted: true` behavior** | Creating a settlement for a soft-deleted organ fails with `400 USER_NOT_FOUND` (`UserService.getOptions({ id })` excludes deleted). Historical settlements for a soft-deleted organ remain readable for `get:all:SellerPayout:*` callers only (`RoleManager.getUserOrgans` filters `!organ.deleted`, `role-manager.ts:138-144`, so `organ`-scoped callers get `403`). `DELETE /seller-payouts/:id` returns `409 USER_DELETED` (`TransferNotReversibleError`). **Backend bug (`BE-seller-payout-validation`):** `PATCH /seller-payouts/:id` currently does NOT reject soft-deleted organs, allowing balance mutation on closed accounts. | `backend/src/service/seller-payout-service.ts:142,214-273`, `backend/src/rbac/role-manager.ts:138-144`, `backend/src/controller/seller-payout-controller.ts:394,469-472` |
| **Maintenance mode (`503`)** | All `/v1/seller-payouts*` endpoints return `503 MAINTENANCE_MODE` unless the caller holds `overrideMaintenance`. | `backend/src/middleware/restriction-middleware.ts:106-119` |
| **Invisible server-side side effects** | 1) `POST /seller-payouts` backdates the debit `Transfer` (`createdAt = endDate`), calling `BalanceService.clearBalanceCache([requestedById])` (`transfer-service.ts:167-169`). 2) `POST` and `PATCH` link unpaid `SubTransaction` rows in `[startDate, endDate)` (`SubTransaction.sellerPayoutId = payout.id`), locking those transactions from `PATCH`/`DELETE` (`transaction-service.ts:1297-1305`). 3) `POST` and `PATCH` call `SellerPayoutPdfService.storeIssued(payout)` (never throws; retries on next download). Note that `StoredPdfService.getOrCreate` hashes `SellerPayoutPdfService.getParameters` (`pdf-service.ts:161-165`), so a new PDF version is only stored when printed parameters change (linked sales or `reference`), not when an unprinted field changes (`N4`). 4) `DELETE /seller-payouts/:id` keeps the `SellerPayout` row and its PDFs, adds a reversal `Transfer` (`toId = requestedBy.id`, dated `now` — triggering `TransferSubscriber.afterInsert` -> `DebtorService.clearSettledFines([toId])`, `transfer-subscriber.ts:36-39`, a no-op for `ORGAN`s), unlinks `SubTransaction.sellerPayoutId = null`, and frees the window for a replacement payout. | `backend/src/service/seller-payout-service.ts:152-279`, `backend/src/service/transfer-service.ts:166-169`, `backend/src/service/transaction-service.ts:1297-1305`, `backend/src/service/pdf/pdf-service.ts:161-218`, `backend/src/subscriber/transfer-subscriber.ts:36-39` |
| **Client-enforced-only rules** | Until `BE-seller-payout-validation` lands, the UI restricts the create payee picker to non-deleted `ORGAN`s (including `active: false` organs pending final settlement), blocks `startDate >= endDate`, clamps same-day selection to `now` (and handles clock-skew `400 INVALID_DATE_RANGE`), blocks blank or >240-char references (`'Seller payout: '.length + reference.length <= 255`), and guards EUR 0.00 windows. | `backend/src/controller/seller-payout-controller.ts:362-383`, `backend/src/service/seller-payout-service.ts:155` |

## 3. Scope & Non-Goals

### In scope

1. **Seller settlements directory (`/backoffice/seller-settlements`):**
   - `PageHeader` (`Seller settlements`) with primary `New settlement` button (shown when `can('create', 'all', 'SellerPayout', '*')`).
   - **Organ-scope branching (`N1`):** Because default `Seller` holds BOTH `SellerPayout:get:organ:*` and `User:get:all:['*']` (`default-roles.ts:248-251`), the organ filter MUST branch on `can('get', 'all', 'SellerPayout', '*')`, NEVER on `User:get:all`:
     - **`get:all:SellerPayout` callers:** Searchable `ORGAN` combobox (`GET /v1/users?userTypes=ORGAN&deleted=false` when `User:get:all:['id','firstName','lastName']` is granted; optional "All organs" clear state; hidden without `User:get:all`).
     - **`get:organ:SellerPayout`-only callers (`N1`):** Auto-select `session.organs[0].id`, lock the organ selector strictly to `session.organs` (no `"All organs"` option, never clear `requestedById`, never query `/v1/users`), and hide all write controls.
   - Filter bar synced to URL search params (`?organId`, `?q`, `?status=active|reversed|all`, `?from`, `?till`, `?page`, `?pageSize`):
     - Reference search (`q`, backed by `BE-seller-payout-list-filters`).
     - Status filter (`All`, `Settled`, `Reversed`, backed by `BE-seller-payout-list-filters`).
     - Inclusive local-day `From` / `Till` overlap filter (mapped to `fromDate` / `tillDate` using window overlap semantics: `endDate > fromDate` and `startDate < tillDate`, `query-filter.ts:180-265`; enforces `from <= till` on client and server via `BE-seller-payout-list-filters`).
   - Optional `Ready to settle` tab (when `Balance:get:all:*` + `SellerPayout:create:all:*` are held): one shared tall-row `TableCard` (`seller-settlements-ready-card`) with the readiness note as header that lists non-deleted `ORGAN` accounts (including deactivated `active: false` organs pending final settlement) with positive balances (`GET /v1/balances/all?userTypes=ORGAN&minBalance=1&includeDeleted=false`) and a quick `Settle` action to `/seller-settlements/new?organId=<id>`.
   - One shared `TableCard` (`seller-settlements-directory-card`) with the shared loading rows, failed state, empty state (plus a `Clear filters` action when filters are active), and pager: `Number` (`SDS-SP-0001`), `Organ`, `Reference`, `Period` (displaying inclusive calendar dates in `Europe/Amsterdam`, e.g. `1 May 2026 - 31 May 2026` when `endDate` is local midnight, or exact timestamps when non-midnight), `Status` (`Settled` / `Reversed`), `Amount` (tabular right-aligned `Money`). Ordered by `endDate DESC, id DESC` (`seller-payout-service.ts:309`).
2. **Create seller settlement workspace (`/backoffice/seller-settlements/new`):**
   - Full-page workflow (`BackofficeBreadcrumb`: `Seller settlements > New settlement`), accepting `?organId=<id>`, protected by `UnsavedChangesGuard`.
   - Two columns from `lg` (equal, 2:3 from `xl`): an `Organ & period` card with the unsettled days on the left, reference, selected period and sales preview on the right. The page fits the window (`data-viewport-fit`): the days and the preview scroll inside their cards, the overlap and period warnings stay above the days, and `Create settlement` stays in view under the preview. Below `lg` the cards stack and the page scrolls.
   - **Step 1: Organ selection & context:**
     - Pick a non-deleted `ORGAN` account (including `active: false` organs awaiting final balance sweep). Shows the organ's current balance (when `Balance:get:all:*` is granted).
   - **Step 2: Period selection (supporting both monthly continuous organs and per-activity sporadic organs):**
     - **Unsettled days (powered by `BE-seller-payout-sales-days`), the only way to choose a period:**
       - One card per calendar day (`Europe/Amsterdam`) with unpaid sales, with its unpaid total, grouped by month, oldest first. It covers all sales (`startDate` `2000-01-01`), so an old forgotten day also shows. Days that are fully paid out are left out.
       - `Whole month` on a month selects the 1st at `00:00:00` through the 1st of the next month at `00:00:00` `Europe/Amsterdam` (clamped to `now` for the current month since `endDate > new Date()` is rejected by `seller-payout-controller.ts:380`) and suggests an editable reference when untouched (e.g. `Payout May 2026`).
       - Clicking a single past day selects `[day 00:00, nextDay 00:00)` in `Europe/Amsterdam`; clicking today clamps `endDate` to `now` (per `N5`); picking two days selects the inclusive day span `[firstDay 00:00, dayAfterLast 00:00)` (clamped to `now` if today is included).
       - When the organ's latest active settlement (`GET /v1/seller-payouts?requestedById=<id>&reversed=false&take=1`) ended inside the selection and no selected unsettled day is older, `startDate` moves to that settlement's exact `endDate`. This lets sales made later on a day that was already settled be settled too.
     - **Overlap warning:** Queries `GET /v1/seller-payouts?requestedById=<id>&fromDate=<start>&tillDate=<end>&reversed=false&take=5` (so organs with >10 settlements never miss an older overlap) and warns inline with links to any overlapping active settlement before submit, while still handling concurrent `409 OVERLAPPING_WINDOW` and browser/server clock-skew `400 INVALID_DATE_RANGE` cleanly.
   - **Step 3: Live sales preview & reference:**
     - Live preview of sales in `[startDate, endDate)` from `BE-seller-payout-sales-days` (`GET /v1/seller-payouts/preview`): total incl. VAT, subtotal excl. VAT, VAT total, transaction count, per-VAT-rate breakdown (`0%`, `9%`, `21%`), and tabbed breakdowns by `Products` (keyed by `(product.id, product.revision)` with `count`, `totalExclVat`, `totalInclVat`), `Categories`, `Points of sale`, and `Containers` (`totalExclVat`, `totalInclVat` — note `count` is Products-only on `ReportResponse`, `report-response.ts:35-94`).
     - Reference input (required, trimmed, max 240 chars so `Seller payout: <reference>` fits `Transfer.description`'s 255-char column).
     - Primary `Create settlement` CTA (disabled on invalid input, future range, overlap, or EUR 0.00 sales). Redirects to `/backoffice/seller-settlements/$newId`.
3. **Seller settlement detail workspace (`/backoffice/seller-settlements/$settlementId`):**
   - Shared detail frame (`DetailPage`): `BackofficeBreadcrumb` (`Seller settlements > SDS-SP-XXXX`), title `SDS-SP-XXXX`, status badge (`Settled` or `Reversed` with `reversedAt` timestamp), and all record actions in the header:
     - `Download PDF` (`safe`; authenticated download of the current disbursement PDF, `BE-seller-payout-pdf-download`; disabled while generating, with `Downloading PDF...` in the reserved status line and the label kept).
     - `Reconcile` (`primary`; `PATCH /v1/seller-payouts/:id`, shown only when active and `can('update', 'all', 'SellerPayout', '*')`; handles `409 USER_DELETED` cleanly because `SellerPayoutResponse.requestedBy` is `BaseUserResponse` and omits `deleted` unless fetched via `User:get:all`).
     - `Reverse settlement` (`destructive`; `DELETE /v1/seller-payouts/:id`, confirmation dialog, shown only when active and `can('delete', 'all', 'SellerPayout', '*')`; pre-disabled only if secondary `User` lookup confirms `deleted === true`, and always handles `409 USER_DELETED`).
   - Loading keeps the same frame with a title skeleton and the permitted actions shown disabled; action and PDF errors show directly under the header. Not found, no access and failed loads use the shared unavailable/failed states, with the not-found title shown once.
   - **Drift callout:** On active settlements, compares `payout.amount` against the live report total (`GET /v1/seller-payouts/:id/report`). When they differ, shows a warning banner with `Settled amount`, `Live window sales`, and `Difference`; the `Reconcile` action stays in the header.
   - **Tabs (`Overview` default, `Sales breakdown`), synced to `?tab=sales`** and fitted to the window on desktop (`data-viewport-fit`), so the breakdown table scrolls inside its card. The header and drift callout stay above both tabs.
   - **Summary & metadata card (`Overview`):** Organ (link to `/users/$organId` when `User:get:all` granted; `Inactive` or `Deleted` badge when secondary `User` lookup is permitted), Organ current balance (when `Balance:get` granted), Reference, Period (`startDate` to `endDate`), Settled amount (incl. VAT), Created at, Updated at, Reversed at (when reversed).
   - **Sales breakdown card (`Sales breakdown`, with its own tabs):** `Products` (keyed by `(product.id, product.revision)`, with `Qty`, `Excl. VAT`, `Incl. VAT`), `VAT`, `Categories`, `Points of sale`, `Containers` (`Excl. VAT`, `Incl. VAT`, with top-level `transactionCount`). On reversed settlements, displays a clear notice explaining that sales were unlinked on reversal and points to the preserved historical PDF version(s) (`N5`).
   - **PDF versions card (`Overview`):** Lists stored versions from `GET /v1/seller-payouts/:id/report/pdfs` (newest first, with version ID and `createdAt`), each with an authenticated `Download` button (`GET /v1/seller-payouts/:id/report/pdfs/:pdfId/download`). Kept visible on reversed settlements (with a note that no new PDF can be generated after reversal).

### Out of scope

- Real-world SEPA bank transfer execution or bank reconciliation (treasurer executes the bank transfer externally).
- Member balance withdrawal requests (`backoffice/member-payouts`, shipped in PR #633).
- Editing or deleting individual sales transactions (`backoffice/transactions-transfers`; note paid-out sales are locked server-side until reversed).
- Ad-hoc organ sales report PDFs outside a settlement (`GET /v1/users/:id/transactions/sales/report/pdf`).
- Frontend HTML-to-PDF rendering (backend `SellerPayoutPdfService` / `pdf-compiler` is the sole PDF generator).

## 4. Acceptance Scenarios

Every scenario maps 1-to-1 to a Playwright test in `e2e/specs/backoffice/seller-settlements.spec.ts`.

### Story S1: A treasurer filters seller settlements by organ, date overlap, reference, and reversed state, and the view survives reload
- **Actor:** `treasurer` (`MEMBER` with custom `SudoSOS - BAC PM` role holding `SellerPayout:get/create/update/delete:all:*`, `User:get:all:['id','firstName','lastName']`, `Balance:get:all:*`)
- **Precondition (Scenario CLI):** Two organs (`BAC` and `I.V.V.`) with settled payouts across March, April, and May 2026 plus one reversed payout for `I.V.V.` and enough rows to paginate (`pageSize=5`).
- **Action:** Open `/backoffice/seller-settlements`, inspect default `endDate DESC, id DESC` ordering, filter by organ (`I.V.V.`), filter by reference (`Borrel`), toggle Active vs. Reversed status, filter by an overlapping date range, paginate to page 2, reload, and press browser Back.
- **Visible outcome:** Each filter narrows the table accurately, URL search params stay in sync across reload and Back, and `Clear filters` restores the full list.
- **Backend side effect:** Read-only; `GET /v1/seller-payouts` receives the expected filter and pagination query params.

### Story S2: A treasurer creates a monthly settlement for a continuously selling organ (BAC)
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** Active `ORGAN` `BAC` with sales on multiple days in May 2026 across 9% and 21% VAT products totaling EUR 145.50 (balance EUR 145.50), plus a prior April 2026 settlement ending `2026-05-01T00:00:00+02:00`.
- **Action:** Open `/backoffice/seller-settlements/new`, pick `BAC`, click `Whole month` at May 2026, inspect the live sales preview (products, VAT, POS, containers, total EUR 145.50), confirm the reference `"Payout May 2026"`, and click `Create settlement`.
- **Visible outcome:** Redirects to `/backoffice/seller-settlements/<id>` showing `SDS-SP-XXXX`, `Payout May 2026`, `Settled` badge, amount EUR 145.50, period `1 May 2026 - 31 May 2026`, and organ balance EUR 0.00.
- **Backend side effect:** `SellerPayout` created for `BAC` with `amount = 14550`, debit `Transfer` (`from = BAC`, `to = null`, `createdAt = endDate`, `description = "Seller payout: Payout May 2026"`), all May `SubTransaction` rows linked (`sellerPayoutId = payout.id`), `seller_payout.create` audit entry written, stored PDF version created, and `verify-balances` passes with zero drift.

### Story S3: A treasurer creates a per-activity settlement for a sporadic organ (I.V.V.) by picking one of the unsettled days
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** Active `ORGAN` `I.V.V.` with a prior settled payout ending `2026-09-30T22:00:00.000Z`, zero sales on Oct 1-13, sales of EUR 68.00 on `2026-10-14` (Borrel), and zero sales on Oct 15-20; also a deactivated (`active: false`) organ `Old Committee` with EUR 19.00 balance awaiting final settlement.
- **Action:** Open `/backoffice/seller-settlements/new`, verify `Old Committee` (`active: false`, non-deleted) appears in the organ picker, pick `I.V.V.`, see `14 Oct 2026` (EUR 68.00) in the unsettled days, click `14 Oct 2026`, enter `"Sales I.V.V Borrel October"`, and submit.
- **Visible outcome:** Preview updates to EUR 68.00 for `[2026-10-14 00:00, 2026-10-15 00:00)` (`Europe/Amsterdam`); submitting creates the settlement and navigates to its detail page.
- **Backend side effect:** `SellerPayout` created for `I.V.V.` covering Oct 14 (`amount = 6800`), debit transfer posted, Oct 14 sales linked, and `I.V.V.` balance debited by EUR 68.00.

### Story S4: Invalid input and overlapping settlement windows are rejected cleanly
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** Active `ORGAN` `BAC` with an existing active settlement covering May 2026, a later unsettled sale on 20 May 2026, and a `MEMBER` account `Alice`.
- **Action:** Open `/backoffice/seller-settlements/new`; verify `Alice` (`MEMBER`) is excluded from the organ picker; pick `BAC`; test blank reference, no selected days, and 20 May 2026, which overlaps the May settlement (including a concurrent overlap arranged via Scenario CLI right before submit).
- **Visible outcome:** Client validation prevents invalid submissions with inline errors; a concurrent overlap returns `409 OVERLAPPING_WINDOW` and displays an inline alert while keeping the typed reference and dates intact.
- **Backend side effect:** Zero new `SellerPayout` rows or transfers created.

### Story S5: A treasurer inspects a settlement detail page, sales breakdowns, and drift warning
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** An active settlement for `BAC` over May 2026 whose snapshotted amount is EUR 100.00 while an unlinked sale of EUR 12.50 exists in the same window (creating EUR 12.50 live drift), with a product sold across two revisions.
- **Action:** Open `/backoffice/seller-settlements/<id>`, inspect metadata, switch across `Products` (verifying both product revisions render cleanly), `VAT`, `Categories`, `Points of sale`, and `Containers` breakdown tabs, and inspect the drift warning banner. Also navigate to `/backoffice/seller-settlements/999999`.
- **Visible outcome:** Drift banner shows settled EUR 100.00 vs. live EUR 112.50 (+EUR 12.50) with `Reconcile` in the header; all five report tabs render accurate EUR figures; unknown ID renders the not-found state.
- **Backend side effect:** Read-only.

### Story S6: A treasurer reconciles a drifted settlement and verifies the updated transfer and new PDF version
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** The drifted settlement from `S5` (settled EUR 100.00, live EUR 112.50 with an unlinked EUR 12.50 sale, 1 stored PDF version), plus a settlement for a soft-deleted organ.
- **Action:** Click `Reconcile`, confirm reconciliation (and updated reference), and save; also probe `PATCH /v1/seller-payouts/<deletedOrganPayoutId>` via API.
- **Visible outcome:** Drift banner disappears, settled amount updates to EUR 112.50, organ balance decreases by an additional EUR 12.50, and the PDF versions list shows 2 stored versions (newest first, because the newly linked sale changed printed PDF parameters).
- **Backend side effect:** `SellerPayout.amount` and `Transfer.amountInclVat` both equal `11250`, the unlinked sale is now linked (`SubTransaction.sellerPayoutId = payout.id`), `seller_payout.update` audit entry is written, a second `SellerPayoutPdf` row exists, `PATCH` on the deleted organ returns `409 USER_DELETED`, and `verify-balances` passes.

### Story S7: A treasurer reverses a settlement, unlocking its sales and window while preserving history and PDFs
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** An active settlement for `I.V.V.` covering Oct 14 (EUR 68.00) with 1 stored PDF version, plus a second settlement whose organ was subsequently soft-deleted.
- **Action:** Open the active settlement, click `Reverse settlement`, cancel once to confirm dismissal, then confirm reversal. Also probe `DELETE` on the deleted organ's settlement (`409 USER_DELETED`) and on the already-reversed settlement (`409 SELLER_PAYOUT_REVERSED`).
- **Visible outcome:** Status changes to `Reversed` with `reversedAt`, `Reconcile` and `Reverse settlement` buttons disappear, the stored PDF remains downloadable, and the treasurer can immediately create a replacement settlement for `I.V.V.` over Oct 14.
- **Backend side effect:** Original `SellerPayout` row and `SellerPayoutPdf` remain intact, reversal `Transfer` (`reversedBy`) is created dated `now` crediting EUR 68.00 back to `I.V.V.`, all `SubTransaction.sellerPayoutId` links are cleared to `null`, `seller_payout.delete` audit entry is recorded, and `verify-balances` passes.

### Story S8: A treasurer downloads the current disbursement PDF and historical PDF versions via authenticated endpoints
- **Actor:** `treasurer`
- **Precondition (Scenario CLI):** An active settlement with 2 stored PDF versions, a reversed settlement with 1 stored PDF, and a settlement reversed before any PDF existed.
- **Action:** Download the current PDF via `Download PDF` and an older version from the PDF versions card; probe unauthenticated `GET` (`401`) and current-PDF download on the reversed-without-PDF payout (`409 SELLER_PAYOUT_REVERSED`).
- **Visible outcome:** Both browser downloads succeed with valid `%PDF-` bytes and expected filenames.
- **Backend side effect:** Authenticated streaming only; `/static/sellerPayouts` is removed.

### Story S9: Permissions gate navigation, actions, organ-scoped reads, secondary queries, and direct API calls
- **Actor:** (a) Plain `MEMBER` (no backoffice access), (b) `MEMBER` with `Seller` role (member of `BAC`, NOT member of `I.V.V.`), (c) custom read-only `SellerPayout:get:all:*` role (no `User:get`, no `Balance:get`).
- **Precondition (Scenario CLI):** Active settlements for `BAC` and `I.V.V.` plus a historical settlement for a soft-deleted organ.
- **Action:** Sign in as each actor, inspect sidebar navigation, open `/backoffice/seller-settlements` and detail pages, record outgoing `/v1/` requests, and probe forbidden API calls.
- **Visible outcome:**
  - Plain member sees `No backoffice access` and gets `403` on all `/v1/seller-payouts*` endpoints.
  - Read-only `get:all:SellerPayout` role views directory, detail, report, and PDF downloads (including the deleted organ's historical settlement) with zero `New`/`Reconcile`/`Reverse` controls and zero `/v1/users` or `/v1/balances` 403 requests.
  - `Seller` organ member (`N1`): auto-scopes to `BAC` (never firing an unfiltered `GET /v1/seller-payouts` or `/v1/users` picker query), sees no write buttons, can download `BAC` PDFs, and gets `403` on `I.V.V.`, unknown IDs, deleted-organ IDs, and all `POST`/`PATCH`/`DELETE` mutations.
- **Backend side effect:** All unauthorized requests return `403 INSUFFICIENT_PERMISSIONS`.

### Story S10: Maintenance blocks ordinary sessions while an override administrator keeps working
- **Actor:** `treasurer` (ordinary session) and `LOCAL_ADMIN` (`overrideMaintenance: true`)
- **Precondition (Scenario CLI):** An active settlement for `BAC`.
- **Action:** Enable maintenance mode via `set-maintenance true`, reload as `treasurer`, probe `GET /v1/seller-payouts` (`503`), then sign in as `LOCAL_ADMIN` and inspect/download the settlement.
- **Visible outcome:** Treasurer sees the maintenance screen; `LOCAL_ADMIN` continues viewing and managing settlements normally.
- **Backend side effect:** Maintenance mode restored to `false` in `finally`.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Default `Seller` holds `SellerPayout:get:organ:*` AND `User:get:all:['*']` (`default-roles.ts:248-251`), and `SellerPayoutController.getRelation` (`seller-payout-controller.ts:487-498`) already grants organ members read access to their own organ's payouts, reports, and PDFs (returning `403` on unfiltered list or unknown IDs), whereas `canOpenSellerSettlements` (`packages/api/src/backoffice-access.ts:88`) currently checks `get:all` or `create:all`. | Enable read-only `organ` access in `backoffice/seller-settlements` for `Seller` organ members (auto-scoped to `session.organs`, never firing unfiltered list calls) and narrow the admin gate to `get:all` (dropping `create:all` without `get:all`). | **Yes (2026-12-23):** enable read-only `organ` access for `Seller` members and narrow admin gate to `get:all`. |
| `N2` | Showing which days had unpaid sales for per-activity organs like I.V.V. has no backend daily breakdown today (`report-service.ts:340-390`), `GET /v1/transactions` returns whole-transaction totals across all organs, and `GET /v1/users/:id/transactions/sales/report` requires `Transaction:get` rather than `SellerPayout` permissions (`user-controller.ts:360-366`). Also, clicking today's day card hits `endDate > new Date()` (`seller-payout-controller.ts:380`). | Add `GET /v1/seller-payouts/preview` (gated on `SellerPayout:create:all` / `get:all`) returning the sales report plus `days[]` (`YYYY-MM-DD` in `Europe/Amsterdam` with paid/unpaid counts and totals), and clamp same-day selection `endDate` to `now` so a borrel earlier today can be settled right away. | **Yes (2026-12-23):** add `GET /v1/seller-payouts/preview` with daily buckets (`BE-seller-payout-sales-days`) and clamp same-day selection to `now`. |
| `N3` | `POST /v1/seller-payouts` accepts any non-deleted non-POS `UserType` (even though `ContainerService.createContainer` at `container-service.ts:218` technically permits non-`ORGAN` container owners), allows EUR 0.00 windows, `startDate === endDate`, and >240-char `reference` (overflowing `Transfer.description` with 500), and `PATCH` does not guard `requestedBy.deleted` (`seller-payout-service.ts:141-266`). | Harden on `develop` (`BE-seller-payout-validation`): restrict payee strictly to `ORGAN`, require `startDate < endDate`, non-empty `reference` <= 240 chars, reject EUR 0.00 windows (`400`), and reject `PATCH` on soft-deleted organs with `409 USER_DELETED` (matching `DELETE`). | **Yes (2026-12-23):** restrict to `ORGAN` (including `active: false` non-deleted organs), reject EUR 0.00 / empty windows, and return `409 USER_DELETED` on `PATCH`. |
| `N4` | `SellerPayoutPdfService.getParameters` (`seller-payout-pdf-service.ts:63-80`) computes PDF totals exclusively from `SellerPayoutReportService` (linked `SubTransaction` rows) and ignores `payout.amount`, so a manual `PATCH` amount edit creates no new PDF version (same hash, `pdf-service.ts:161-165`) and leaves the PDF disagreeing with `payout.amount` and `Transfer.amountInclVat`. Also `UpdateSellerPayoutRequest` (`seller-payout-request.ts:43-50`) omits `reference` despite entity JSDoc (`seller-payout.ts:62`). | Make `PATCH /v1/seller-payouts/:id` reconcile-only (server links any unlinked window sales and recomputes `amount` from linked sales so PDF, payout, and transfer ALWAYS agree) plus optional `reference` (updating `Transfer.description` and storing a new PDF version). | **Yes (2026-12-23):** make `PATCH` reconcile-only (recomputing `amount` from linked sales) plus optional `reference` edit. |
| `N5` | `GET /v1/seller-payouts/:id/report/pdf` still returns `{ pdf: downloadName }` served from unauthenticated `/static/sellerPayouts` (`index.ts:287`), `SellerPayoutPdfService` uses server-local `toLocaleDateString('nl-NL')` (shifting CET/CEST midnight back a day on UTC servers, `seller-payout-pdf-service.ts:76-77`), and `GET /v1/seller-payouts/:id/report` always runs live `SalesReportService` even on reversed payouts (`seller-payout-controller.ts:207`). | Replace `/report/pdf` with authenticated `GET /v1/seller-payouts/:id/report/pdf/download` and remove `/static/sellerPayouts` (`BE-seller-payout-pdf-download`); fix PDF dates to `Europe/Amsterdam` (with inclusive end date); and keep detail on live-report tabs + drift banner (with reversed-payout notice pointing to historical PDFs) without blocking on a separate linked-report endpoint. | **Yes (2026-12-23):** ship authenticated `/report/pdf/download` + `Europe/Amsterdam` PDF dates; keep live-report tabs + drift banner (no extra linked-report blocker). |

## 6. API & Data Contract

- **Generated hooks (`packages/api/src/generated/`):** `getAllSellerPayouts`, `getSingleSellerPayout`, `createSellerPayout`, `updateSellerPayout`, `deleteSellerPayout`, `getSellerPayoutReport`, `getSellerPayoutReportPdfs`, `downloadSellerPayoutReportPdfVersion`, plus the new preview/sales-days and current-PDF download operations once backend PRs land and `@sudosos/api` is regenerated.
- **Domain module (`packages/api/src/domains/seller-payouts.ts`):**
  - All money/report reads use `staleTime: 0`.
  - Queries: `useSellerPayoutsList`, `useSellerPayout`, `useSellerPayoutReport`, `useSellerPayoutPdfVersions`, `useSellerPayoutPreview` (sales report + daily activity strip).
  - Mutations: `useCreateSellerPayout`, `useUpdateSellerPayout`, `useDeleteSellerPayout`, `useDownloadSellerPayoutPdf`, `useDownloadSellerPayoutPdfVersion`.
  - **Query invalidation:** Create, update, and delete (reverse) all invalidate `getAllSellerPayouts`, `getSingleSellerPayout`, `getSellerPayoutReport`, `getSellerPayoutReportPdfs`, the organ's balance (`getBalanceId`), global balances (`getAllBalance`), the organ's financial mutations (`getUsersFinancialMutations`), and transfer queries (`getAllTransfers`, `getTransferSummary`).
- **Form schemas (feature-local Zod):**
  - Create: `requestedById` positive integer (`ORGAN`); `reference` trimmed string `1..240`; `startDate` and `endDate` valid ISO timestamps with `startDate < endDate <= now`.
  - Reconcile / Edit (`N4`): optional `reference` trimmed `1..240`; `amount` is recomputed server-side from linked sales (reconcile-only).
- **Search params & pure helpers (`hooks/seller-settlements.pure.ts`):**
  - Number formatter: `formatSellerPayoutNumber(id)` -> `SDS-SP-${String(id).padStart(4, '0')}`.
  - `Europe/Amsterdam` calendar-month and inclusive-day <-> exclusive-ISO-boundary converters (handling CET/CEST DST transitions accurately via `Intl.DateTimeFormat`).
  - Default monthly reference generator (`Payout <Month> <Year>` / `Uitbetaling <maand> <jaar>`).
  - Drift calculator (`liveTotalInclVat - payout.amount.amount`).
  - Typed TanStack Router search params parser/serializer (`organId`, `q`, `status`, `from`, `till`, `page`, `pageSize`).
- **Shared UI reused (no new `@sudosos/ui` primitives required):** `DetailPage` (frame, actions, unavailable/failed states), `PageHeader`, `Card`, `TableCard`, `Badge`, `Money`, `Tabs`, `Combobox`, `Dialog`, `Alert`, `EmptyState`, `Skeleton`, `Button`, `FormField`, `Input`, `Select`, `BackofficeBreadcrumb`, `UnsavedChangesGuard`.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on this spec; confirmed findings folded in and all `N1`-`N5` Maintainer Nuance Questions resolved (2026-12-23).
- [x] Stage A spec PR merged on `next` (PR #640).
- [x] Tier 1 backend blockers (`BE-seller-payout-pdf-download` #658, `BE-seller-payout-sales-days` #659, `BE-seller-payout-validation` #660, `BE-transfer-reverse-balance-cache` #661, plus `BE-seller-payout-reversed-report` #663) fixed on `develop`, synced to `next`, `@sudosos/api` regenerated, and wired into the slice.
- [x] `canOpenSellerSettlements` updated per `N1` with `backoffice-access.test.ts` and `specs/backoffice/shell.md` synced.
- [x] Scenario CLI helpers added in `backend/cli/scenario/backoffice-seller-settlements.ts` and `scripts/verify.mjs` cleans up newly created files in `backend/data/seller_payouts`.
- [x] Playwright specs in `e2e/specs/backoffice/seller-settlements.spec.ts` map 1:1 to `S1`-`S10` with ARIA handles, balance invariant checks, and proof screenshots.
- [x] Unit tests cover `*.pure.ts`, API domain hooks, components, and views, plus Storybook a11y & loading-to-loaded geometry stories.
- [x] `pnpm check`, `pnpm build:apps`, and `pnpm verify backoffice/seller-settlements` pass cleanly.
- [x] [Project #14](https://github.com/orgs/GEWIS/projects/14) lists this slice as `Verified`.

## 8. Backend Defects Observed (Perfect-World Policy)

All defects below are logged in `specs/BACKEND_ISSUES.md`.

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Proposed Fix (`develop` PR) |
|---|---|---|---|
| `BE-seller-payout-pdf-download` | Blocker | `GET /v1/seller-payouts/:id/report/pdf` returns `{ pdf: downloadName }` served unauthenticated from `/static/sellerPayouts` (`backend/src/index.ts:287`, `seller-payout-controller.ts:220-262`), and `SellerPayoutPdfService.getParameters` (`seller-payout-pdf-service.ts:76-77`) formats dates in server timezone instead of `Europe/Amsterdam`. | Replace `/report/pdf` with authenticated `GET /v1/seller-payouts/:id/report/pdf/download` streaming `application/pdf`, remove `/static/sellerPayouts`, and format PDF dates in `Europe/Amsterdam`. |
| `BE-seller-payout-sales-days` | Blocker | No endpoint returns per-day paid/unpaid sales counts and totals for an organ, and `/users/:id/transactions/sales/report` requires `Transaction:get` instead of `SellerPayout` permissions (`report-service.ts:340-390`, `user-controller.ts:360-366`). | Add `GET /v1/seller-payouts/preview` (gated on `SellerPayout:create:all` / `get:all`) returning the sales report plus `days[]` grouped by `Europe/Amsterdam` calendar day with paid vs. unpaid counts and totals. |
| `BE-seller-payout-validation` | Blocker | `POST /v1/seller-payouts` allows `startDate === endDate` (over-matches touching windows in `query-filter.ts:207-219`), non-`ORGAN` payees, EUR 0.00 windows, and blank or >240-char `reference` (overflows `Transfer.description` with 500); `PATCH` ignores `requestedBy.deleted` (mutating closed organ balances), accepts negative/non-EUR/invalid-precision `amount` (500), omits `reference`, and leaves `SellerPayoutPdfService` ignoring `entity.amount`; Swagger 400 omits `ValidationResponse` (`seller-payout-controller.ts:350-442`, `seller-payout-service.ts:141-266`, `seller-payout-pdf-service.ts:63-80`). | Add request validators, enforce payee type (`N3`), `startDate < endDate`, non-empty `reference` <= 240 chars, positive window amount, `409 USER_DELETED` on `PATCH`, reconcile/reference semantics (`N4`), and Swagger union 400 responses. |
| `BE-transfer-reverse-balance-cache` | Blocker | `TransferService.reverseTransfer` (`backend/src/service/transfer-service.ts:619-650`, invoked by `SellerPayoutService.deleteSellerPayout` at `seller-payout-service.ts:273-283`) saves the reversal transfer without calling `clearBalanceCache(partyIds)`, leaving cached `balance` rows stale after payout reversal until another write runs. | Call `new BalanceService(this.manager).clearBalanceCache(partyIds)` inside `TransferService.reverseTransfer` (or `invalidateBalanceCaches` in `deleteSellerPayout`). |
| `BE-seller-payout-list-filters` | Hardening | `parseSellerPayoutFilters` throws 500 instead of `400 INVALID_FILTER` (`seller-payout-controller.ts:137-146`), `fromDate > tillDate` silently inverts the range (`query-filter.ts:207-219`), and `GET /seller-payouts` lacks `reference` search and `reversed` filters (`seller-payout-filters.ts:28-33`; Swagger descriptions fixed in PR #650). | Catch filter parse errors and `fromDate > tillDate` as `400 INVALID_FILTER`, and add `reference` search and `reversed` (`boolean`) filters. |
| `BE-seller-payout-reversed-report` | Hardening | `GET /v1/seller-payouts/:id/report` always runs live `SalesReportService` even on reversed payouts (showing a replacement payout's sales) and does not expose linked-sales totals alongside live totals (`seller-payout-controller.ts:207-212`). | Return linked-sales metadata or guard reversed-payout reports cleanly (scope per `N5`). |
