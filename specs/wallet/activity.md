# Slice Spec: `wallet/activity`

- **App:** `wallet` | **Domain:** Wallet | **Wave:** `1` | **Status:** `Draft` (Stage A)
- **Baseline:** `next` (`6abbc809`).
- **Backend controllers:** `backend/src/controller/{user,transaction,transfer}-controller.ts`. Backend citations below are relative to `backend/src/` unless noted.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (Transactions, Transfers, Balance, Invoices, Seller payouts), `2-key-workflows.md`.
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`. A fresh read-only Nuance Auditor ran `docs/nuance-auditor-prompt.md` across all six layers (2026-12-15), and a separate builder check read the draft. Findings are folded into sections 0 and 2-8.

> Quarantine: use backend contracts and history, never the legacy `frontend/`.

## 0. Intent and the shared ledger package

Members open the wallet to check their balance, top up and see where their money went. On a computer the third reason dominates. This slice gives them the full history of their own account, where every kind of entry reads correctly and opens a detail view.

The back office will show the same history for one member (`backoffice/users`). So the logic and the components live in a new feature package, **`@sudosos/ledger`** (`packages/ledger`), built like `@sudosos/auth`: pure logic, React components and its own EN/NL locales in one package that any app can use. This slice builds the package and its first consumer.

- **Goals:** every entry a member can reach has a correct label, sign, amount and detail; the history pages back to the first entry; the home preview and this page render rows the same way.
- **Non-goals:** the global "all transactions" list for admins (entries without a single viewpoint, "A → B"); admin actions such as editing or deleting; filtering by kind; export or PDF; history of deleted accounts.
- **Anti-goals:** a label that is wrong about real money (for example an invoice reversal shown as a manual correction); a row that silently disappears because it could not be read; a whole list that fails because one entry could not be read; showing a member text that was written for admins.

### Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **A. New `packages/ledger` feature package** | One more package to set up (architecture doc, ESLint scope). One implementation for the wallet page, the home preview and the back office. | **Chosen** (maintainer, 2026-12-15) |
| B. Build in `apps/wallet`, extract later | Least setup now. Cross-app imports are banned, so the back office forces a move and cleanup later. | Rejected |
| C. Logic in `packages/api`, row and detail as plain components in `@sudosos/ui` | No new package. One concept split over two packages, and each app repeats the wording and translation glue. | Rejected |

### Package shape (`@sudosos/ledger`)

- **`describeEntry(record, accountId)`** in `src/describe.pure.ts`: a pure function that turns one `FinancialMutationResponse` into a `LedgerEntry` seen from `accountId`, or an `unreadable` entry that keeps its id, date and reason. Fully unit-tested; no React, no i18n.
- **`LedgerEntry`**: `key` (`transaction-<id>` | `transfer-<id>`), `kind` (table below), signed `cents` from the account's view, `date`, optional `counterparty` (name), optional `enteredBy` (name, purchases only), optional `pointOfSale` (name), and the raw relation needed for its detail.
- **`describePage(records, accountId)`** de-duplicates by `key` (the buyer and seller sides of the transaction query can both return one transaction, `service/transaction-service.ts:957-962`), keeps the server order, and reports duplicates in development only.
- **Components:** `LedgerList` (rows grouped by day), `LedgerRow`, `LedgerEntryDialog` (the detail frame: a sheet on phones, a centred dialog from 640 px) and `LedgerEntryDetail` (its content: a shared shell plus one body per kind group, see [Entry detail frame](#entry-detail-frame)). Text comes from the package's own locales. Money uses `@sudosos/ui` `Money`. `LedgerRow` keeps `data-transfer` for the top-up return flow (`specs/wallet/balance-and-topup.md`).
- **Data:** query hooks stay in `@sudosos/api` (`domains/activity.ts`). The package never fetches directly.
- **Lint and docs:** `@sudosos/eslint-config` applies the `packages/auth` rules (no raw effects, no module state, no raw queries) to `packages/ledger`. `docs/frontend-architecture.md` lists the package.

### Entry kinds (from the account's viewpoint)

Sign: money **from** the account is negative, money **to** it is positive (`entity/transactions/transfer.ts:57-60`). The wallet is for people: members, local users, local admins, invoice accounts and vouchers. They buy and they hold a balance; they never sell. Kinds marked "No" in the last column are organ-side and exist in `describeEntry` only for the back office. If one reaches a wallet anyway, it renders like any other row rather than being hidden. Transactions only reach the list when the account is the buyer (`from`) or a seller (`to`); a purchase the account only entered for someone else does not (`service/transaction-service.ts:934-944`).

Migrated payment-request credits may also retain their deposit. Ignore that deposit for classification. For other overlapping relations, report in development and apply the following precedence: deposit, payment request, terminal payment, invoice, credit invoice, payout request, seller payout, fine, waived fines, write-off, inactive administrative cost, none.

| Kind | Source | Sign | Row label (EN) | Detail shows | Member can reach it |
|---|---|---|---|---|---|
| `purchase` | transaction, `from` is account | − | Purchase at *configured name* | One product list with quantities and line totals, receipt total, time, and card payment if applicable | Yes |
| `purchaseForYou` | as `purchase`, `createdBy` is present, `createdBy.id !== from.id`, and `paidByTerminal` is false | − | Purchase at *configured name* · entered by *name* | As purchase, plus who entered it | Yes |
| `sale` | transaction, `from` is not account (so account is a seller; the response has no `to`, `controller/response/transaction-response.ts:48-54`) | + | Sale at *point of sale* | No detail link. `value` is the account's share only (`service/transaction-service.ts:838,941-944`) | No: only `ORGAN` accounts own containers (`controller/request/validators/container-request-spec.ts:71`). Kept for the back office |
| `topUp` | transfer with `deposit` | + | Top-up | Amount, “Added on” date and time, and a From/To route: from “iDEAL or card” (“You paid online”) to “Your SudoSOS balance”. The transfer exists only after success (`service/stripe-service.ts:325-339`), so the route confirms the money arrived. The Stripe id in the transfer description is never shown. | Yes |
| `paymentRequest` | transfer with payment request | + | Payment request *description* paid | “Paid on” date and time, a route from “Payment request” to “Your SudoSOS balance” with who asked (“Requested by *name*”, or “You requested it yourself”), and the request description under “Request”, omitted when empty. A request can have multiple credits. Its `fulfilledBy` identifies who marked the request paid and cannot establish how each credit was paid, so it is not shown. The transfer description (a Stripe id or the external-fulfilment audit text) is never shown. | Yes |
| `cardPayment` | transfer with terminal payment | + | Paid by card | Links to the purchase it paid when its transaction id is present. | Yes |
| `invoice` | transfer with `invoice` | + | Invoice *reference* | Under the amount: “The purchases on this invoice are paid by bank transfer, so their total was added to your balance.” The reference beside the time, then the invoice description in full (admin free text, wraps). When `invoice.currentState.state` is `DELETED` (`service/invoice-service.ts:174`), a “Status” panel says “Reversed” and that the amount was taken off again in a separate “Invoice *reference* reversed” entry. The transfer's `Invoice Transfer` text is never shown | Yes |
| `invoiceCredit` | transfer with credit invoice | − | Invoice *reference* reversed | Under the amount: “The invoice was cancelled, so the amount it had added to your balance was taken off again.” “Reverses invoice *reference*”, a link that opens the invoice's own entry when `creditInvoice.transfer` is present, and the invoice description. The transfer's `Deletion of Invoice` text is never shown | Yes |
| `payout` | transfer with `payoutRequest` | − | Payout to your bank | “Paid out on” and “Requested on” dates, and a route from “Your SudoSOS balance” to “Your bank account”. A member's own balance payout (ToS 3.5), not a seller payout. The transfer exists only once approved (`service/payout-request-service.ts:253-261`). The bank account number and name in the response are never shown | Yes |
| `sellerPayout` | transfer with `sellerPayout` | − | Seller payout *reference* | “Paid out on” date, a route from the seller's sales balance to “Outside SudoSOS”, the `sellerPayout.reference` and the period. Never the `Seller payout: …` transfer description | No: seller payouts debit the organ (`service/seller-payout-service.ts:122-127`). Kept for the back office |
| `fine` | transfer with `fine` | − | Fine | Amount and “Fined on” date and time (the handout moment, `service/debtor-service.ts:158-166`). Plain-language explanation of the rule: balances are checked on set dates, the member was €5 or more in debt on two checks in a row (the −€5 limit is hard-coded in `service/debtor-service.ts`), a warning email follows the first check, and the bigger the debt, the bigger the fine (`backend/docs/content/general/2-key-workflows.md`, “Fine round”). How to avoid one: keep the balance above zero. A note that a waiver appears as its own “Fines waived” entry, because the fine itself says nothing about waivers. A “Details” line shows the transfer's server `description` word for word (English only, omitted when empty), the only place the reference balance and date exist. It is never parsed, translated or reformatted. No structured round date or reference balance is in the response (`BE-ledger-fine-detail`). A €0.00 fine can exist (`:144-155`): it is shown as is, with “Nothing was taken from your balance for this fine.” under the amount. Layout: “Details” sits beside “Fined on” in the when row; the body has “Why”, then “Avoid a fine” in a tinted panel, then the quieter “Waivers” note. | Yes |
| `finesWaived` | transfer with `waivedFines` | + | Fines waived | Amount and “Waived on” time. Under the amount: “The organisation waived these fines in full.” when the amount covers every fine in `waivedFines.fines`, “… waived part of these fines.” when it does not, and “… waived your fines, in full or in part.” when the fines are missing; each ends “This amount was added back to your balance.” “For these fines” lists each fine with its “Fined on” time and amount, as the fine entries show them. The fines carry no transfer id, so they are not links. A later waiver replaces the earlier transfer (`service/debtor-service.ts:418-427`). The transfer's `Waived fines` text is never shown | Yes |
| `writeOff` | transfer with `writeOff` | + | Debt written off | Amount, “Written off on” time and “What happened”: the organisation wrote off the debt, the amount brought the balance back to zero and the account was then closed (`service/write-off-service.ts:131-172`). The transfer's `Write off` text is never shown | No: a write-off deletes the account (`service/write-off-service.ts:167-172`). Kept for the back office |
| `inactivityFee` | transfer with `inactiveAdministrativeCost` | − | Inactivity fee | Amount, “Charged on” time, “Why” and an “Avoid this fee” panel. The rule (`service/inactive-administrative-cost-service.ts`): members and local users with money on their account and no purchase or transfer for three whole years (earlier inactivity fees do not count) are charged the configured `administrativeCostValue`, capped at their balance, so it never puts them in debt; a warning email goes out after two years (`mailer/messages/inactive-administrative-cost-notification.ts`). Avoid it with a purchase or top-up at least once every three years. The transfer's `InactiveAdministrativeCost Transfer` text is never shown | Yes |
| `transferIn` / `transferOut` | transfer with both sides set, no relation | + / − | From *name* / To *name* | “Received on” / “Sent on” date, a route between the counterparty (“Another account” when it has no name) and “Your SudoSOS balance”, and the description, omitted when empty or a server template | Yes |
| `manualCredit` / `manualDebit` | transfer with one side empty, no relation | + / − | Correction | “Corrected on” date, a route between “Balance correction” (“Made by the treasurer”) and “Your SudoSOS balance”, and the admin's text under “Reason given” (plain text), omitted when empty or a server template, including the historical external-fulfilment audit message | Yes |
| `unreadable` | missing payload, unsupported currency or precision, account on neither side | none | Entry can't be shown | Its date and a short reason; the rest of the list still renders | — |

On the home preview, history page and receipt, use the configured name as purchase context, for example “Purchase at BAC Borrel” or “Aankoop bij BAC Borrel”. Use “Purchase” or “Aankoop” when the name is missing or blank. The receipt heading names the dialog and shows the configured name once. Its single product list keeps each recorded line across all containers, with seller names and container structure omitted. The receipt total appears once below the products. Transfer dialogs use the entry label as their heading and show the amount once, in the same format as the row, on the right of an “Amount” (“Bedrag”) label. In a receipt the product lines and the total use the same format and share one amount column: the euro signs line up and the last digits meet the right edge, at every width, so long Dutch product names wrap in the label column and never push an amount. The total keeps the type size of the lines and is set apart by weight and a rule above it. Loading, unavailable, and failed details each use their own localized heading. The loading placeholder has the shape of the loaded dialog (a label with its amount on the right, then lines of detail) so the dialog does not jump when the entry arrives. The same receipt opens from a row, a card payment or a direct link.

`createdBy` is never empty in practice (`entity/transactions/transaction.ts:93-94`, `service/transaction-service.ts:894`); `describeEntry` treats a missing one as the account itself.

When the wallet has a configured financial contact, the buyer's loaded receipt offers “Don’t recognise this purchase?” below the total. The link opens a localized email draft with the receipt number, date, configured name when present, the person who entered it when shown on the receipt, the products and prices, and a prompt to add details. The buyer decides whether to send it. See [wallet purchase report configuration](../../README.md#wallet-purchase-reports).

### Entry detail frame

Every entry opens in the same frame, `LedgerEntryDialog`, so the wallet and the back office show a detail the same way. It uses `DialogContent` with `layout="sheet"` from `@sudosos/ui`.

| Width | Presentation | Why |
|---|---|---|
| Phones, below 640 px (designed at 390 x 844) | A bottom sheet: full width, rounded top corners, resting on the bottom edge. It is as tall as its content, up to the screen height minus 2.5 rem, so a strip of the list stays visible above it. It slides up; with reduced motion it fades. | The wallet is for one-handed use ([design charter](../../docs/design/DESIGN.md#choose-density-by-context)). A short transfer, the most common detail, lands in the lower half where the thumb already is. A centred dialog with 16 px gutters gave up a tenth of the width, so long Dutch product names wrapped sooner. Phone users know a sheet that rises from the bottom as "a detail of the row I tapped". |
| From 640 px (designed at 1280 x 800) | A centred dialog, 32 rem wide, at most the screen height minus 4 rem. | On a computer members compare their history; a narrow dialog keeps the reading width of a receipt and leaves the list in place behind the scrim. A side panel was considered and rejected: the dialog is modal either way, and a panel would put the close control far from the row that opened it. |

At both widths:

- **Long receipts scroll inside the frame.** The title, amount and body scroll together in the frame's body. The page behind does not move.
- **The close control stays put.** It is a 44 px button pinned to the top right corner, on the card colour, so text scrolls under it, never over it. The title keeps clear of it. It gets focus when the frame opens, so the first Enter never acts on a link the member cannot see, such as the purchase report link below a long receipt. Escape and the scrim close the frame too. On the activity page the system back gesture also closes it, because the entry is in the URL; that is the closest close control for a thumb. The sheet has no grab handle, because it cannot be dragged.
- **Focus returns** to the row that opened the entry, or to the page heading after a direct link (S4, S9).
- **Motion** follows the shared dialog timing. Reduced motion swaps the slide for a short fade.

The **header** is the same for every kind:

1. The **title** is the entry label from the row, as the dialog's heading. It wraps; it never ellipsizes.
2. The **amount row** shows "Amount" ("Bedrag") on the left and the signed amount on the right, in the row's format: `Money` with `variant="delta"` and `alignCurrency`, a minus sign for debits, the success colour only for a credited top-up. Transfers only: a purchase has no amount row, because its receipt total below the products is its amount, shown once. A group may add a short note below it.
3. The **when row** shows the date and time, quieter than the title. A group may rename it (the fine says "Fined on") and add facts beside it, such as who entered a purchase.

Below the header, the kind's body starts after a fine rule. Every amount in a dialog, in the header or the body, shares one right-aligned column: the euro signs line up and the last digits meet the right edge of the content, at every width (`moneyColumns` and `AmountRow` in `detail/parts.tsx`).

### Where a kind's detail lives

`packages/ledger/src/components/detail/` holds the detail. Each kind group owns its own folder: its body, its locale files, its stories and its gallery. Change only your own group's files. A change to the shell, the frame or the shared parts is a separate change for whoever owns the shell.

| Part | Kinds | Files |
|---|---|---|
| Shell (shared) | header, loading, failed, not found, unreadable, purchase report slot | `LedgerEntryDetail.tsx`, `LedgerEntryDialog.tsx`, `kind-detail.ts`, `parts.tsx`, `locales/{en,nl}.json`, `story-kit.tsx`, `gallery-kit.tsx`, `detail.fixtures.ts`, `LedgerEntryDetail.stories.tsx`, `LedgerEntryDialog.stories.tsx` |
| Purchases | `purchase`, `purchaseForYou`, `cardPayment`, `sale` | `purchases/` |
| Payments | `topUp`, `paymentRequest`, `transferIn`, `transferOut`, `manualCredit`, `manualDebit`, `payout`, `sellerPayout` | `payments/` |
| Charges | `fine`, `finesWaived`, `inactivityFee`, `writeOff`, `invoice`, `invoiceCredit` | `charges/` |

A group plugs into the shell with one `KindDetailGroup` (`kind-detail.ts`): an optional `dateLabel`, `facts` for the when row, an `AmountNote` under the amount, and the `Body` below the header. The purchases body places the report action the shell passes in. Group strings live in the group's `locales/{en,nl}.json` and are merged under `ledger.detail`, so keys keep their `detail.*` path. A unit test fails if two files define the same key, so a group cannot override another group's text. The shared file holds the labels several groups use: "Status", "Reference" and "Description".

The **gallery** in Storybook (`pnpm --filter @sudosos/ui storybook`, "Ledger / Entry detail gallery") has one folder per group plus "Shared states". It holds two stories per kind, `<Kind>Desktop` at 1280 x 800 and `<Kind>Phone` at 390 x 844, side by side, so a reviewer can step through every kind at both sizes; switch "Mode" in the toolbar for dark. Shared states cover unreadable, loading, failed and not found. Each story opens the real frame and checks it: its size and position, no sideways scroll, a 44 px close control with focus that the title keeps clear of, and every amount in one right-aligned column. The accessibility check runs on each. A sale has no wallet detail (`N4`), so its gallery story shows the not-found state the wallet shows. The behaviour stories ("Ledger / Entry detail") keep the per-kind assertions.

## 1. User Stories (Parity Checklist)

- [ ] A member can read their full history, newest first, page by page (`S1`, `S2`).
- [ ] A member can tell every kind of entry apart by its label and sign (`S3`, `S4`).
- [ ] A member can open a purchase and see what they bought, where, and who entered it (`S5`, `S6`).
- [ ] A member can open any transfer and see what it was for, also from a link (`S4`, `S7`).
- [ ] A member can narrow the history to a date range (`S8`).
- [ ] A member sees the same rows on the home preview as on this page and can jump from one to the other (`S9`).
- [ ] An inactive member or an invoice account can read their history; an unreadable entry never hides the others (`S10`, `S11`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (own). Route `/activity` in the authenticated tree. | `controller/user-controller.ts:370-381`, `controller/transaction-controller.ts:109-112`, `controller/transfer-controller.ts:87-90` |
| **RBAC permissions** | List: `get:own:Transfer:*` **and** `get:own:Transaction:*` (BE-activity-permissions, fixed). Purchase detail: `get:own:Transaction:*`, where own means the account is `from` or `createdBy`. Transfer detail: `get:own:Transfer:*`. | `controller/user-controller.ts:372-378`, `controller/transaction-controller.ts:569-589`, `controller/transfer-controller.ts:114-128` |
| **Allowed `UserType`s** | People with the `User` role: `MEMBER`, `VOUCHER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`. `ORGAN` also has the role but is not a wallet user: organs never buy (`service/transaction-service.ts:397-399`) and are managed in the back office. Require a full token (no POS scope) and both list permissions for the page, menu item and preview links. Keep existing balance and preview reads for accounts permitted to use the home page; only `pnpm verify` proves this, since development skips RBAC (`rbac/role-manager.ts:81`). | `rbac/default-roles.ts:60-67` |
| **`active: false` behavior** | Allowed. Reads do not check `active`. | `middleware/token-middleware.ts:119-131` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked by the session slice's pre-ToS gate. | `specs/wallet/session.md` |
| **`deleted: true` behavior** | The account cannot sign in (`middleware/token-middleware.ts:127-130`) and the list returns 404 for it (`controller/user-controller.ts:1680-1686`). A deleted counterparty still shows by name. | `service/transfer-service.ts:152-153` |
| **Maintenance mode (`503`)** | Blocked with the shared maintenance notice unless the token has `overrideMaintenance`. | `specs/wallet/session.md` |
| **Client-enforced-only rules** | Render admin-written `description` as plain text. Use only the session's own id. The wallet shows purchase detail only for the buyer, even when the API permits the creator. Transfers require the account on either side. An unavailable detail shows no fields. | `controller/transfer-controller.ts:114-128`, `controller/transaction-controller.ts:584-588` |

## 3. Scope & Non-Goals

- **In scope:** `/activity` page with paging and a date range in the URL; a detail dialog per entry, also opened from the URL; the `@sudosos/ledger` package; the home preview moved onto `LedgerList` (this changes `specs/wallet/balance-and-topup.md`: an unreadable entry shows inline instead of replacing the card with an error; its tests move with it); an "Activity" item in the app menu.
- **Out of scope:** payouts (N1), the admin "all transactions" list, admin actions, filtering by kind (`BE-ledger-kind-filter`), CSV or PDF export, transaction PDFs, history of deleted accounts. Operators’ recent till transactions belong to [POS checkout](../../docs/frontend-architecture.md).

## 4. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/wallet/activity.spec.ts`, named `<ID>: <title>`. Reset the isolated Scenario DB per test. New Scenario CLI fixtures go in `backend/cli/scenario/wallet-activity.ts`. Use distinct timestamps only where the test is about order.

