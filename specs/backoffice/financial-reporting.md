# Slice Spec: `backoffice/financial-reporting`

- **App:** `backoffice`
- **Domain:** Ledger & Accounting (`ledger`, order 5 in `backoffice/shell`)
- **Wave:** `3`
- **Status:** Implemented in [PR #747](https://github.com/GEWIS/sudosos/pull/747). All eight scenarios passed in [Apps CI](https://github.com/GEWIS/sudosos/actions/runs/51838448574).
- **Baseline:** `next` (`4ba1ebfd`). Backend citations are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/balance-controller.ts` (`GET /v1/balances/summary`), `controller/transfer-controller.ts` (`GET /v1/transfers/summary`, `/aggregate`, `/`), `controller/vat-group-controller.ts` (`/v1/vat-groups/**`), `controller/product-controller.ts` (`GET /v1/products?vatGroupId=`).
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (Money and VAT, Balance, Seller payouts, Fine reports, Inactive administrative cost reports), module JSDoc in `entity/transactions/balance.ts`, `entity/transactions/transfer.ts`, `entity/transactions/write-off.ts`, `entity/vat-group.ts`.
- **Product sources:** maintainer briefing of 2026-12-24, issue [#52](https://github.com/GEWIS/sudosos/issues/52) (the numbers a financial audit needs), PR [#56](https://github.com/GEWIS/sudosos/pull/56) (how the BAC PM and the Financial Audit Committee find a difference), issue [#10](https://github.com/GEWIS/sudosos/issues/10) (what a Stripe payout holds).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`; fresh-context Nuance Auditor run on 2026-12-24 (findings folded in below).
- **Related work:** `backoffice/transactions-transfers` lists the transfers behind each number. The audit log is its own slice, [`backoffice/audit-log`](./audit-log.md). `backoffice/debt-and-fines` owns the fine and inactivity fee reports, `backoffice/seller-settlements` the seller payouts.

> **Quarantine rule:** Authored from backend code, backend docs, `docs/`, `specs/`, issues and git history. By request of the maintainer, the old overview screen on `develop` (`FinancialOverviewView.vue`, `FinancialOverviewTable.vue`, `transferCategories.ts`, `fiscalYear.ts`) was read for its layout. Nothing else under `frontend/` was opened, and Stage B copies no code from it.

## 0. Intent, roles and domain realities

**Who and why.** The BAC PM (the treasurer of the BAr Committee) keeps the books of the BAC in separate bookkeeping software. Those books hold everything the BAC earns and spends. SudoSOS is a small part of them: the total balance of all SudoSOS accounts is **one balance post**. Now and then the BAC PM checks that this post matches SudoSOS. The Financial Audit Committee does the same check once a year.

Nobody closes a month in SudoSOS. The overview is read-only and answers two questions:

1. **Does the balance match?** The SudoSOS balance on a date, next to the balance post.
2. **If not, where is the difference?** The credit, debit and balance per transfer category. The bookkeeping has the same categories, so the one that differs stands out. The transfers behind it are one click away in `backoffice/transactions-transfers`.

**VAT groups** are a small second tab. SudoSOS does no VAT administration; the VAT *amounts* matter on the documents that go into the books (see below).

### How the numbers fit together

- **Opening balance + credit − debit = closing balance.** A purchase moves money between accounts, so it does not change the total. Only transfers with one side outside SudoSOS do. The backend's transfer categories do not overlap and each has one direction (`service/transfer-service.ts:362-410`), so together they explain the change. Transfers between two accounts have no category and no effect.
- **Balances must include closed accounts.** `GET /balances/summary` leaves out deleted accounts by default, judged by today's state (`service/balance-service.ts:210`). The slice always sends `includeDeleted=true`. The balance is `totalPositive + totalNegative`; the negative total is a negative amount.
- **Till accounts are left out of the balances** (`service/balance-service.ts:296`). A guest card sale credits and charges the till account by the same amount, so it nets to zero: the terminal payment counts as credit and the seller's balance goes up.
- **The old overview has no rows for terminal payments and payment requests,** although both raise the balance. Its total stops matching as soon as either is used. This slice shows every category.
- **Figures are live.** A seller payout created late, an edited one (`service/seller-payout-service.ts:352`), or a fine deleted later changes a past period. No snapshot exists.
- **A reversed seller payout stays in its old period.** Deleting one keeps the transfer on its old date and posts the reversal today (`service/seller-payout-service.ts:377-380`). When the same window is paid out again, the old period holds the payout twice and the reversal sits in today's period. The sums still add up, so the check mark shows; the organ row must say that a payout was reversed and when.
- **Other rows can drift too.** An invoice has its own date, but its credit is dated when it is made (`service/invoice-service.ts:243-250,734`). A payout request counts on approval, not when the bank pays (`service/payout-request-service.ts:280-286`). This is rare; the transfers behind the row explain it (maintainer call, 2026-12-24).

### Which transfers belong to a period (`N1`)

- A seller payout transfer is dated exactly at the end of its window (`service/seller-payout-service.ts:241`), and `backoffice/seller-settlements` ends a month at 00:00 of the next one. The payout over June is dated 1 July 00:00:00.
- The old overview cut its fiscal years at midnight UTC, which is 02:00 in the Dutch summer, so June's payout fell in June's year. Cutting at Dutch midnight would move it to July.
- **Rule:** a period runs from just after its first midnight up to and including its last midnight, in Dutch time. June's payout belongs to June. The transfer query includes `fromDate` and excludes `tillDate`, so both bounds fall 1 ms after midnight (`service/transfer-service.ts:508-511`). Each balance includes its timestamp and uses midnight itself (`service/balance-service.ts:115,121`).
- The transfers tab must use the same rule, or its list would not add up to the overview.

### Stripe payouts drift (`N2`)

- Stripe pays top-ups out in batches, days after the payment. The bookkeeping records the payout, SudoSOS the payment. A top-up on 31 October can be in the books of November. With one period for everything, the overview therefore never matches exactly.
- **A Stripe period fixes this.** The BAC PM can give the Stripe rows their own start and end, down to a single payment. The other rows keep the normal period.
- **The balance then has to be corrected too.** Payments that SudoSOS counts and the books do not yet are left out of the balance, and the other way around:

  | | SudoSOS balance | Correction | Balance post |
  |---|---|---|---|
  | Stripe period ends before the period | on the last day | minus the payments in between | what the books should say |
  | Stripe period ends after the period | on the last day | plus the payments in between | what the books should say |

  The opening balance is corrected in the same way. After that, opening + credit − debit = closing holds again.
- **Three categories are paid out by Stripe together:** top-ups, terminal payments and payment requests. They share the Stripe period.
- **A payment request marked as paid by hand counts with the Stripe payments,** because the backend puts both in one category (`service/payment-request-service.ts:643,660`; `service/transfer-service.ts:362-374`). It gets no category of its own (maintainer call, 2026-12-24). When there is one in the period, the Stripe total is that much higher than the payouts. Its description says that it was fulfilled externally, so it can be recognised in the list.
- **Amounts are before Stripe's fees.** SudoSOS does not know the fees; the books record them separately.
- **The Stripe period is one unbroken stretch.** If Stripe pays one payment earlier than an older one, a small difference stays. SudoSOS does not read payouts from Stripe.
- **Some Stripe payments never become a transfer, or do so later.** A payment on a closed request is refused (`service/payment-request-service.ts:738-763`), and a failed settlement is retried for days and dated when it succeeds. `backoffice/audit-log` shows both, as `payment_request.settle_refused` and `*.settle_failed`.
- **Bounds.** The Stripe period runs from 1 ms before the second of its first payment up to the second after its last payment. The 1 ms covers SQLite timestamps stored as text without fractional seconds. Ignore this margin when checking that the last payment is at least as late as the first. The corrections use exactly these instants and those of the period, so nothing is counted twice or missed.

### VAT on bookkeeping documents (`N3`)

The documents that go into the books must show the VAT: rate, amount without VAT, VAT and amount with VAT. Most already do.

| Document | Shows VAT today |
|---|---|
| Invoice, seller payout, purchase receipt, sales and purchase report | Yes, per rate |
| Fine report, inactive administrative cost report | Yes. These reports are the documents for the books, not the receipts of single fines and fees |
| Write-off | Yes, since PR #728. A write-off is booked with the high VAT group (`service/write-off-service.ts:134`). PDFs made before that show no VAT and say that none is due |
| Transfer receipt, payout request | No, and that stays so |

Existing write-off PDFs and all receipts stay as they are (maintainer call, 2026-12-24). `backoffice/debt-and-fines` owns the write-off document. The overview itself shows no VAT.

### VAT groups

- The rate is fixed when the group is created. A new rate is a new group (`entity/vat-group.ts`). `PUT /vat-groups/:id` replaces `name`, `hidden` and `deleted` together, so every change refetches the group first and sends all three.
- A hidden group leaves the product form but stays on its products. A group used by a product cannot be deleted (`409 VAT_GROUP_IN_USE`), and neither can the one that write-offs and the reports use (`409 VAT_GROUP_CONFIGURED`). Both checks are on the server (`service/vat-group-service.ts`).

## 1. User Stories (Parity Checklist)

- [x] The BAC PM sees the SudoSOS balance at the start and end of a fiscal year, month or own period, with credit, debit and balance per transfer category (`S1: the categories explain the change in balance`)
- [x] The BAC PM opens a category that differs and sees the transfers that add up to it (`S2: a category opens the transfers that add up to it`)
- [x] The BAC PM gives Stripe payments their own period and sees what the balance post in the books should be (`S3: a Stripe period explains payouts that arrive later`)
- [x] The BAC PM sees seller payouts per organ (`S4: seller payouts are split per organ and belong to the month they cover`)
- [x] The figures stay the same when an account is closed later (`S5: closing an account does not change last month's balance`)
- [x] The BAC PM adds, renames, hides, deletes and restores a VAT group (`S6: the BAC PM manages VAT groups`)
- [x] The BAC PM sees when a seller payout was reversed and paid out again (`S7: a reversed seller payout is recognisable`)
- [x] People without the permissions see no entry, and maintenance blocks ordinary sessions (`S8: only permitted people see the overview`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`all`, full token) under `/backoffice/financial-reporting`. | `index.ts:255,258,259,263` |
| **RBAC permissions** | **Overview tab:** `get:all:Balance:*` and `get:all:Transfer:*`, both needed. **VAT groups tab:** `create:all:VatGroup:*` or `update:all:VatGroup:*`, each action on its own grant; the product count also needs `get:all:Product:*`. Entry: either tab. Never `get:all:VatGroup`, which every user holds, and never `get:organ:Balance` of committee sellers, because no endpoint here serves `organ`. | `controller/balance-controller.ts:81-86`; `controller/transfer-controller.ts:89-99`; `controller/vat-group-controller.ts`; `rbac/default-roles.ts:96-98,234-236` |
| **Who holds them** | `Super admin`. The DB-only role `SudoSOS - BAC PM` gets both tabs, and `SudoSOS - Audit` (Financial Audit Committee) the overview (maintainer call, 2026-12-24). An admin checks both roles before go-live. The UI checks grants, never role names. | `rbac/permission-vocabulary.ts:65,138,172-174`; `docs/backend-nuance-audit.md` §4 |
| **Allowed `UserType`s** | **Actor:** any backoffice account with the grants. **Counted in the balance:** every type except `POINT_OF_SALE`. | `service/balance-service.ts:296`; `packages/api/src/backoffice-access.ts` |
| **`active: false` behavior** | **Actor:** allowed, except an inactive `LOCAL_ADMIN` (`401`). **Counted:** always. | `middleware/token-middleware.ts` |
| **`acceptedToS: NOT_ACCEPTED`** | **Actor:** `403`; the shell sends them to `/backoffice/tos`. | `middleware/restriction-middleware.ts` |
| **`deleted: true` behavior** | **Actor:** `401`. **Counted:** yes, through `includeDeleted=true`. | `service/balance-service.ts:210` |
| **Maintenance mode (`503`)** | No route is exempt; `overrideMaintenance` sessions keep working. | `middleware/restriction-middleware.ts` |
| **Client-enforced-only rules** | (1) `includeDeleted=true` on every balance request. (2) The period rule above on every request, and the Stripe bounds on the Stripe rows. (3) One clock reading per load for a period that ends now. (4) Refetch a VAT group before each `PUT`. | `service/balance-service.ts:115,121,210`; `service/transfer-service.ts:508-511` |

## 3. Scope & Non-Goals

- **In scope:** `/backoffice/financial-reporting` with the tabs Overview and VAT groups; the Stripe period; the same period rule in the transfers tab of `backoffice/transactions-transfers`.
- **Out of scope:**
  - Closing or locking a period, and entering or storing the balance post from the books.
  - The audit log (`backoffice/audit-log`).
  - Balances per account or account type (`backoffice/users`, `backoffice/debt-and-fines`).
  - Any VAT administration or declaration.
  - Reading payouts or fees from Stripe. Draft PR #5 (totals of top-ups and terminal payments in a period) is covered by the Stripe rows here.
  - Creating reports or payouts (`backoffice/debt-and-fines`, `backoffice/seller-settlements`).

### 3a. Layout

Follows `docs/design/DESIGN.md`: full width, no subtext, right-aligned tabular amounts, size-matched skeletons, state in the URL. Sidebar entry `"Financial overview"` / `"Financieel overzicht"` in the `ledger` domain. Tabs `?tab=overview|vat` show only when permitted.

**Period.** The current fiscal year runs from 1 July to 30 June. Choose a fiscal year from 2022/2023 onwards, a month or custom dates. The URL uses `since` and `until` for the first and last day. It omits them for the current fiscal year unless a Stripe period is set. The start cannot be in the future. A running period stops now and shows “Balance now”.

**Overview table.** Columns: category, credit, debit, balance. This is the order of the old overview, completed with the missing categories. Groups open in place.

| Row | Credit | Debit | Opens into |
|---|---|---|---|
| **Opening balance** | | | |
| Stripe payments | ✓ | | Top-ups, Terminal payments, Payment requests |
| Seller payouts | | ✓ | One row per organ |
| *space* | | | |
| Invoices | ✓ | ✓ | Invoices, Credit invoices |
| Fines | ✓ | ✓ | Fines, Waived fines |
| Inactive administrative costs | | ✓ | |
| Write-offs | ✓ | | |
| Payout requests | | ✓ | |
| *space* | | | |
| Manual transfers | ✓ | ✓ | Credits, Debits |
| Reversals | ✓ | ✓ | Returned to accounts, Taken from accounts |
| **Total change** | ✓ | ✓ | |
| **Closing balance** | | | |

- Every category shows, also at €0.00, so a row can be compared with an empty one in the books.
- The closing balance is the largest figure on the page, because it is the one that is compared.
- The total change is the sum of the categories. `summary.total` is not used, because it also holds transfers between accounts.
- The closing balance comes from `GET /balances/summary`, not from adding up the rows. When the two agree, a check mark says `"The categories explain the change"`. When not, a warning shows the difference. For a period that ends now, the page first loads once more, because a transfer may have been posted in between.
- A category name opens the transfers tab with that category and period. A seller row adds the organ (`?from=`), and notes a reversal: `"€97.00 reversed on 5 November"`.

**Stripe period.** The Stripe row has a button `"Stripe period"`.

- The dialog has two lists, one around the start and one around the end of the period. Each holds the Stripe payments of 14 days before and after, oldest first, with account, date, time, category, description and amount, and loads more on request. The user picks the first and the last payment that count. Payments in the same second go together.
- The dialog shows the payment count and total before Stripe fees. If the total fails to load, retry without losing the selection. Apply is disabled until the total loads.
- Applying keeps the report dates in the URL and sets `?stripeSince=` and `?stripeUntil=` (instants). `"Same as period"` removes them. Changing the period removes them too.
- With a Stripe period, the Stripe row shows its own dates, and both balances show three lines: `"SudoSOS balance"`, `"Stripe payments not in this period"` and `"Balance in the bookkeeping"`. The last one is then the largest figure.

**VAT groups tab.** One table card with tall rows and no pager; the header holds the title, “Show deleted” (`?deleted=1`) switch and New VAT group button, and restore failures stay visible above the table. The table shows name, rate and status; Delete is an outline button with a red icon. “Show deleted” reveals deleted groups for restoration. Choose the rate when creating a group. Later edits can change only its name and visibility. With `get:all:Product`, the delete dialog checks how many products use the group and links to them. If the count fails, retry before confirming. The server refuses deletion while products or reporting settings use the group.

## 4. Acceptance Scenarios

One Playwright test per scenario in `e2e/specs/backoffice/financial-reporting.spec.ts`, named `<ID>: <title>`, under `pnpm verify`. The BAC PM is a `MEMBER` with a role holding `get:all` on `Balance`, `Transfer`, `User` and `Product`, and `create` and `update:all` on `VatGroup`. Every scenario starts with `scenario reset`; the dev seed's own rows carry the time of the reset, long after the fixture.

**October fixture (2024).** Accounts start at zero.

| When | What | Amount |
|---|---|---|
| 28 Sep | Anna tops up | €50.00 |
| 30 Sep | Bram tops up; Stripe pays it out in October | €15.00 |
| October | Purchases at organ `"BAC"`: Anna €18.50, Frank €25.00, Gijs €7.50, an invoice account €40.00 | €91.00 |
| October | Anna buys at organ `"Cie"` | €4.00 |
| 10 Oct | Anna tops up | €30.00 |
| 15 Oct | A guest pays `"BAC"` by card | €6.00 |
| 20 Oct | Carla pays a payment request through Stripe | €42.75 |
| 22 Oct | Dirk's payment request is marked as paid by hand | €12.25 |
| October | The invoice account's purchases are invoiced | €40.00 |
| October | Frank is fined €5.00, of which €3.00 is waived | |
| October | Gijs's debt is written off, which closes his account | €7.50 |
| October | Carla is paid out in full | €42.75 |
| October | Hanna gets a manual credit, which is reversed the same day | €5.00 |
| 31 Oct | Eva tops up; Stripe pays it out in November | €20.00 |
| 1 Nov 00:00 | Seller payouts over October: `"BAC"` €97.00, `"Cie"` €4.00 | €101.00 |

### S1: The categories explain the change in balance
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture.
- **Action:** Opens the overview, picks fiscal year 2024/2025, then October 2024. Reloads and goes back.
- **Visible outcome:** October opens at €65.00. Stripe payments €111.00, of which payment requests €55.00, invoices €40.00, fines €3.00 credit and €5.00 debit, write-offs €7.50, seller payouts €101.00, payout requests €42.75, manual transfers €5.00 credit, reversals €5.00 debit; inactive administrative costs €0.00. The total change is €166.50 credit, €153.75 debit, €12.75. The closing balance is €77.75, with the check mark. The fiscal year opens at €0.00 and closes at €77.75. Reload keeps the month and Back returns to the year.
- **Backend side effect:** None. For October: one `GET /transfers/summary` and two `GET /balances/summary` with `includeDeleted=true`, following the period rule. `verify-balances` passes.

### S2: A category opens the transfers that add up to it
- **Why:** this is how a difference with the books is found.
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture.
- **Action:** Opens “Seller payouts” in the running period and returns to the overview. Selects October 2024, expands “Stripe payments” and opens “Top-ups”. Returns and opens “Seller payouts”.
- **Visible outcome:** The transfers tab shows the exact bounds of the running report. For October, Anna’s €30.00 and Eva’s €20.00 add up to the €50.00 shown for top-ups. The breadcrumb returns to the same overview. The two seller payouts total €101.00.
- **Backend side effect:** None. `GET /transfers` with the category and the same bounds as the overview.

### S3: A Stripe period explains payouts that arrive later
- **Why:** the books hold Bram's top-up in October and Eva's in November.
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture.
- **Action:** On October, opens `"Stripe period"`, picks Bram's €15.00 as the first payment and Dirk's €12.25 as the last, and applies. Reloads. Then chooses `"Same as period"`.
- **Visible outcome:** The dialog shows 5 payments, €106.00, and Dirk's says that it was fulfilled externally. After applying, Stripe payments read €106.00 and the other rows stay the same. The opening balance reads €65.00, minus €15.00, balance in the bookkeeping €50.00. The closing balance reads €77.75, minus €20.00, balance in the bookkeeping €57.75. The total change is €7.75, with the check mark. Reload keeps the Stripe period; `"Same as period"` restores S1's figures.
- **Backend side effect:** None. The three Stripe categories are requested with the Stripe period and for the stretch before each end.

### S4: Seller payouts are split per organ and belong to the month they cover
- **Why:** the payout over October is dated 1 November 00:00.
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture; organ `"Cie"` is deleted afterwards.
- **Action:** Opens Seller payouts on October, then picks November.
- **Visible outcome:** October shows `"BAC"` €97.00 and `"Cie"` €4.00, although `"Cie"` no longer exists. November opens at €77.75 and shows €0.00 for seller payouts.
- **Backend side effect:** None. `GET /transfers?category=sellerPayout` for the period, all pages.

### S5: Closing an account does not change last month's balance
- **Why:** the backend leaves closed accounts out unless asked.
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture; in November Bram is paid out €15.00 and his account is deleted.
- **Action:** Opens October.
- **Visible outcome:** October still closes at €77.75 with the check mark.
- **Backend side effect:** None. Without `includeDeleted` the same request gives €62.75.

### S6: The BAC PM manages VAT groups
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** VAT groups `"High 21%"` with one product, `"Reports 21%"` set as the high VAT group, and unused `"Old 19%"`.
- **Action:** Creates `"Low 10%"` after a refused blank name and a refused rate of 210. Renames it to `"Reduced 10%"` and hides it. Tries to delete `"High 21%"` and `"Reports 21%"`. Deletes `"Old 19%"`, shows deleted groups and restores it.
- **Visible outcome:** The new group appears in place, its rate read-only when edited, and is marked hidden. `"High 21%"` says that 1 product uses it, with a link. `"Reports 21%"` says that write-offs and reports use it. `"Old 19%"` disappears and comes back.
- **Backend side effect:** One `POST`, then `PUT`s that each send all three fields. `409 VAT_GROUP_CONFIGURED` for `"Reports 21%"`. A direct `PUT` that deletes `"High 21%"` answers `409 VAT_GROUP_IN_USE`.

### S7: A reversed seller payout is recognisable
- **Why:** the payout counts twice in October, and the sums still add up.
- **Actor:** BAC PM.
- **Precondition (Scenario CLI):** the October fixture; the `"BAC"` payout of €97.00 is reversed on 5 November and paid out again over October.
- **Action:** Opens Seller payouts on October, then picks November.
- **Visible outcome:** October shows €194.00 for `"BAC"`, with the note that €97.00 was reversed on 5 November, and closes at -€19.25 with the check mark. November opens at -€19.25, shows €97.00 credit under Reversals and closes at €77.75.
- **Backend side effect:** None. `verify-balances` passes.

### S8: Only permitted people see the overview
- **Actor:** (a) a member with only `get:all:Transfer`; (b) a member with only `update:all:VatGroup`; (c) a committee seller; (d) the BAC PM during maintenance.
- **Precondition (Scenario CLI):** `arrange-custom-role`, `arrange-organ-member`; `set-maintenance --on` for (d).
- **Action:** Each opens the backoffice and then `/backoffice/financial-reporting`.
- **Visible outcome:** (a) and (c) have no entry and get the no-access state. (b) sees only VAT groups, without `"New VAT group"` and without a product count. (d) sees the maintenance notice and stays signed in.
- **Backend side effect:** The UI causes no `403`. With (c)'s token, `GET /balances/summary` and `GET /transfers/summary` answer `403`. `503` for (d).

Proof screenshots: S1 (light and dark, `1280x800`), S3 (dialog and result), S6 (refused delete), and S1 at `768x900` and `390x844`.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | A seller payout over June is dated 1 July 00:00 (`service/seller-payout-service.ts:241`). | It belongs to June, here and in the transfers tab. | June (2026-12-24) |
| `N2` | Stripe pays out days later, so one period for everything never matches the books. | A Stripe period picked by its first and last payment, and a corrected balance that shows what the books should say. It lives in the URL and is not stored. | Yes, with the corrected balance (2026-12-24) |
| `N3` | The write-off PDF shows no VAT and says that none is due (`service/pdf/write-off-pdf-service.ts:50-58`; `html/base.html.ts:54`). Receipts of single fines, waivers and fees show none either. | Fix new write-off PDFs. Leave existing PDFs and the receipts. | Keep existing PDFs and receipts as they are (2026-12-24) |
| `N4` | Payment requests marked as paid by hand count as payment requests, next to the ones paid through Stripe (`service/payment-request-service.ts:643,660`). | Give them their own category and row. | No, leave them together (2026-12-24) |
| `N5` | Invoices and payout requests can land in another month in the books. | No own period; the transfers behind the row explain it. | A look at the transfers is enough (2026-12-24) |
| `N6` | The Financial Audit Committee does the yearly check. | `SudoSOS - Audit` gets the overview. | Yes (2026-12-24) |

## 6. API & Data Contract

- **Generated operations** include `calculateTotalBalances`, `getTransferSummary`, `getTransferAggregate`, `getAllTransfers`, `getAllVatGroups`, `getSingleVatGroup`, `createVatGroup`, `updateVatGroup` and `getAllProducts`.
- **Domain wrappers (`staleTime: 0`, `retry: false`):**
  - [Financial overview](../../packages/api/src/domains/financial-overview.ts) reads the clock once per attempt. `useFinancialOverview` shares the running period’s cutoff with `useSellerPayoutsByOrgan` and the transfer links. It retries once if the figures disagree. `useStripePayments` lists payments around each boundary. `useStripeTotals` totals the selection. The overview adjusts each balance for payments between the report and Stripe boundaries.
  - [VAT groups](../../packages/api/src/domains/vat-groups.ts) provides `useVatGroups` to the catalog and financial overview. `useVatGroupProductCount` checks usage before deletion. `useUpdateVatGroup` reads the latest group before applying edits. Both create and update invalidate the VAT group list, group details, product lists and audit log.
- **`BE-write-off-document-vat` contract:** a new write-off PDF prints the rate, the amount without VAT, the VAT and the total, split with `splitVat`, and leaves out the sentence that no VAT is due. €7.50 at 21% is €6.20 and €1.30. Existing PDFs are not made again. Backend tests check the HTML, because `pnpm verify` replaces the PDF compiler with a stub.
- [Backoffice access](../../packages/api/src/backoffice-access.ts) grants entry when either tab is available. The overview requires both `get:all:Balance` and `get:all:Transfer`. Creating or updating VAT groups requires the corresponding `all` grant on `VatGroup`.
- **Pure logic (`hooks/*.pure.ts`, unit-tested):** fiscal years and months; the period rule across both clock changes; table rows and groups; the Stripe corrections for a start and end that lie before and after the period; search params; the VAT form schema (name trimmed 1-255, rate 0-100; the create request sends the chosen `hidden` value and `deleted: false`).
- [Transfer categories](../../packages/api/src/transfer-categories.ts) define which transfers count as credits and debits. Both screens use [DateRangeFields](../../apps/backoffice/src/lib/DateRangeFields.tsx) and [transferPeriodBounds](../../apps/backoffice/src/lib/period.pure.ts). The transfers tab accepts exact instants for running reports and Stripe periods. Purchases use `dateRangeBounds`.
- **Client state:** TanStack Router search params only. No new `@sudosos/ui` primitives; the overview unfolds its rows with `Collapse`, the VAT groups use `TableCard`.
- **Scenario CLI (`backend/cli/scenario/backoffice-financial-reporting.ts`):** `arrange-october` builds the fixture through the owning services (Stripe payments through `StripeWebhookService` with synthetic events), dates the rows with `setCreatedAt` and clears the balance caches. `set-high-vat-group --vat-group-id`. Reuses `arrange-custom-role`, `arrange-organ-member`, `arrange-vat-group`, `arrange-product`, `delete-user`, `set-maintenance` and `verify-balances`.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-24).
- [x] `N1`-`N6` answered (2026-12-24). No backend blockers.
- [ ] Merge [PR #749](https://github.com/GEWIS/sudosos/pull/749) into `develop` to document the BAC balance, seller payout dates and Stripe payout delays in `backend/docs/content/general/1-core-concepts.md`.
- [x] Playwright specs cover `S1`-`S8` with ARIA handles under `NODE_ENV=test`.
- [x] Unit tests cover periods, Stripe selections, table totals, URL parameters, VAT validation and query invalidation.
- [x] Each tab has loading, empty, failed and loaded stories, and a test that loading and loaded have the same size.
- [x] `pnpm check` and `pnpm verify backoffice/financial-reporting` pass, with proof in `e2e/proof/`.
- [x] [Project #14](https://github.com/orgs/GEWIS/projects/14) lists this slice as `Verified`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-write-off-document-vat` | Fixed | Older write-off PDFs omitted the VAT breakdown. | [PR #728](https://github.com/GEWIS/sudosos/pull/728) added VAT to new PDFs. [PR #732](https://github.com/GEWIS/sudosos/pull/732) brought the change to `next`. |
| `BE-balance-history-cost` | Hardening | A balance on a past date ignores every cache row newer than that date and sums the whole ledger (`service/balance-service.ts:115,121`); the overview asks for two. Draft PR #375 measured 470 seconds for all users on a past date, on a synthetic ledger of 5 million transactions. | Finish PR #375. |
