# Wallet Activity and Shared Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give members their full account history at `/activity`, with a correct label, sign and detail for every entry, built on a new shared `@sudosos/ledger` package.

**Architecture:** Part A fixes the backend contract on `develop` so every transfer says what it is (`BE-ledger-transfer-links`). Part B builds `@sudosos/ledger`: a pure `describeEntry` that turns API records into typed entries, plus row, list and detail components; query hooks stay in `@sudosos/api`. Part C adds the wallet's `/activity` route and moves the home preview onto the same rows.

**Tech Stack:** Backend: Express, TypeORM, vitest. Frontend: React 19, TanStack Router/Query, `@hey-api/openapi-ts`, Tailwind v4, Storybook, Playwright, Scenario CLI.

**Spec:** `specs/wallet/activity.md` (PR #303). Read it first; the entry-kinds table in section 0 is the source of truth for kinds, signs, labels and details.

## Global Constraints

- Never read or import anything under legacy `frontend/`.
- Part A targets `develop` (branch `fix/ledger-transfer-links` from `origin/develop`). Its PR follows the AI Contribution Policy: title and checklist only, description left to the maintainer, AI box unticked.
- Parts B and C target `next`, after Part A is merged into `develop`, `develop` is merged into `next`, and `pnpm generate:api` has run.
- Money is integer cents; only EUR with precision 2 is readable. Anything else becomes an `unreadable` entry.
- All money queries use `staleTime: 0`. No raw `useEffect`, `setTimeout`, module state or raw `useQuery` in `packages/ledger` or `apps/` (ESLint enforces).
- Admin-written `description` text renders as plain text. A payment request's transfer `description` is never shown (it can contain an admin id).
- The wallet is for `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`, `VOUCHER`. `sale`, `sellerPayout` and `writeOff` exist in `describeEntry` for the back office but get no wallet scenario.
- Page size 20; home preview 5. `tillDate` is exclusive. Dates in the URL are ISO with offset.
- Semantic commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Fold review fixes into the commit they belong to.

## Review Focus

1. **Same-second entries.** A card-terminal purchase and its credit share a second; `describePage` must keep server order and never merge them. Test in Task B2.
2. **Bad URL input.** `?page=0`, `?page=abc`, `?page=999`, a malformed `entry` or `fromDate` must fall back to a valid view, not throw. Test in Task C1.
3. **Organ-scope detail by link.** The server lets an organ member read the organ's transfer; the wallet must show "not found" unless the account is `from` or `to`. Test in Task B3.
4. **Day groups near midnight.** An entry at 23:30 and one at 00:30 local time fall in different day groups in the browser's time zone, in both EN and NL. Test in Task B4.
5. **Admin text leak.** A marked-paid payment request shows the request's own description, never the transfer description. Test in Tasks B2 and B5.

---

## Part A: `BE-ledger-transfer-links` on `develop`

Worktree: create one from `origin/develop` (`fix/ledger-transfer-links`). Run backend commands from `backend/`. Single test file: `pnpm exec vitest run '<path>'`.

### Task A1: Credit invoice and terminal payment on `TransferResponse`

**Files:**
- Modify: `backend/src/entity/transactions/transfer.ts` (add inverse `terminalPayment`)
- Modify: `backend/src/entity/transactions/terminal/terminal-payment.ts:123-125` (name the inverse side)
- Modify: `backend/src/controller/response/transfer-response.ts` (typedef + interface)
- Modify: `backend/src/service/transfer-service.ts:59-79,148-167,266-277,290-300` (category enum, response, relations, category map)
- Test: `backend/test/unit/service/transfer-service.ts`

**Interfaces:**
- Produces on `TransferResponse`: `creditInvoice?: BaseInvoiceResponse`, `terminalPayment?: TransferTerminalPaymentResponse` where `TransferTerminalPaymentResponse = { id: number; transactionId: number | null }`. Swagger typedef `TransferTerminalPaymentResponse` added; existing `@typedef` blocks untouched.
- Produces `TransferCategory.TERMINAL_PAYMENT = 'terminalPayment'` in the category map, so `MANUAL_CREATION` no longer counts terminal credits. `getTransferSummary` is unchanged.

- [ ] **Step 1: Write failing tests** in `transfer-service.ts`:
  - `'getTransfers returns creditInvoice for an invoice reversal'`: create an invoice for a user, delete it via `InvoiceService` (the path at `service/invoice-service.ts:254-259`), then `getTransfers({}, {}, user)`; assert the reversal's response has `creditInvoice.id === invoice.id` and the original invoice transfer has no `creditInvoice`.
  - `'getTransfers returns the terminal payment and its transaction'`: settle a terminal payment through `TerminalPaymentService` (`service/terminal-payment-service.ts:272-282`); assert the credit's response has `terminalPayment.id === payment.id` and `terminalPayment.transactionId === payment.transaction.id`.
  - `'manual creation aggregate excludes terminal credits'`: same fixture; `getTransferAggregate({ category: TransferCategory.MANUAL_CREATION })` count is 0.
- [ ] **Step 2: Run** `pnpm exec vitest run 'test/unit/service/transfer-service.ts'`. Expected: the three new tests FAIL.
- [ ] **Step 3: Implement.** Add `@OneToOne(() => TerminalPayment, (t) => t.transfer, { nullable: true }) public terminalPayment: TerminalPayment | null;` on `Transfer`, and `(t) => t.terminalPayment` as the inverse on `TerminalPayment.transfer`. Load `creditInvoice: { invoiceStatus: true }` and `terminalPayment: { transaction: true }` in `getTransfers`. Emit both in `asTransferResponse` (`null` when absent, like the others). Add the category and its map entry.
- [ ] **Step 4: Run** the same file. Expected: PASS. Then `pnpm exec vitest run 'test/unit/controller/transfer-controller.ts'` still passes.
- [ ] **Step 5: Commit** `feat(transfers): expose credit invoice and terminal payment on transfers`.

### Task A2: Link payment requests to their credit transfer

**Files:**
- Create: `backend/src/migrations/<timestamp>-payment-request-transfer.ts`
- Modify: `backend/src/database/database.ts` (register the migration)
- Modify: `backend/src/entity/payment-request/payment-request.ts` (owning `transfer` relation)
- Modify: `backend/src/entity/transactions/transfer.ts` (inverse `paymentRequest`)
- Modify: `backend/src/service/payment-request-service.ts:503-512,560-570` (set the link in both settle paths)
- Modify: `backend/src/service/transfer-service.ts` (load, emit, category `PAYMENT_REQUEST = 'paymentRequest'`)
- Modify: `backend/src/controller/response/transfer-response.ts`
- Modify: `backend/docs/content/general/2-key-workflows.md:134` (payment requests settle through their own transfer, not a `StripeDeposit`)
- Test: `backend/test/unit/service/payment-request-service.ts`, `backend/test/unit/service/transfer-service.ts`

**Interfaces:**
- Consumes: Task A1's response shape.
- Produces on `TransferResponse`: `paymentRequest?: BasePaymentRequestResponse` (from `PaymentRequestService.asBasePaymentRequestResponse`).
- DB: `payment_request.transferId` integer, nullable, unique, FK `transfer.id` `ON DELETE SET NULL`. Entity: `@OneToOne(() => Transfer, (t) => t.paymentRequest, { nullable: true, onDelete: 'SET NULL' }) @JoinColumn({ name: 'transferId' }) public transfer: Transfer | null;`

- [ ] **Step 1: Write failing tests:**
  - `payment-request-service.ts` `'settlePaidStripeIntent links the credit transfer'`: settle a request; reload it with `transfer`; assert `request.transfer.toId === request.for.id` and amount equal.
  - `payment-request-service.ts` `'markFulfilledExternally links the credit transfer'`: same assertion.
  - `transfer-service.ts` `'getTransfers returns the payment request of its credit'`: assert `paymentRequest.uuid === request.id`, and the manual-creation aggregate excludes it.
- [ ] **Step 2: Run** both files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the migration (`addColumn` + unique index + `createForeignKey`, with a `down` that drops them; follow `1796883099000-qr-authenticator-point-of-sale.ts`), the relations, and set `request.transfer` from the `createTransfer` result before saving in both paths.
- [ ] **Step 4: Run** both files and `pnpm exec vitest run 'test/unit/controller/payment-request-controller.ts'`. Expected: PASS.
- [ ] **Step 5: Backfill: only if the maintainer approves it.** Existing paid requests keep `transferId = NULL` and their credits still read as "Correction". If approved, add `up` SQL in the same migration that links each request to the unique void-to-`forId` transfer whose `description` equals its attempt's `stripeId` or starts with `PaymentRequest <uuid> fulfilled externally`, and test it with a seeded pre-migration row.
- [ ] **Step 6: Commit** `feat(payment-requests): link payment requests to their credit transfer`.

### Task A3: Verify and open the `develop` PR

- [ ] **Step 1: Run** `pnpm backend:lint`, `pnpm --filter sudosos-backend exec tsc --noEmit`, `pnpm --filter sudosos-backend swagger` (writes `backend/out/swagger.json` without errors), and `pnpm backend:test`. Expected: all pass.
- [ ] **Step 2: Open the PR** to `develop`, title `Expose what each transfer pays for`, checklist only. Update `specs/BACKEND_ISSUES.md` status for `BE-ledger-transfer-links` on `next` when it merges.
- [ ] **Step 3: After merge:** merge `develop -> next` (merge commit, never rebase `next`), run `pnpm generate:api`, commit `chore(api): regenerate for transfer links`, and confirm `TransferResponse` in `packages/api/src/generated/types.gen.ts` has `creditInvoice`, `terminalPayment` and `paymentRequest`.

---

## Part B: `@sudosos/ledger` on `next`

Branch `feat/ledger-package` from `next` after Task A3.

### Task B1: Scaffold the package

**Files:**
- Create: `packages/ledger/{package.json,tsconfig.json,eslint.config.js}` (copy `packages/auth`'s; name `@sudosos/ledger`; deps `@sudosos/api`, `@sudosos/i18n`, `@sudosos/ui`, `react-i18next`; ESLint `createSudososConfig({ layer: 'auth' })`)
- Create: `packages/ledger/src/{index.ts,i18n.ts,locales/en.json,locales/nl.json}`
- Modify: `vitest.config.mts:6,12` (add `ledger` to both globs)
- Modify: `apps/wallet/src/main.tsx:27` (`createSudososI18n(authLocales, ledgerLocales, ...)`)
- Modify: `packages/ui/.storybook/main.ts:5` (add `'../../ledger/src/**/*.stories.tsx'` so ledger stories run in the Storybook test project)
- Modify: `docs/frontend-architecture.md` (package list: `packages/ledger`: account history logic and components, shared by wallet and back office)

**Interfaces:**
- Produces: `ledgerLocales: FeatureLocaleBundles` (namespace key `ledger`), `useLedgerTranslation(): TFunction` with `keyPrefix: 'ledger'`, `type LedgerMessageKey`.

- [ ] **Step 1:** Create the files; `pnpm install`.
- [ ] **Step 2: Run** `pnpm --filter @sudosos/ledger typecheck && pnpm --filter @sudosos/ledger lint && pnpm --filter @sudosos/wallet typecheck`. Expected: pass.
- [ ] **Step 3: Commit** `feat(ledger): scaffold the shared ledger package`.

### Task B2: `describeEntry` and `describePage`

**Files:**
- Create: `packages/ledger/src/describe.pure.ts`, `packages/ledger/src/describe.pure.test.ts`
- Modify: `packages/ledger/src/index.ts` (export)

**Interfaces:**

```ts
export type LedgerKind =
  | 'purchase' | 'purchaseForYou' | 'sale'
  | 'topUp' | 'paymentRequest' | 'cardPayment' | 'invoice' | 'invoiceCredit'
  | 'payout' | 'sellerPayout' | 'fine' | 'finesWaived' | 'writeOff' | 'inactivityFee'
  | 'transferIn' | 'transferOut' | 'manualCredit' | 'manualDebit';

export type LedgerKey = `transaction-${number}` | `transfer-${number}`;

export interface LedgerEntry {
  key: LedgerKey;
  kind: LedgerKind;
  cents: number;            // signed from the account's view
  date: string;             // ISO createdAt
  counterparty?: string;    // display name, transfers between two users
  enteredBy?: string;       // purchaseForYou only
  pointOfSale?: string;     // purchases and sales
  paidByCard?: boolean;     // purchases with paidByTerminal
  record: TransferResponse | BaseTransactionResponse;
}

export interface UnreadableEntry {
  key: LedgerKey | `unknown-${number}`;
  kind: 'unreadable';
  date?: string;
  reason: 'missingPayload' | 'unsupportedMoney' | 'notOwnEntry';
}

export function describeEntry(record: FinancialMutationResponse, accountId: number): LedgerEntry | UnreadableEntry;
export function describePage(records: FinancialMutationResponse[], accountId: number): Array<LedgerEntry | UnreadableEntry>;
export function isOwnEntry(record: TransferResponse | BaseTransactionResponse, accountId: number): boolean;
```

Rules from spec section 0: precedence `deposit, paymentRequest, terminalPayment, invoice, creditInvoice, payoutRequest, sellerPayout, fine, waivedFines, writeOff, inactiveAdministrativeCost, none`; sign negative when `from.id === accountId`; `purchaseForYou` when `createdBy` exists, `createdBy.id !== from.id`, and `paidByTerminal` is false; `sale` when a transaction's `from.id !== accountId`; a transfer with both sides set and no relation is `transferIn`/`transferOut`, one side empty is `manualCredit`/`manualDebit`; self-transfer (`from.id === to.id === accountId`) is `transferOut` with `cents: 0`. `describePage` keeps input order and drops a repeated `key` after its first occurrence (dev-only `console.warn`). `unknown-${index}` keys use the record's index in the page.

- [ ] **Step 1: Write failing tests**, one `it` per kinds-table row (18 kinds), each asserting `kind` and signed `cents`, plus:
  - `'picks deposit over payout when both are set'` (precedence)
  - `'card-paid purchase is a plain purchase'` (`paidByTerminal: true` with a different creator → `'purchase'`, no `enteredBy`)
  - `'missing createdBy is a plain purchase'`
  - `'zero-euro fine keeps cents 0 and kind fine'`
  - `'USD or precision 3 is unreadable with reason unsupportedMoney'`
  - `'missing mutation is unreadable with reason missingPayload'`
  - `'entry for neither side is unreadable with reason notOwnEntry'`
  - `'paymentRequest entry never exposes the transfer description'`: `expect(JSON.stringify(entryWithoutRecord)).not.toContain('fulfilled externally')`
  - `'describePage keeps same-second order and drops repeated keys'`: input `[t1(12:00:00), tr2(12:00:00), t1]` → keys `['transaction-1','transfer-2']`
- [ ] **Step 2: Run** `pnpm exec vitest run packages/ledger/src/describe.pure.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the signatures above in `describe.pure.ts`.
- [ ] **Step 4: Run** the test. Expected: PASS, coverage of `describe.pure.ts` at 100% lines.
- [ ] **Step 5: Commit** `feat(ledger): describe every history entry from the account's view`.

### Task B3: Query hooks in `@sudosos/api`

**Files:**
- Modify: `packages/api/src/domains/activity.ts`
- Test: `packages/api/src/wallet.test.ts` (follow its `useRecentActivity` tests)

**Interfaces:**

```ts
export interface LedgerPageParams { page: number; fromDate?: string; tillDate?: string }
export const LEDGER_PAGE_SIZE = 20;
export function useLedgerPage(id: number, params: LedgerPageParams): UseQueryResult<PaginatedFinancialMutationResponse>;
export function useTransactionDetail(id: number | undefined, accountId: number): UseQueryResult<TransactionResponse | 'notFound'>;
export function useTransferDetail(id: number | undefined, accountId: number): UseQueryResult<TransferResponse | 'notFound'>;
```

`useLedgerPage` calls `getUsersFinancialMutationsOptions({ path: { id }, query: { take: 20, skip: (page - 1) * 20, fromDate, tillDate } })`. The detail hooks use `getSingleTransactionOptions` / `getSingleTransferOptions`, are disabled when `id` is undefined, map 403 and 404 to `'notFound'`, and map a loaded record where the account is neither `from` nor `to` (transactions: neither `from` nor `createdBy`) to `'notFound'`. All `staleTime: 0`, `retry: false`.

- [ ] **Step 1: Write failing tests:** `'useLedgerPage requests skip 20 for page 2 with the date range'`; `'useTransferDetail maps 403 and 404 to notFound'`; `'useTransferDetail hides an organ transfer the account is not part of'` (response `from`/`to` are other ids → `'notFound'`); `'detail queries are never stale'` (`staleTime` 0).
- [ ] **Step 2: Run** `pnpm exec vitest run packages/api/src/wallet.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): add ledger page and entry detail queries`.

### Task B4: `LedgerRow` and `LedgerList`

**Files:**
- Create: `packages/ledger/src/components/{LedgerRow.tsx,LedgerList.tsx,LedgerList.stories.tsx}`, `packages/ledger/src/group.pure.ts`, `packages/ledger/src/group.pure.test.ts`
- Modify: `packages/ledger/src/locales/{en,nl}.json` (one label per kind, `unreadable` reasons, `today`, `yesterday`, `enteredBy`, `paidByCard`, `empty`)

**Interfaces:**

```ts
export function groupByDay(entries: Array<LedgerEntry | UnreadableEntry>, now: Date, timeZone?: string): Array<{ day: string; label: 'today' | 'yesterday' | 'date'; entries: Array<LedgerEntry | UnreadableEntry> }>;
export function LedgerRow(props: { entry: LedgerEntry | UnreadableEntry; onOpen?: (key: LedgerKey) => void }): JSX.Element;
export function LedgerList(props: { entries: Array<LedgerEntry | UnreadableEntry>; onOpen?: (key: LedgerKey) => void; grouped?: boolean; label: string }): JSX.Element;
```

A row is a button when `onOpen` is set and the kind has a detail (`sale` and `unreadable` do not), with `data-transfer={transferId}` for transfer rows. Labels and amounts follow the existing preview's look (`apps/wallet/src/features/balance-and-topup/components/Activity.tsx`): label and quiet time on the left, `Money variant="delta"` on the right.

- [ ] **Step 1: Write failing tests:** `group.pure.test.ts` `'splits 23:30 and 00:30 into two days in Europe/Amsterdam'` and `'labels today and yesterday relative to now'`; stories with play tests `'every kind renders its label'` (EN), `'Dutch labels'` (NL), `'unreadable row is not clickable'`; a11y passes.
- [ ] **Step 2: Run** `pnpm exec vitest run packages/ledger` and `pnpm --filter @sudosos/ui test` (Storybook project). Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** again, then `pnpm check` (typecheck, lint, unit, Storybook, EN/NL parity). Expected: PASS.
- [ ] **Step 5: Commit** `feat(ledger): render history rows grouped by day`.

### Task B5: `LedgerEntryDetail`

**Files:**
- Create: `packages/ledger/src/components/{LedgerEntryDetail.tsx,PurchaseLines.tsx,LedgerEntryDetail.stories.tsx}`
- Modify: locales

**Interfaces:**
- Consumes: `useTransactionDetail`, `useTransferDetail` (Task B3), `LedgerEntry` (Task B2).
- Produces: `LedgerEntryDetail(props: { entryKey: LedgerKey; accountId: number; entry?: LedgerEntry }): JSX.Element`. It renders from `entry` when given, otherwise from the transfer detail query; purchases always load `useTransactionDetail` for lines grouped per seller (`subTransactions[].to.name`, rows: product name, `amount`, line `totalPriceInclVat`, then the total). States: loading, `'notFound'` ("This entry no longer exists or isn't yours"), error with retry. Per-kind fields exactly as the spec's kinds table; `paymentRequest` shows the request's `description`, never the transfer's.

- [ ] **Step 1: Write failing stories** (play + a11y): one per reachable kind; `'purchase lists two sellers and a matching total'`; `'not found'`; `'detail error offers retry'`; `'marked-paid request hides admin text'` (assert the text `fulfilled externally` is absent).
- [ ] **Step 2: Run** `pnpm --filter @sudosos/ui test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ledger): show the detail of every history entry`.

---

## Part C: Wallet `/activity`

### Task C1: The `/activity` route and view

**Files:**
- Create: `apps/wallet/src/features/activity/{routes.tsx,search.pure.ts,search.pure.test.ts,views/ActivityView.tsx,locales/en.json,locales/nl.json}`
- Modify: `apps/wallet/src/layouts/WalletMenu.tsx` (an "Activity" link above Profile, hidden without both list permissions)

**Interfaces:**

```ts
export const activitySearchSchema: z.ZodType<{ page: number; fromDate?: string; tillDate?: string; entry?: LedgerKey }>;
```

`page` coerces to an integer ≥ 1 and falls back to 1; `entry` must match `^(transaction|transfer)-\d+$` or is dropped; dates must parse or are dropped. The view: `PageHeader`, a month range control writing `[first day, first day of next month)` in local time, `LedgerList` grouped, previous/next buttons with "Page n of m" from `_pagination.count`, empty and error states, and a `Dialog` holding `LedgerEntryDetail` while `entry` is set (closing removes `entry` with `replace`). A `page` past the last page shows the empty state with a link to page 1. Reuse the `max-w-5xl` main from `AuthenticatedLayout`; the list sits in a `max-w-3xl` column.

- [ ] **Step 1: Write failing tests** in `search.pure.test.ts`: `'page 0, -1 and abc fall back to 1'`, `'malformed entry is dropped'`, `'invalid fromDate is dropped'`, `'transfer-12 is kept'`.
- [ ] **Step 2: Run** `pnpm exec vitest run apps/wallet/src/features/activity`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, route (`path: '/activity'`, `validateSearch`), view and menu item.
- [ ] **Step 4: Run** the tests and `pnpm --filter @sudosos/wallet typecheck lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(wallet): add the activity page`.

### Task C2: Home preview on the shared rows

**Files:**
- Modify: `apps/wallet/src/features/balance-and-topup/components/Activity.tsx` (use `describePage` + `LedgerList`, `onOpen` navigates to `/activity?entry=<key>`, add a "See all activity" link)
- Delete: `activityRow` from `apps/wallet/src/features/balance-and-topup/hooks/wallet.pure.ts` and its tests
- Modify: `specs/wallet/balance-and-topup.md:41` (an unreadable entry shows inline; rows open their detail; "See all activity" link)
- Modify: `e2e/specs/wallet/balance-and-topup.spec.ts` and its drivers where they assert the whole-card "Activity unavailable" alert for an unreadable record (keep it for a failed read)

- [ ] **Step 1:** Update the e2e expectations and the spec line first; run `CI=1 pnpm verify specs/wallet/balance-and-topup.spec.ts`. Expected: the changed assertions FAIL.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** the same command. Expected: all pass, including the S5 return flow that reads `data-transfer`.
- [ ] **Step 4: Commit** `feat(wallet): show the home activity preview with the shared ledger rows`.

### Task C3: Scenario fixtures and Playwright S1-S11

**Files:**
- Create: `backend/cli/scenario/wallet-activity.ts` (`register(program)`; command `ledger-history --id <id>` with options `--count <n>` (distinct timestamps one minute apart), `--kinds` (one of each reachable kind: purchase, purchaseForYou, topUp, paymentRequest, cardPayment, invoice, invoiceCredit, payout, fine, finesWaived, inactivityFee, transferIn, transferOut, manualCredit, manualDebit), `--two-sellers`, `--months 3`; prints JSON with created ids)
- Create: `e2e/specs/wallet/activity.spec.ts`, `e2e/drivers/activity-drivers.ts`

- [ ] **Step 1: Write** the 11 tests, one per spec ID S1-S11, with ARIA drivers and the exact visible outcomes from spec section 4. Save proofs `activity-list.png`, `activity-purchase.png`, `activity-transfer.png` at desktop and 390×844.
- [ ] **Step 2: Run** `CI=1 pnpm verify specs/wallet/activity.spec.ts`. Expected: FAIL before the fixtures exist, then PASS after Step 3.
- [ ] **Step 3: Implement** the fixtures through backend services (no raw SQL), guarded by `Config.get().app.isTest`.
- [ ] **Step 4: Run** the full gate: `pnpm check`, `pnpm build:apps`, `CI=1 pnpm verify`. Expected: all pass.
- [ ] **Step 5: Commit** `test(e2e): cover the wallet activity page`. Then open the PR to `next`, tick spec section 7, and move the board card to `In Review`.