| Scenario | Story | What the member sees | Backend proof |
|---|---|---|---|
| **S1: History is newest first, grouped by day** | The member has three purchases and two top-ups at different times. They open `/activity`. | `/activity` shows 5 rows newest first, grouped by day. The euro signs line up and the final digit of each amount meets the right edge. The centered card has one page heading and fits the period control beside it at 390 px. | Reads only. |
| **S2: The member pages through older and newer entries in groups of 20** | The member has 45 entries at different times. They page to older entries and back. | Page 1 shows 20. Older goes to `?page=2` and shows the next 20, then page 3 shows 5. Newer returns to page 2. Browser Back also restores the preceding page. Newer is disabled on page 1 and Older on page 3. A page past the end shows an empty state with a link to page 1. | Reads only. |
| **S3: Every kind of entry has its own label and sign** | The member has one entry of every kind they can reach (kinds table, last column "Yes"). | Each row has its own label and the right sign. No row reads "Correction" except the manual ones. | Reads only. |
| **S4: Each transfer opens its detail, and closing keeps the member's place** | As S3. The member opens each transfer in turn and closes it again. | Each detail shows the fields in the kinds table, with the amount on the right of its “Amount” label. The fine explains the rule without any reference balance or threshold. Close restores the opening row, scroll position and page. Following the paired purchase keeps a single detail in history. Direct links close to the underlying list and focus its heading. | Reads only. |
| **S5: A purchase across two containers shows one product list** | The member bought two products from two sellers, each from its own container, in one purchase. They open it. | The receipt shows the configured name once as the dialog title, the time, both products in one list with quantity and line total, and one receipt total below the products that matches the row. The line totals and the receipt total share one right-hand column at 390 px as well as on desktop. Seller and container names are absent. A direct link opens the same receipt and report link. The draft identifies the receipt, date, configured name, products and total. | `GET /transactions/:id` only. |
| **S6: A purchase entered by another member names who entered it** | Another member entered a purchase for this member at the till. | The row, detail and email draft say who entered it. The draft matches the active language. | Reads only. |
| **S7: An entry link opens on top of page 1 and hides what is not yours** | The member opens `/activity?entry=transfer-<id>` for one of their own transfers that is not on page 1. Then for another member's transfer. Then for an id that was deleted. | The own one opens on top of page 1. The other two show the same "not found", whether the server said 403 or 404, without showing any data. | `GET /transfers/:id` for the first; nothing is rendered for the others. |
| **S8: Picking a month narrows the history, and clearing it restores everything** | The member has entries in three months. They pick one month, then clear it. | Only that month's rows, with `fromDate`/`tillDate` in the URL as `[first day, first day of next month)` in the browser's time zone; clear restores all. | Reads only. |
| **S9: The home preview shows the same rows and links to all activity** | The member has six entries and opens the wallet home. | Home shows the 5 newest with the same labels as `/activity`, and a "See all activity" link opens `/activity`. A home row opens its detail over the wallet home, preserving its URL and scroll position. Closing the dialog returns focus to the row. | Reads only. |
| **S10: An inactive member and an invoice account can read their history** | An inactive member and an `INVOICE` account each have history and open `/activity`. | Both read their history. | Reads only. |
| **S11: Failed reads recover, and a deleted purchase says so** | Loading the list fails, then the member retries. Separately, loading a detail fails. Separately, a purchase is deleted after the list loaded, and the member opens it. | A retry control recovers the list. A failed detail shows retry inside the dialog; the list stays. A purchase deleted meanwhile shows "This entry no longer exists". | Reads only. |
| **S12: The history card shows placeholders while it loads and does not move when the rows arrive** | The member opens `/activity` while the server is slow to answer. | The page heading and period control are already there. Where the rows go, grey placeholder rows grouped under day headings stand in for the first page of 20, with a placeholder where the paging buttons go, and a screen reader hears "Loading activity" once. When the history arrives the card keeps its position and width, and the rows take the place of the placeholders. A failed or empty history fills the same card. With reduced motion on, the placeholders do not pulse. | Reads only. The test holds the history request open and releases it later. |

