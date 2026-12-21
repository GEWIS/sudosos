# Slice: `backoffice/invoices`

- **App / Domain**: `backoffice` / Money In
- **Route(s)**: `/backoffice/invoices`, `/backoffice/invoices/new`, `/backoffice/invoices/$invoiceId`, plus `Invoicing` tab on `/backoffice/users/$userId`
- **Status**: Stage A (Signed off 2026-12-21; waiting on backend Tier 1/2 PRs on `develop` before Stage B)
- **Owner**: `@JustSamuel`
- **Backend controllers**: `InvoiceController` (`/v1/invoices`), `TransactionController` (`/v1/transactions?invoiceId=`), `UserController` (`/v1/users`, read for recipient picker)
- **Reference docs**: `backend/docs/content/general/1-core-concepts.md` (§3.5), `backend/docs/content/general/2-key-workflows.md` (§2.5, §2.10), `docs/backend-nuance-audit.md` (§4), `docs/frontend-architecture.md` (§4), `docs/design/DESIGN.md`, `docs/frontend-decisions.md`

---

## 1. User Jobs & Scope

An invoice in SudoSOS is a bank-transfer top-up with a paper trail: creating an invoice links one or more uninvoiced `SubTransactionRow`s to the invoice and immediately posts a `void -> user` transfer (`Invoice.transfer`) crediting the recipient's SudoSOS balance. Deleting (cancelling) an invoice posts a `user -> void` reversal transfer (`Invoice.creditTransfer`, category `CREDIT_INVOICE`), snapshots the line items into `DeletedInvoiceEntry` so the historical document remains intact, and clears `SubTransactionRow.invoiceId` so the underlying transactions can be edited, deleted, or re-invoiced.

### Invisible server-side side effects

- **Settled fines (`TransferSubscriber.afterInsert`, `backend/src/subscriber/transfer-subscriber.ts:34-43`):** Creating an invoice runs `DebtorService.clearSettledFines([toId])`, clearing `User.currentFines` if the credit brings the recipient's balance `>= 0`. Cancelling an invoice (`toId: 0`) never restores cleared fines. (Disallowing `amount` edits on `PATCH` per `N3` eliminates the old `manager.update` bypass of `TransferSubscriber`.)
- **Inactive notification reset (`TransferService.createTransfer`, `backend/src/service/transfer-service.ts:190-209`):** Both invoice creation and cancellation reset `User.inactiveNotificationSend = false`.
- **VAT declarations (scheduled for removal, `BE-remove-vat-declaration`):** The legacy `GET /v1/vatgroups/declaration` endpoint (`backend/src/service/vat-group-service.ts:247`) currently excludes rows where `str.invoiceId IS NOT NULL`, but cannot filter by organ and is slated for removal on `develop`.

### In scope