Unit tests (`describe.pure.test.ts`) cover every row of the kinds table, the precedence order, sign from both sides, a missing creator, a different creator on a member purchase, and a card-paid purchase with a different creator, self-transfer, a €0.00 fine, unsupported currency and precision, a missing payload, and de-duplication.

Use a single page heading inside the wallet card, “Activity” in English and “Activiteit” in Dutch. Keep the period control beside the title when space allows and use second-level headings for the day groups. Center the card at all widths and let it fill the available space up to 48 rem (768 px). Show pagination for histories with multiple pages. Keep the date and entry notes quieter than row labels. Across all visible days and in the home preview, line up the euro symbols and right-align the localized figures with two decimal places. Use a nonbreaking space after the euro sign in both languages and a minus sign directly before the digits for debits. In English, show € 12.50 for a credit, € −4.50 for a debit and € 0.00 for zero. Dutch uses a decimal comma. Use the success text colour for a credited top-up amount in its row and receipt. Other ledger amounts use the normal foreground. Place one prominent total below the flat purchase lines. The detail frame is described in [Entry detail frame](#entry-detail-frame).

Use the [ledger row sizing rule](../../docs/design/DESIGN.md#share-a-visual-language) for the history and home preview. Keep titles and secondary text on separate lines in rows that open details. Preserve the full text in the row's accessible name and in the detail. Keep unreadable entries and their reasons visible even when the text wraps.

While a page loads, show the real heading and period control and a placeholder only for the data: 20 rows under day headings (`LedgerListSkeleton` from `@sudosos/ledger`, which shares the row geometry of the real list) and a footer placeholder as tall as the paging buttons. The wallet does not keep the previous page's rows while the next one loads, so a new page or period shows the placeholders again; stale money rows under a new page number or month would mislead. Refetching a page already on screen keeps its rows.

Capture the short history from S1, and one detail per kind group at desktop and 390 px: the top-up and payment request (payments) and the fine (charges) from S4, the purchase (purchases) from S5. `ActivityDriver.proof()` saves the desktop shot and a `-phone` shot at 390 x 844 with the dialog still open. In S6, check the Dutch dark-mode list and receipt at 320 px with long point-of-sale and product names. The row title ellipsizes and the receipt heading wraps.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | `docs/frontend-architecture.md:157` puts "request or cancel own balance payout" in this slice. It is a write flow with its own rules (bank details, amount against balance, cancel states). | Move payouts to a new `wallet/payouts` card. This slice only shows payout entries. | Approved (maintainer, 2026-12-15: accepted the default) |
| `N2` | Paging is an offset over two merged tables. An entry inserted anywhere (new, or backdated: seller payouts use `endDate`, admins can backdate manual transfers, `service/seller-payout-service.ts:123`, `service/transfer-service.ts:190`) shifts later pages, so a row can repeat or be skipped (`service/user-service.ts:501-538`). History can also change: transactions and manual transfers are hard-deleted, and an edit can move a purchase to another buyer (`service/transaction-service.ts:1098-1105,1130`, `service/transfer-service.ts:428-434`). | Accept for now. `describePage` drops repeated keys. Track cursor paging under `BE-ledger-paging`. | Agent call (2026-12-15); maintainer may override in spec review |
| `N3` | Three kinds of real money arrive as a bare transfer with no relation, so they would read as "Correction": card terminal payments (`service/terminal-payment-service.ts:277-282`), paid or marked-paid payment requests (`service/payment-request-service.ts:489,503-508,562-567`), and invoice reversals (`service/invoice-service.ts:254-259`; `creditInvoice` not loaded or emitted, `service/transfer-service.ts:148-167,266-277`). A marked-paid request's description also contains the admin's user id and reason. | Fix on `develop` first in one change, `BE-ledger-transfer-links`. Stage B waits for it. | Approved (maintainer, 2026-12-15: backend first) |
| `N4` | Sales and seller payouts belong to organ accounts (`controller/request/validators/container-request-spec.ts:71`, `service/seller-payout-service.ts:122-127`). A sale's detail is not readable with `own`, and an `ORGAN` reading its own sale gets 403 (`controller/transaction-controller.ts:583-588`). | Out of the wallet. `describeEntry` keeps both kinds for the back office; no wallet scenario covers them. | Approved (maintainer, 2026-12-15: the wallet is for members) |
| `N5` | A card terminal purchase produces two entries: the purchase (−) and the card credit (+), so the balance does not move (`service/terminal-payment-service.ts:272-282`). They may tie on time. | Show both rows. The purchase row says "Paid by card"; the credit row links to the purchase. | Agent call (2026-12-15); maintainer may override in spec review |

## 6. API & Data Contract

- **Generated hooks:** `getUsersFinancialMutationsOptions({ path: { id }, query: { take: 20, skip, fromDate, tillDate } })`, `getSingleTransactionOptions({ path: { id } })`, `getSingleTransferOptions({ path: { id } })`. Paths relative to `/v1`. `tillDate` is exclusive (`service/transaction-service.ts:858-860`, `service/transfer-service.ts:225-248`); send ISO timestamps with an offset.
- **Domain wrappers (`packages/api/src/domains/activity.ts`):** `useRecentActivity` (existing, `take: 5`), `useLedgerPage(id, { page, fromDate, tillDate })`, `useTransactionDetail(id, accountId)`, `useTransferDetail(id, accountId)`. All `staleTime: 0`, cache isolated per session. Top-up invalidation already covers the `getUsersFinancialMutationsQueryKey` family. A detail maps 403 and 404 to the same "not found". A purchase detail uses its own fresh `totalPriceInclVat`, buyer and creator. Its response has no history-row `value`.
- **Client state:** route search params `page` (1-based; a page past the end shows the S2 empty state), `fromDate`, `tillDate`, `entry` (`transaction-<id>` | `transfer-<id>`), validated with zod. No store, no raw effects.
- **New `@sudosos/ui` primitives:** none. `DialogContent` gained `layout="sheet"` for the [entry detail frame](#entry-detail-frame).

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Nuance Auditor ran (2026-12-15). `N1`, `N3` and `N4` decided by the maintainer; `N2` and `N5` are agent calls open to review.
- [x] `BE-ledger-transfer-links` merged on `develop`, merged `develop -> next`, `pnpm generate:api` run.
- [x] Playwright `S1`-`S12` pass with proof screenshots of the list, a purchase detail and a transfer detail on phone and desktop.
- [x] `describeEntry` unit tests cover the kinds table; Storybook covers every row kind in the grouped list and every applicable detail, including unreadable entries, with accessibility checks. Sales have no detail link.
- [x] `specs/wallet/balance-and-topup.md` and its tests updated for the shared rows.
- [x] `pnpm check`, `pnpm build:apps`, `pnpm verify` pass. EN/NL parity.
- [x] Board card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-ledger-transfer-links` | Blocker | Credit invoices, terminal payments and payment-request payments create transfers the response cannot identify (`service/transfer-service.ts:148-167,266-277`; `entity/transactions/terminal/terminal-payment.ts:123-125`; `entity/transactions/transfer.ts:150-175`; `service/payment-request-service.ts:503-508,562-567`). | Fixed in #304. `TransferResponse` exposes the credit invoice, terminal payment with its transaction id, and payment request. |
| `BE-ledger-paging` | Hardening | Page N loads `skip + take` rows from both tables, then slices in memory; `skip` is unbounded (`service/user-service.ts:506-528`, `helpers/pagination.ts:104-107`). | Track; consider a cursor (`createdAt`, type, id) and a cap. |
| `BE-activity-direction` | Hardening (existing) | Ties on `createdAt` have no stable order (`service/user-service.ts:525-526`); a terminal payment's purchase and credit can tie (`service/terminal-payment-service.ts:272-282`). | Add a tie-break by id in the same change as paging. |
| `BE-ledger-kind-filter` | Hardening | The combined endpoint has no kind filter, although `TransferCategory` exists for transfers (`service/transfer-service.ts:59-79`). | Track; needed before filtering by kind. |
| `BE-ledger-duplicate-sale` | Hardening | The user transaction query `UNION`s buyer and seller sides with different `value`s, so a transaction with the account on both sides returns twice (`service/transaction-service.ts:957-962`). Legacy data only. | Track; the client de-duplicates. |
| `BE-ledger-payout-status` | Hardening | The payout response takes the last element of an unsorted status relation (`service/payout-request-service.ts:87-88`). | Track; the wallet does not show the status. |
| `BE-ledger-fine-detail` | Hardening | Fine responses omit the handout round and reference balance, which only exist in server-formatted English text (`service/debtor-service.ts:158-166,310-315`). | Track; the wallet shows the server description verbatim. Structured fields are only needed for a translated, locale-formatted version. |
| `BE-ledger-deleted-history` | Hardening | The list returns 404 for deleted users, so nobody can read a written-off account's history (`controller/user-controller.ts:1683`). | Track for `backoffice/users`. |