1. **Invoices directory (`/invoices`)**: Server-paginated table of all invoices with search by reference or description (`BE-invoice-list-filters`), state filter (`CREATED`, `SENT`, `PAID`, `DELETED`), recipient (`toId`) filter (supporting historical soft-deleted recipients via `deleted` query option on `GET /v1/users` when searching), and inclusive date range mapped to `fromDate` (inclusive) / `tillDate` (exclusive next calendar day in `Europe/Amsterdam`). Columns: `Reference`, `Recipient`, `Description`, `Date`, `State`, `Total` (tabular right-aligned `Money`). Surfaces a quiet, collapsible drift banner when `GET /v1/invoices/drift` reports historical invoices whose transfer amount diverges from their line-item sum (or reversal transfer).
2. **Create invoice workspace (`/invoices/new`)**: Full-page workflow allowing admins to:
   - Pick a recipient (`User` picker showing account type quietly, allowing both `active: true` and `active: false` alumni/inactive accounts, while excluding `deleted: true`, `POINT_OF_SALE`, `ORGAN`, and `INTEGRATION`; `user-service.ts:280,289`, `transfer-service.ts:425-427`) and auto-populate billing address defaults (`street`, `postalCode`, `city`, `country`, plus `addressee` derived from `${firstName} ${lastName}`) from `GET /v1/invoices/users/:id` when the recipient is an `INVOICE` account. Offers an inline deferred `Checkbox` to save updated address defaults on submit (preserving `automatic`).
   - Query uninvoiced non-terminal purchases for that recipient over a date range via `GET /v1/invoices/eligible-transactions` (defaulting `fromDate` to start of current month and omitting `tillDate` for "up to now", or mapping an inclusive user-picked end date to the next calendar day in `Europe/Amsterdam` because backend `tillDate` is strict `<`; `query-filter.ts:127-140`, `transaction-service.ts:1007-1009`), inspect each transaction's date, seller/container, and line items, and select which transactions to include.
   - Review the live per-VAT-rate breakdown (`0% / None`, `9%`, `21%`, using per-unit rounding matching `ReportService` / SellerPayouts and `InvoicePdfService`), subtotal excl. VAT, VAT total, and locked total incl. VAT (derived directly from the selected transactions' sum per `N3`) before submitting.
   - Complete invoice metadata (`reference`, `date`, `description`, `addressee`, optional `attention`, `street`, `postalCode`, `city`, `country`), optionally preview the exact compiled PDF before committing via `POST /v1/invoices/preview` (zero DB/disk writes), and submit via `POST /v1/invoices`. Protected by `UnsavedChangesGuard`.
3. **Invoice detail workspace (`/invoices/$invoiceId`)**: Uses `BackofficeBreadcrumb` (`Invoices > <reference>`), displays status badge (`Created`, `Sent`, `Paid`, `Deleted`) and top-level actions (`Download PDF`, secondary `Regenerate PDF` calling `GET /v1/invoices/:id/pdf?force=true`, monotonic state transition buttons `Mark as sent` / `Mark as paid`, and `Cancel invoice` confirmation dialog). Two tabs:
   - **Overview**: 2-column layout. Left card: editable metadata & recipient address form (`PATCH /v1/invoices/:id`, no `amount` edit per `N3`, `UnsavedChangesGuard`, bottom-right `Save changes`, read-only once `PAID` or `DELETED`). Right card: recipient link (`/users/$userId` when `User:get:all:['id','firstName','lastName']`), issue date & 30-day due date (derived in local calendar days matching `InvoicePdfService`), status + `changedBy`, transfer & credit-transfer summary, VAT summary, and drift callout if a historical invoice's `totalInclVat` differs from its line-item sum.
   - **Entries**: Line-items table (`Description`, `Qty`, `VAT rate`, `Unit price`, `Line total`, stably ordered) + per-VAT-rate breakdown matrix. On active invoices, lists source transactions (via `GET /v1/transactions?invoiceId=<id>`, documented in Tier 1 `BE-invoice-list-filters`) when the caller holds `Transaction:get:all:*`. On `DELETED` invoices, renders the preserved `DeletedInvoiceEntry` snapshot with a clear notice that the invoice was cancelled and underlying transactions were released.
4. **`Invoicing` tab on `/backoffice/users/$userId` (`InvoiceUser` billing defaults)**: Shown on `UserDetailView` when `user.type === 'INVOICE'` and the caller holds `Invoice:get:all:*` (fulfilling the deferral in `specs/backoffice/users.md` and enabling admins to configure billing addresses and `automatic` invoicing directly on an account without creating an invoice). Reuses a shared `InvoiceUserDefaultsForm` (`street`, `postalCode`, `city`, `country`, and `Automatic invoicing` `Checkbox`, `UnsavedChangesGuard`, bottom-right `Save changes`, plus `Clear billing details` via `DELETE /v1/invoices/users/:id` when `Invoice:delete:all:*`).
5. **Backend PDF download & pre-create preview (`GET /v1/invoices/:id/pdf` & `POST /v1/invoices/preview`, sole PDF solution)**: Built-in backend `pdf-compiler` (`InvoicePdfService`, HTML-to-PDF) is the sole source of truth for official GEWIS BAC invoice PDFs (no external `pdf-gen` microservice and no duplicated React print templates). `BE-invoice-pdf-hardening` adds stateless pre-create PDF preview (`POST /v1/invoices/preview`), authenticated download on existing invoices, `DELETED` watermark + hash reset on cancellation, and historical drift reconciliation on the backend PDF.

### Out of scope

- Frontend PDF generation or duplicated printable HTML templates (backend `pdf-compiler` is the sole PDF solution per `N2` and `docs/frontend-decisions.md`).
- Member self-service invoice viewing (`Invoice:get:own:*` for `UserType.INVOICE` accounts belongs to `wallet`, not Backoffice; `canOpenInvoices` enforces `all` scope).
- Managing `InvoiceUser` defaults for `ORGAN` accounts (backend permits `ORGAN` on `GET`/`PUT /v1/invoices/users/:id` per `BE-invoice-user-type-mismatch`, but `TransactionService.verifyTransaction` at `transaction-service.ts:535` blocks `ORGAN` accounts from buying transactions).
- Editing or deleting individual transactions (belongs to `backoffice/transactions-transfers`; note that invoiced transactions are locked server-side until their invoice is deleted).
- Email delivery of invoices (SudoSOS has no invoice email channel).

---

## 2. Auth Surface & Account-State Eligibility

All `/v1/invoices*` routes use default `RestrictionMiddleware` rules (`backend/src/controller/invoice-controller.ts:110-177`, `backend/src/middleware/restriction-middleware.ts:106-159`): `503 MAINTENANCE_MODE` (unless `overrideMaintenance`), `403 LESSER_TOKEN_FORBIDDEN` for POS lesser tokens, and `403 TOS_NOT_ACCEPTED` if the caller has not accepted the current ToS.

Access in Backoffice is driven strictly by flattened JWT permission rows, never hardcoded role names (in code, only `Super admin` holds `Invoice:*:all:*`; custom DB roles such as `SudoSOS - *` live only in the database and `SudoSOS - BAC` holds zero permissions per `docs/backend-nuance-audit.md` §4).

| Surface / Action | Backend Endpoint | Required Policy | Default Role Grants | Account-State & Edge Rules |
|---|---|---|---|---|
| Open Invoices nav & route | Client gate (`canOpenInvoices`) | `Invoice:get:all:*` OR `Invoice:create:all:*` | `Super admin` | Excludes `Invoice` role (`Invoice:get:own:*` only), `User`, and `Seller` (`packages/api/src/backoffice-access.ts`). |
| List & filter invoices | `GET /v1/invoices` | `Invoice:get:all:*` | `Super admin` | Requires `get:all`; `fromDate` inclusive (`>=`), `tillDate` exclusive (`<`); pagination `take` default 25, max 500. |
| Drift check banner | `GET /v1/invoices/drift` | `Invoice:get:all:*` | `Super admin` | Unpaginated; skipped if caller lacks `Invoice:get:all:*` (e.g. create-only role). |
| View single invoice | `GET /v1/invoices/:id` | `Invoice:get:<own\|all>:*` | `Super admin` (`all`), `Invoice` (`own`) | Backoffice route requires `canOpenInvoices`; `returnEntries` defaults to `true`. `getRelation` returns `'all'` on unknown ID (`invoice-controller.ts:667`). |
| Download / regenerate invoice PDF | `GET /v1/invoices/:id/pdf` (and authenticated download per `BE-invoice-pdf-hardening`) | `Invoice:get:<own\|all>:*` (`all` when `force=true`) | `Super admin` (`all`), `Invoice` (`own` without `force`) | Uses backend `pdf-compiler` (`InvoicePdfService`). `Regenerate PDF` passes `force=true` (`all` only). Returns `502 PDF_SERVICE_FAILED` if compilation fails. |
| Preview draft invoice PDF | `POST /v1/invoices/preview` (`BE-invoice-pdf-hardening`) | `Invoice:create:all:*` | `Super admin` | Accepts `CreateInvoiceRequest`, compiles in memory via `PdfService.pdf()` (or `PdfService.output` with optional `?fileType=HTML`) using a `DRAFT` sequence placeholder; zero DB writes, zero transfers, zero stored files. Returns `application/pdf` (or `502 PDF_SERVICE_FAILED`). |
| Eligible transactions discovery | `GET /v1/invoices/eligible-transactions` | `Invoice:get:all:*` | `Super admin` | Returns uninvoiced non-terminal `TransactionResponse[]` (`withDeleted: true`, excluding `paidByTerminal` and partially-invoiced rows after `BE-invoice-validation-and-errors`). Does not require `Transaction:get:all:*` separately. |
| Recipient search picker & user link | `GET /v1/users` | `User:get:all:['id', 'firstName', 'lastName']` | `Super admin`, `Seller`, `Point of Sale` | Create picker includes `active: false` (alumni/inactive) and excludes `deleted: true`, `POINT_OF_SALE`, `ORGAN`, and `INTEGRATION`. Never depends on `user.email` (redacted when `canSeeEmail` is false, `user-controller.ts:501`). Falls back gracefully if caller lacks `User:get:all`. |
| Read / upsert / delete billing defaults (inline + User detail `Invoicing` tab) | `GET`/`PUT`/`DELETE /v1/invoices/users/:id` | `Invoice:get:all:*` / `Invoice:update:all:*` / `Invoice:delete:all:*` | `Super admin` | Backend allows `UserType.INVOICE` (and `ORGAN`); UI exposes for `UserType.INVOICE`. `404 INVOICE_USER_NOT_FOUND` treated as empty defaults. `PUT` requires `automatic: boolean`. |
| Create invoice | `POST /v1/invoices` | `Invoice:create:all:*` | `Super admin` | Creates `void -> user` credit `Transfer` (triggers `clearSettledFines` + resets `inactiveNotificationSend`), locks `SubTransactionRow`s (`invoiceId`). `amount` must match the selected transactions' sum (`N3`); `paidByTerminal` rejected (`N4`); stale member ToS allowed (`BE-invoice-tos-block`). |
| Edit invoice / change state | `PATCH /v1/invoices/:id` | `Invoice:update:all:*` | `Super admin` | Blocked when current state is `PAID` or `DELETED`, or `state === currentState`. Monotonic `CREATED -> SENT -> PAID`, no `state: 'DELETED'` (`BE-invoice-delete-paid-guard`), no `amount` edits (`N3`). |
| Cancel / delete invoice | `DELETE /v1/invoices/:id` | `Invoice:delete:all:*` | `Super admin` | Posts `user -> void` `creditTransfer`, snapshots `DeletedInvoiceEntry`, clears `SubTransactionRow.invoiceId`, resets `InvoicePdf.hash`. Refuses `PAID` (`400`) and soft-deleted recipients (`409`) after `BE-invoice-delete-paid-guard`. |
| Active invoice source transactions | `GET /v1/transactions?invoiceId=<id>` | `Transaction:get:all:*` | `Super admin` | Only fetched when caller holds `Transaction:get:all:*`; hidden for narrower roles. Requires `invoiceId` documented in Swagger (`BE-invoice-list-filters`). |

---

## 3. UI Architecture, Layout & UX Standards

Follows `docs/design/DESIGN.md` and `docs/frontend-decisions.md`:

- **Sidebar placement**: `Money In` domain (`id: 'invoices'`, `order: 1`, `to: '/invoices'`, gated by `canOpenInvoices`).
- **Directory (`/invoices`)**:
  - `PageHeader` with title `Invoices` (no subtitle) and primary `New invoice` CTA (shown when `can('create', 'all', 'Invoice', '*')`).
  - Single-row filter bar: search input (matches `reference` or `description` via `BE-invoice-list-filters`), state `Select` (`All states`, `Created`, `Sent`, `Paid`, `Deleted`), recipient combobox (`toId`, gated on `User:get:all:['id','firstName','lastName']`), and inclusive `From` / `Till` date inputs (`Till` sent as exclusive next calendar day in `Europe/Amsterdam`), synced to URL search params (`?q`, `state`, `toId`, `from`, `till`, `page`, `pageSize`).
  - Quiet collapsible drift warning banner above the table only when `GET /v1/invoices/drift` returns `>= 1` item, listing drifted references with direct links to `/invoices/$invoiceId`.
  - Full-width `DataTable` (not wrapped in an extra card): `Reference`, `Recipient`, `Description`, `Date`, `State` (semantic `Badge`), `Total` (tabular right-aligned `Money`). Clicking a row navigates to `/invoices/$invoiceId` with breadcrumb state.
- **Create workspace (`/invoices/new`)**:
  - `BackofficeBreadcrumb`: `Invoices > New invoice`.
  - Protected by `UnsavedChangesGuard` whenever recipient, selection, or form fields are dirty (bypassed on successful creation redirect to `/invoices/$newId`).
  - **Card 1: Recipient & eligible transactions** — recipient user picker (showing account type quietly, including `active: false` inactive/alumni accounts; excluding `deleted: true`, `POINT_OF_SALE`, `ORGAN`, and `INTEGRATION`), date range (`fromDate` defaults to start of current month; `tillDate` omitted by default for "up to now", or mapped from inclusive end date to next calendar day in `Europe/Amsterdam`), and selectable table of eligible uninvoiced transactions (`Checkbox` per row + header select-all). Each row shows date, transaction ID, seller/items summary, and amount. Empty state when no uninvoiced transactions exist in range.
  - **Card 2: Billing details & summary** (2-column split on desktop):
    - Left: `Reference`, `Invoice date`, `Description`, `Addressee`, `Attention (optional)`, `Street`, `Postal code`, `City`, `Country`. When an `INVOICE` user is selected, auto-fills address fields from `GET /v1/invoices/users/:id` (with `addressee` derived from the user's name) and offers a `Checkbox` (`Save street, postal code, city, and country as default billing address`, deferred until submit per `Checkbox` vs `Switch` standard; sends `automatic: existingDefaults?.automatic ?? false`; shown when `can('update', 'all', 'Invoice', '*')`) plus a link to manage full invoicing settings on `/users/$userId?tab=invoicing`.
    - Right: live VAT specification (`0% / None`, `9%`, `21%`, per-unit rounding), Subtotal excl. VAT, Total VAT, and read-only Total incl. VAT locked to the selected transactions' sum (`N3`). Bottom-right action row: secondary `Preview PDF` button (calls `POST /v1/invoices/preview`, opens an inline PDF preview dialog rendering the returned `application/pdf` blob URL in an `<iframe>` and revoking the blob URL on close) beside primary `Create invoice` CTA (both disabled until at least one transaction is selected and required fields are valid).
- **Detail workspace (`/invoices/$invoiceId`)**:
  - `BackofficeBreadcrumb`: `Invoices > <reference>` (falls back to `Invoices` on direct load).
  - Header row: reference title, state badge (`Created` / `Sent` / `Paid` / `Deleted`), and action buttons: `Download PDF` (and secondary `Regenerate PDF` calling `GET /v1/invoices/:id/pdf?force=true`), contextual monotonic state action (`Mark as sent` when `CREATED`, `Mark as paid` when `CREATED` or `SENT`, gated on `Invoice:update:all:*`), and `Cancel invoice` (destructive confirm dialog calling `DELETE /v1/invoices/:id`, shown only when `CREATED` or `SENT` and `can('delete', 'all', 'Invoice', '*')`).
  - **Overview tab**: 2-column layout.
    - Left card: editable metadata & address form (`PATCH /v1/invoices/:id`, without `amount` per `N3`) with `UnsavedChangesGuard` and bottom-right `Save changes` CTA. Disabled/read-only with an explanatory banner when state is `PAID` or `DELETED` (or caller lacks `Invoice:update:all:*`).
    - Right column: quiet summary card with Recipient (link to `/users/$userId` when `User:get:all:['id','firstName','lastName']`), Customer number (`to.id`), Sequence number (`invoice.id`), Issue date & 30-day Due date (calendar days from `Invoice.date`), Status & last `changedBy`, Transfer / Credit Transfer amounts, VAT summary, and drift callout if a historical invoice's `totalInclVat` differs from its line-item sum.
  - **Entries tab**: Line-items table (`Description`, `Qty`, `VAT`, `Unit price`, `Total`) + VAT breakdown summary table. Active invoices also list linked source transactions (via `GET /v1/transactions?invoiceId=<id>`) when `Transaction:get:all:*` is granted. `DELETED` invoices display a muted banner explaining that line items are preserved from the cancellation snapshot (`DeletedInvoiceEntry`) and original transactions have been unlocked.
- **User detail `Invoicing` tab (`/backoffice/users/$userId?tab=invoicing`)**:
  - Added to `UserDetailView` tabs only when `user.type === 'INVOICE'` and `can('get', 'all', 'Invoice', '*')`.
  - Renders `InvoiceUserDefaultsForm` (`Street`, `Postal code`, `City`, `Country`, and `Automatic invoicing` `Checkbox`), protected by `UnsavedChangesGuard`, with bottom-right `Save changes` (`PUT /v1/invoices/users/:id`, gated on `Invoice:update:all:*`) and a quiet `Clear billing details` confirm action (`DELETE /v1/invoices/users/:id`, shown when saved defaults exist and `Invoice:delete:all:*`).

---

## 4. API & Pure Logic Contracts

### `@sudosos/api` domain module (`packages/api/src/domains/invoices.ts`)

- Queries (`staleTime: 0`):
  - `useInvoicesList(filters)` -> `getAllInvoices`
  - `useInvoice(id, { returnEntries })` -> `getSingleInvoice`
  - `useEligibleInvoiceTransactions(params)` -> `getEligibleTransactions`
  - `useInvoiceDrift(options)` -> `getInvoiceDrift`
  - `useInvoiceUserDefaults(userId, options)` -> `getSingleInvoiceUser` (treats `404 INVOICE_USER_NOT_FOUND` as `null` rather than an error state)
  - `useInvoiceTransactions(invoiceId, options)` -> `getAllTransactions({ invoiceId })` (gated on `Transaction:get:all:*`)
- Mutations (`retry: false`; invalidate `['invoices']`, `['invoices', id]`, `['invoices', 'drift']`, `['invoices', 'eligible-transactions']`, and recipient user balance/mutations/debtor caches):
  - `useCreateInvoice()` -> `createInvoice`
  - `useUpdateInvoice()` -> `updateInvoice`
  - `useDeleteInvoice()` -> `deleteInvoice`
  - `useDownloadInvoicePdf()` -> `getInvoicePdf` (on-demand download/regenerate via authenticated PDF download from `BE-invoice-pdf-hardening`, `retry: false`, never cached indefinitely)
  - `usePreviewInvoicePdf()` -> `POST /v1/invoices/preview` (stateless draft PDF preview returning `Blob`, `retry: false`, revokes previous `blob:` URL cleanly)
  - `useUpsertInvoiceUserDefaults()` -> `putInvoiceUser`
  - `useDeleteInvoiceUserDefaults()` -> `deleteInvoiceUser`

### Pure helpers (`apps/backoffice/src/features/invoices/hooks/invoices.pure.ts`)

- URL search param parser & serializer for `/invoices` (`q`, `state`, `toId`, `from`, `till`, `page`, `pageSize`) and `/invoices/$invoiceId` (`tab`).
- Inclusive-to-exclusive `tillDate` helper (adds 1 calendar day in `Europe/Amsterdam` so `till=2026-12-21` includes all of 2026-12-21 under backend `< :tillDate`).
- VAT breakdown calculator using per-unit rounding (`Math.round(priceInclVat / (1 + rate / 100)) * qty`, matching `ReportService` and `InvoicePdfService`) over `InvoiceEntryResponse[]` and `TransactionResponse[]` (for pre-creation preview).
- Due-date derivation (`Invoice.date` + 30 calendar days, matching `BAC.paymentTermDays`), drift computation (`totalInclVat - entriesSumCents`), monotonic state transition helpers (`canEditInvoice`, `canCancelInvoice`, `nextQuickState`), and Zod form schemas for create, edit, and `InvoiceUser` defaults.

---

## 5. Maintainer Nuance Questions

| # | Question | Recommendation | Maintainer call |
|---|---|---|---|
| `N1` | Tier 1 backend blockers & state/delete hardening: fix all 5 Tier 1 invoice blockers on `develop` before Stage B, including (a) removing `state: 'DELETED'` from `PATCH /v1/invoices/:id` (so cancellation requires `Invoice:delete:all:*` via `DELETE`), (b) enforcing monotonic states (`CREATED -> SENT -> PAID`, no `SENT -> CREATED`), (c) documenting `GET /v1/transactions?invoiceId=` in Swagger, and (d) refusing `DELETE` when the recipient is soft-deleted (`409` to protect the EUR 0.00 closed-account invariant)? | Yes to all four inside the 5 Tier 1 backend fixes before Stage B. | Approved (2026-12-21): Noel will implement all Tier 1 and Tier 2 backend cards on `develop`. |
| `N2` | PDF generation: drop frontend printable HTML (`/invoices/$invoiceId/print`) and use backend `GET /v1/invoices/:id/pdf` (`pdf-compiler` in `backend/` is the sole PDF solution; no external `pdf-gen` service), fixing its 3 backend issues (`totalInclVat`/historical drift line, `CANCELLED / VOID` watermark + `hash` reset on delete, and authenticated download) in `BE-invoice-pdf-hardening`? | Yes: single source of truth in backend `pdf-compiler`, zero duplicated frontend print templates. | Approved (2026-12-21): backend `pdf-compiler` is the sole PDF solution; documented in `docs/frontend-architecture.md` and `docs/frontend-decisions.md`. |
| `N3` | Custom invoice `amount` override on create & edit: lock invoice `amount` to the selected transactions' sum on create and disallow editing `amount` on `PATCH`? | Lock `amount` to the selected transactions' sum on create and disallow editing `amount` on `PATCH` (both in UI and `BE-invoice-validation-and-errors`). | Approved (2026-12-21). |
| `N4` | `paidByTerminal` exclusion & VAT rounding: (a) reject `paidByTerminal` transactions in both `GET /v1/invoices/eligible-transactions` and `POST /v1/invoices`, and (b) keep per-unit VAT rounding (`Math.round(priceInclVat / (1 + rate / 100)) * qty`), matching both `ReportService` (SellerPayouts, `report-service.ts:140`) and `InvoicePdfService`? | Yes to both. | Approved (2026-12-21). |
| `N5` | `InvoiceUser` billing defaults UX (`GET`/`PUT`/`DELETE /v1/invoices/users/:id`): manage defaults inline inside `/invoices/new` (no standalone directory tab) AND expose an `Invoicing` tab on `/backoffice/users/$userId` for `INVOICE` accounts so admins can manage billing address and `automatic` invoicing directly on the user profile? | Yes: shared `InvoiceUserDefaultsForm` inline in `/invoices/new` and as an `Invoicing` tab on `/backoffice/users/$userId` for `INVOICE` accounts. | Approved (2026-12-21): includes `Invoicing` tab on `/backoffice/users/$userId` (address + `automatic` checkbox) plus inline auto-fill/save on `/invoices/new`. |

---

## 6. Acceptance Scenarios (`S1`-`S9`)

1. **`S1` Directory search, filters & pagination**: Admin opens `/backoffice/invoices`, searches by invoice `reference` and by `description`, filters by `state` (`CREATED`, `SENT`, `PAID`, `DELETED`), `toId`, and inclusive date range (verifying same-day invoices are included via exclusive next-day `tillDate`), pages results, and sees URL state persist across reload.
2. **`S2` Create invoice with billing defaults & live VAT preview**: Admin configures billing address + `automatic` on an `INVOICE` user's `Invoicing` tab (`/backoffice/users/$id?tab=invoicing`), opens `/invoices/new`, selects that `INVOICE` user (verifying auto-fill) and checks an `active: false` inactive member is selectable, queries eligible transactions over a date range (verifying `paidByTerminal` sales are excluded), verifies per-VAT-rate (`0%`/`9%`/`21%`) per-unit totals update live as checkboxes toggle, submits `POST /v1/invoices` (`201`), lands on `/invoices/$id`, and confirms the recipient's balance increased and selected transactions are no longer returned by `eligible-transactions`.
3. **`S3` Edit invoice, state transitions & unsaved-changes guard**: Admin edits `description`/`attention`/address on a `CREATED` invoice, verifies `UnsavedChangesGuard` blocks navigation when dirty, saves (`PATCH /v1/invoices/:id`), transitions `CREATED -> SENT -> PAID`, and verifies the form becomes read-only and `Cancel invoice` is hidden once `PAID`.
4. **`S4` Cancel (delete) invoice & preserved snapshot**: Admin cancels a `SENT` invoice via confirmation dialog (`DELETE /v1/invoices/:id`), sees state flip to `DELETED`, reversal `creditTransfer` displayed in Overview, preserved line items rendered in Entries (`DeletedInvoiceEntry`), and the previously invoiced transaction reappears in `eligible-transactions`.
5. **`S5` Backend PDF preview, download & regenerate**: Admin previews a draft invoice PDF on `/invoices/new` via `POST /v1/invoices/preview` (confirming inline preview opens and zero invoice/transfer is created), then clicks `Download PDF` and `Regenerate PDF` (`force=true`) on an active invoice and on a `DELETED` invoice, verifying valid PDF responses from backend `pdf-compiler` (with clean error feedback on `502 PDF_SERVICE_FAILED`).
6. **`S6` Drift alert banner**: When a seeded historical invoice has transfer amount != row sum, `/invoices` surfaces the drift banner linking directly to the drifted invoice, where Overview flags the exact delta.
7. **`S7` Non-admin / `INVOICE` / `Seller` denial**: `User`, `Seller`, and `INVOICE` accounts (`Invoice:get:own:*` only) do not see `Invoices` in the Backoffice sidebar and are blocked from `/backoffice/invoices` (and do not see the `Invoicing` tab on `/backoffice/users/$id`).
8. **`S8` Narrow custom RBAC role**: A read-only custom role with `Invoice:get:all:*` (no `create`/`update`/`delete`, no `Transaction:get:all:*`) can view the directory, detail, entries, `Invoicing` tab (read-only), and `Download PDF`, with `New invoice`, `Save changes`, state transitions, `Cancel invoice`, and source-transaction links hidden.
9. **`S9` Dutch locale (`nl`)**: Switching locale to `nl` renders all navigation labels, filters, form fields, VAT breakdown, state badges, `Invoicing` user tab, PDF actions, and empty states in Dutch without untranslated keys.

---

## 7. Proof Screenshots

- `backoffice-invoices-s1-light.png` / `backoffice-invoices-s1-dark.png` / `backoffice-invoices-s1-tablet.png` / `backoffice-invoices-s1-phone.png` — directory with state badges, filters, and drift banner
- `backoffice-invoices-s2-create.png` — create invoice workspace with selected eligible transactions and live VAT breakdown
- `backoffice-invoices-s3-detail.png` — invoice detail Overview + Entries tabs
- `backoffice-invoices-s2-user-invoicing-tab.png` — `Invoicing` tab on `/backoffice/users/$userId` for an `INVOICE` account

---

## 8. Backend Issues Discovered

All keys below are tracked in `specs/BACKEND_ISSUES.md` and mirrored on Project #14 for `develop`:

| Key | Tier | Summary | Resolution |
|---|---|---|---|
| `BE-invoice-list-filters` | Tier 1 (Blocker) | `GET /v1/invoices` lacks `reference`/unified search (Project #14 directive), rejects `currentState` arrays & mishandles numeric enum strings (`validators.ts:140`), filters `fromDate`/`tillDate` on `createdAt` instead of `Invoice.date`, lacks an `id: 'DESC'` sort tiebreaker, passes unescaped LIKE wildcards (`query-filter.ts:95`), logs `req.body` on GET (`invoice-controller.ts:182,194-195`, `invoice-service.ts:106,558,593-595`); and `GET /v1/transactions?invoiceId=` is undocumented in Swagger (`transaction-controller.ts:171-190`). | Fix on `develop` before Stage B. |
| `BE-invoice-delete-paid-guard` | Tier 1 (Blocker) | `DELETE /v1/invoices/:id` allows deleting `PAID` invoices while `PATCH` rejects `PAID` (`400 INVOICE_IS_PAID`), allows debiting soft-deleted recipients (violating EUR 0.00 archived-account invariant), and leaks concurrent-delete errors as `500`; `PATCH /v1/invoices/:id` with `state: 'DELETED'` bypasses `Invoice:delete:all:*` RBAC, omits `withSqliteTransactionLock`, and permits non-monotonic `SENT -> CREATED` (`invoice-controller.ts:144-146,334-370,407,428-431`, `invoice-service.ts:233-289,327-338`, `invoice-request-spec.ts:104-106`). | Fix on `develop` before Stage B (per `N1`). |
| `BE-invoice-validation-and-errors` | Tier 1 (Blocker) | `POST /v1/invoices` returns `200`, crashes `500` when address/addressee are omitted without `InvoiceUser` defaults, skips `amount` (must match selected transactions' sum per `N3`), `date`, `UserType` (`ORGAN`/`INTEGRATION`), `paidByTerminal` (`N4`), and `maxLength(255)` validation, and leaks domain errors as `500`; `PATCH` accepts `amount` edits (remove per `N3`), empty required fields, and `attention: null` (breaking non-nullable Swagger), rejects empty `description`, returns `400` instead of `404` on unknown ID, and lacks locking; `GET /eligible-transactions` ignores required `forId`/`fromDate`, returns partially-invoiced transactions with truncated rows, has no sort order, and includes `paidByTerminal`; Swagger `@summary`/`@return`/error schemas mismatch (`invoice-controller.ts:236,310-317,324,349-378,613-615`, `invoice-request-spec.ts:55-165`, `invoice-service.ts:220-237,352-355,404-409,436-521`). | Fix on `develop` before Stage B (per `N1`, `N3`, `N4`). |
| `BE-invoice-tos-block` | Tier 1 (Blocker) | `createInvoiceRequestSpec` and `updateInvoiceRequestSpec` validate `forId`/`byId` via `userMustExist` (`general-validators.ts:50-58`), blocking admins from invoicing members with stale ToS (`400 TOS_NOT_ACCEPTED`). | Fix on `develop` before Stage B. |
| `BE-invoice-user-defaults-hardening` | Tier 1 (Blocker) | `PUT /v1/invoices/users/:id` lacks async length/non-empty validation (`500` on >255 chars), `PUT`/`DELETE` write no `AuditLogEntry`, and `DELETE` skips user existence checks (`invoice-controller.ts:483-501,562-594`). | Fix on `develop` before Stage B. |
| `BE-invoice-pdf-hardening` | Tier 2 (Hardening) | Add stateless `POST /v1/invoices/preview` (`Invoice:create:all:*`, returning `application/pdf` via `PdfService.pdf()` with `DRAFT` placeholder and zero DB/disk writes, optional `?fileType=HTML`); fix `InvoicePdfService` (`GET /v1/invoices/:id/pdf`) ignoring `Invoice.transfer.amountInclVat` on historical drifted invoices, lacking a `CANCELLED / VOID` watermark on `DELETED` invoices, leaving `InvoicePdf.hash` stale on `deleteInvoice`, and serving files unauthenticated from `/static/invoices/<uuid>` (`pdf-service.ts:59-75`, `invoice-pdf-service.ts:55-131`, `invoice.html.ts`, `invoice-service.ts:266-303`). | Fix on `develop` (per `N2`, keeping `{ pdf }` compatible for legacy while adding authenticated download + stateless preview). |
| `BE-invoice-drift-and-traceability` | Tier 2 (Hardening) | `GET /v1/invoices/drift` is unpaginated & skips deleted invoices missing `creditTransfer`; `InvoiceStatusResponse` omits `createdAt`/history; `InvoiceEntryResponse` omits `transactionId` and is unsorted; `getRelation` returns `'all'` (`403` vs `404`) on unknown ID; embedded transfer invoices omit `to`/`pdf`/`creditTransfer` (`invoice-service.ts:126-145,194-203,654-696`, `invoice-controller.ts:667`, `transfer-service.ts:312,319`). | Fix on `develop`. |
| `BE-remove-vat-declaration` | Tier 2 (Hardening) | Remove unused `GET /v1/vatgroups/declaration` endpoint, `VatGroupService.calculateVatDeclaration`, `VatDeclarationPeriod`, `VatDeclarationResponse`, and `asVatDeclarationPeriod` (`vat-group-controller.ts:94,267`, `vat-group-service.ts:247`, `vat-group.ts:49-66`, `validators.ts:144-152`). | Remove on `develop`. |
