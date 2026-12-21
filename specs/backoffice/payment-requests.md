# Slice Spec: `backoffice/payment-requests`

- **App:** `backoffice`
- **Domain:** Money In
- **Wave:** `3`
- **Status:** `Approved`
- **Backend controllers:** `backend/src/controller/payment-request-controller.ts` (`/v1/payment-requests`), `backend/src/controller/user-controller.ts:505-525` (`GET /v1/users`, beneficiary picker). Not used: `GET /v1/users/:id/payment-requests` (`user-controller.ts:402-409,1805-1855`) and the public `backend/src/controller/payment-request-public-controller.ts`.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` ("Payment requests"), `backend/docs/content/general/2-key-workflows.md` ("Payment request (shareable payment link)"), `backend/docs/content/general/3-system-architecture.md` ("Audit log"), `backend/src/entity/payment-request/payment-request.ts`, `backend/src/service/payment-request-service.ts`, `backend/src/service/payment-request-checkout-service.ts`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` plus fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`) on this draft
- **Related work:** depends on `specs/backoffice/shell.md` for `/backoffice/login`, the Money In navigation entry and the authenticated layout. The share link points at `/pay/:id`, reserved for `wallet/public-pay`, which has no spec yet; until it ships the link opens nothing. No wallet slice owns a member's own requests yet (`wallet/balance-and-topup` excludes them, `specs/wallet/balance-and-topup.md:48`). Credits show in `wallet/activity` and `backoffice/transactions-transfers`. Uses `BE-payment-request-input-500`, `BE-payment-request-status-filter-type`, `BE-payment-request-open-intents`, `BE-payment-request-mark-paid-response`, `BE-payment-request-cancel-lock`, `BE-payment-request-list-order`, `BE-payment-request-beneficiary-cancel`, `BE-payment-request-fulfil-deleted` and `BE-payment-request-automation` from `specs/BACKEND_ISSUES.md`. Closing accounts with debt connects this slice to `backoffice/operations/user-sync` (sync deactivation) and `backoffice/debt-and-fines`.

> **Quarantine rule:** Author and implement this slice strictly from backend sources (`backend/src/`, `backend/docs/content/general/`, `backend/test/`, git history). Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

**Who it is for.** A payment request is a top-up request: money comes in and credits the beneficiary's balance. It is not a payout. Its main use is **paying off debt on inactive and closing accounts**: alumni whose membership expired, and accounts a sync or a treasurer deactivated because their balance was not zero. These people often cannot sign in any more, so the email with the link is their only way to pay (`BE-payment-request-email`). The same holds for `INVOICE` accounts of other associations and `LOCAL_USER` accounts whose owners forget their password.

Active users with debt are not the target. They should top up in the wallet and keep using SudoSOS, and fines already push them to do that. A treasurer can still send them a request by hand, and can opt an account into monthly statements, but nothing sends links to active users by default.

### Four ways to ask an account for money

Two questions separate them: does the account get an **invoice** (a formal document with VAT for the other party's books), and does a **person or the backend** start it? An invoice is only needed when the other party asks for one; otherwise a top-up request is simpler, because it just credits the balance.

| Mode | What the account gets | Started by | Status |
|---|---|---|---|
| **Manual top-up request** | A payment link for an amount, usually the debt | A treasurer, for any eligible account | **This slice** |
| **Automatic top-up request** | A payment link for exactly the debt, in an email. Two triggers: the account is closed with debt (by a sync or a treasurer), or the account is opted into a **monthly statement** (an overview of purchases since the last statement plus the link, only when the balance is negative) | The backend | Planned: `BE-payment-request-automation`. This slice shows these requests with an "Automatic" badge |
| **Invoice paid through a top-up request** | An invoice plus a payment link to pay it | A treasurer creating an invoice | Planned: Draft card "Design invoices paid through payment requests" (settlement design still open) |
| **Automatic invoicing** | A periodic invoice, paid through a payment link | The backend, for accounts opted into automatic invoicing (`InvoiceUser.automatic` exists but nothing reads it) | Later: builds on the previous row |

Each account has one **billing mode**: *Manual* (default), *Monthly statement* (automatic top-up request) or *Automatic invoice*. A single choice rather than separate switches, so an account never gets both a statement and an invoice for the same purchases. Closure debt links apply whatever the billing mode. The global switch is a server setting, off by default, like `allowGewisSyncDelete`, set in `backoffice/operations/server-settings`.

**Automatic debt links (backend, later).** When a sync or a treasurer deactivates an account with debt, in later emails to inactive accounts, and in monthly statements, the backend creates a payment request for exactly the debt and puts its link in the email. Each account has at most one open debt link; when the debt changes, the old link is cancelled and a new one issued (`BE-payment-request-automation`). This slice shows those requests next to manual ones.

- [ ] A treasurer can list every payment request with beneficiary, amount, status, expiry and creator, filter by status, beneficiary, creator and creation date, and keep filters and page in the URL (`S1`)
- [ ] A treasurer can send a payment request to an inactive or closing account with debt, with the amount prefilled from that debt (`S3`)
- [ ] A treasurer can also create a payment request for an invoice account, local user or member; the beneficiary gets the link by email, and the treasurer can copy it too (`S2`)
- [ ] A treasurer can tell automatic debt links from manual requests and filter on them (`S12`)
- [ ] Invalid input is caught before sending, and server rejections keep what was typed (`S4`)
- [ ] A treasurer can open a request and see who it is for, who made it, when it expires, and who cancelled or settled it (`S5`)
- [ ] A treasurer can cancel a pending request (`S6`)
- [ ] A treasurer can record a bank transfer by marking a pending request paid with a reason, crediting the balance once (`S7`)
- [ ] Paid, cancelled and expired requests cannot be cancelled or marked paid, and a request settled in the meantime refreshes instead of failing silently (`S6`, `S8`)
- [ ] A user without `get:all` payment-request access sees no Payment requests link and gets 403 from the API (`S9`)
- [ ] During maintenance, a non-override session sees the maintenance notice while an override administrator keeps working (`S10`)
- [ ] On a server without Stripe, the page says payment links are not enabled (`S11`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | **Authenticated (all).** `/v1/payment-requests` is mounted after `TokenMiddleware` and only when `config.stripe.enabled`. Without Stripe every route answers Express's default 404, which has no JSON body (`S11`). The unauthenticated `/v1/payment-requests-public` belongs to `wallet/public-pay`. | `backend/src/index.ts:219,298-301,347-351` |
| **RBAC permissions** | List: `get:all:PaymentRequest:*`. Read one and cancel: `get`/`update` with relation `own` when the caller is the **beneficiary** (`for`), else `all`; the creator gets no `own` relation, and a beneficiary can cancel a request a treasurer made for them (`N1`). Create: `create` with `own` when `forId` is the caller, else `all`. Mark paid: always `update:all:PaymentRequest:*`. The default `User` role holds only `own` grants and is also given to `ORGAN`, which can never be a beneficiary. `Super admin` (`LOCAL_ADMIN`) holds all. Production treasurers get these grants through DB-only roles that §4 of the audit does not list (`N2`). The picker also needs `get:all:User:*`. Proof runs under `NODE_ENV=test`. | `backend/src/controller/payment-request-controller.ts:73-132,162-176`; `backend/src/rbac/default-roles.ts:72-73,115-119,214-219`; `backend/src/controller/user-controller.ts:505-525`; `backend/src/rbac/role-manager.ts:80-120`; `docs/backend-nuance-audit.md` §4 |
| **Allowed `UserType`s** | **Caller:** any type whose roles grant the permissions. **Beneficiary:** `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`. `ORGAN` and `INTEGRATION` get `400 INVALID_BENEFICIARY`. `POINT_OF_SALE` and soft-deleted users get `404 BENEFICIARY_NOT_FOUND`, because the lookup excludes them before validation runs. | `backend/src/controller/payment-request-controller.ts:264-268,299-303`; `backend/src/service/user-service.ts:276-290`; `backend/src/service/payment-request-service.ts:68-73,207-219` |
| **`active: false` behavior** | **Caller:** allowed, except an inactive `LOCAL_ADMIN`, whose token is rejected with 401 `INVALID_TOKEN` and not refreshed. **Beneficiary:** allowed on purpose, so alumni can settle debt. The picker offers inactive users. | `backend/src/middleware/token-middleware.ts:110-114`; `backend/src/index.ts:201-203`; `backend/src/service/payment-request-service.ts:195-206` |
| **`acceptedToS: NOT_ACCEPTED`** | 403 `TOS_NOT_ACCEPTED` on every route. Shell routes pre-ToS sessions to `/backoffice/tos` first. PIN/NFC/EAN (lesser) tokens get 403 `LESSER_TOKEN_FORBIDDEN`; backoffice sessions never carry one. | `backend/src/middleware/restriction-middleware.ts:127-133,148-156` |
| **`deleted: true` behavior** | **Caller:** 401 `INVALID_TOKEN`; the client signs out. **Beneficiary:** 404 at create; rejected at payment start. A request whose beneficiary was deleted later still lists and reads, and mark-paid still credits the deleted user (`N5`). | `backend/src/middleware/token-middleware.ts:110-114`; `backend/src/service/payment-request-checkout-service.ts` (`startPayment`); `backend/src/service/payment-request-service.ts:471-516`; `backend/src/service/transfer-service.ts:200-202` |
| **Maintenance mode (`503`)** | No `availableDuringMaintenance` override: every route returns 503 unless the token has `overrideMaintenance`. | `backend/src/middleware/restriction-middleware.ts:105-113` |
| **Client-enforced-only rules** | Mirror server validation in the form: amount above €0 in EUR with precision 2, expiry strictly in the future, description at most 255 characters, mark-paid reason non-empty and short enough to fit the transfer description (Section 6). Today these return 500 instead of 400 (`BE-payment-request-input-500`). Offer only eligible beneficiary types. Hide Cancel and Mark paid unless `status === 'PENDING'`. Gate the page and each action on `can(...)` with relation `all`. | `backend/src/service/payment-request-service.ts:267-293,481-504`; `backend/src/controller/payment-request-controller.ts:299-306,441-448` |

### Status and settlement semantics checked in backend code and tests

- Status is derived, not stored: `PAID` > `CANCELLED` > `EXPIRED` > `PENDING`, from `paidAt`, `cancelledAt` and `expiresAt` against the server clock (`entity/payment-request/payment-request.ts`, `status` getter). The list filter uses the same predicates in SQL (`service/payment-request-service.ts:333-416`).
- A pending row can turn `EXPIRED` while the page is open. Render the server's `status`, show "Expired" once `expiresAt` passes on the client, and refetch on focus.
- Cancel and mark-paid reject every non-`PENDING` state with `409 INVALID_STATE_TRANSITION`, including `EXPIRED` (`service/payment-request-service.ts:426-430,476-480`).
- A late Stripe success on an `EXPIRED` request still sets it `PAID` (`service/payment-request-service.ts:537-540`).
- A Stripe success on a `CANCELLED` request still credits the balance, and the request stays `CANCELLED` (`service/payment-request-service.ts:565-584`).
- Today neither cancel nor mark-paid closes checkout sessions already started from the share link. Finishing one later credits the balance again (`2-key-workflows.md`: "An external fulfilment and a later successful Stripe attempt can both credit the same request"). `N3` makes the backend close them first (`BE-payment-request-open-intents`).
- Cancel takes no row lock and saves the copy loaded at policy time, so a Stripe settlement landing in between can end up both paid and cancelled (`controller/payment-request-controller.ts:172-175,325-333`; `BE-payment-request-cancel-lock`). Mark-paid locks the row (`service/payment-request-service.ts:454,464-469`).
- `paidAt` with `fulfilledBy: null` means Stripe settled it; `fulfilledBy` set means an administrator marked it paid.
- Mark-paid creates a transfer from nowhere to the beneficiary with description `PaymentRequest <uuid> fulfilled externally by <actorId>: <reason>` (`service/payment-request-service.ts:492,506-511`). The transfer subscriber then clears the beneficiary's fines if the balance is no longer negative (`subscriber/transfer-subscriber.ts:38-41`).
- The mark-paid 200 response has no `createdBy`, because the locked reload loads no relations (`service/payment-request-service.ts:464-469`; `BE-payment-request-mark-paid-response`).
- The backend sends no email or notification about a request today, although `1-core-concepts.md` and the entity docs describe "an email with an amount and a URL" (no payment-request code in `src/mailer` or `src/notifications`). The beneficiaries this slice serves never sign in, so without that email they never learn of the request (`BE-payment-request-email`).
- Create, cancel and mark-paid write audit entries (`payment_request.create`, `.cancel`, `.mark_fulfilled`) in the same transaction (`controller/payment-request-controller.ts:282-297,332-340,430-439`). Viewing them belongs to `backoffice/financial-reporting`.

### Proposed defaults (no open question)

- **Expired requests:** hide Cancel and Mark paid. The detail says a late bank transfer is recorded by creating a new request for the same amount and marking it paid.
- **Beneficiary picker:** show Create only when `can('create','all','PaymentRequest','*')` and `can('get','all','User','*')` both hold. `GET /users` filters on one `type`, so the picker queries without `type`, excludes deleted users, and shows `ORGAN`, `INTEGRATION` and `POINT_OF_SALE` disabled with "Cannot receive payment links".
- **Default expiry:** 14 days ahead at 23:59 local time, with 7, 14 and 30 day presets.
- **Sharing:** the backend emails the link to the beneficiary when the request is created (`BE-payment-request-email`). After create, the dialog says where the email went and also shows the link with a copy button, for a beneficiary with no email address or one who lost the mail.
- **Debt prefill:** after a beneficiary is picked, the dialog loads their balance (`GET /balances/:id`, `useUserBalance`). When it is negative, it shows "Pay off debt (€X)", fills the amount with the debt and the description with "Debt payoff", and keeps both editable. A zero or positive balance shows no prefill. The balance is read once when the beneficiary is picked; the amount is fixed after create, so a later fine needs a new request. Without `get:all:Balance` the dialog skips the prefill.
- **Automatic requests:** once `BE-payment-request-automation` ships, a request is automatic when its creator is the backend's system user (or its `source` says so). The list then shows an "Automatic" badge and a Manual/Automatic filter. Until then every request is manual and the filter is hidden.

## 3. Scope & Non-Goals

- **In scope:**
  - Route `/backoffice/payment-requests` (list) and `/backoffice/payment-requests/$uuid` (detail), under the Money In navigation entry (gate in `N4`).
  - List: beneficiary name (with an "Inactive" badge when `for.active` is false), amount, status badge, expiry, creator, created date. Filters `status` (one value, `BE-payment-request-status-filter-type`), beneficiary, creator, and a creation date range. Pagination `take`/`skip`. All in typed URL search params. Newest first; the backend order is fixed to `createdAt DESC`.
  - Create dialog: beneficiary picker, amount in euros (prefilled with the debt when the balance is negative), expiry date and time, optional description; on success the share link with a copy button.
  - Automatic debt links: an "Automatic" badge and a Manual/Automatic filter, enabled once `BE-payment-request-automation` ships.
  - Detail: every field of `BasePaymentRequestResponse`, the share link while `PENDING`, how it was settled (online or marked paid, and by whom), who cancelled it, and the Cancel and Mark paid actions.
  - Cancel with confirmation. Mark paid with a required reason and a confirmation that names the euro amount and the beneficiary.
  - Loading, empty, failed, not-enabled, refetching and loaded states; skeletons match loaded row geometry.
- **Out of scope:**
  - The public checkout at `/pay/:id` and starting a Stripe session (`wallet/public-pay`). The backoffice never calls `POST /payment-requests/:id/start`.
  - A member's own requests in the wallet.
  - The Stripe attempts, intents or credit transfers of a request; the response has no such fields. Credits show in `backoffice/transactions-transfers`.
  - Editing amount, expiry or description: no update endpoint exists; cancel and create a new one.
  - Creating automatic debt links: the backend does that on deactivation and in emails to inactive accounts (`BE-payment-request-automation`). Bulk "send links to all inactive debtors" belongs to `backoffice/debt-and-fines`.
  - Automatic payment requests for active users with debt: they top up in the wallet, and fines push them to.
  - Refunds.
  - Invoices via payment link: a separate backend design first, because whether the invoice or the payment credits the balance depends on how the treasurer reconciles Stripe; then a "Send payment link" action in `backoffice/invoices`. Tracked by the Draft card "Design invoices paid through payment requests" on [SudoSOS v2](https://github.com/orgs/GEWIS/projects/14), which holds the settlement options and the treasurer's questions.
  - Writing the email itself: the backend owns its template and sending (`BE-payment-request-email`). A resend action waits for that work too.
  - The audit log view (`backoffice/financial-reporting`).

## 4. Acceptance Scenarios

Run every scenario under `NODE_ENV=test` with Stripe enabled, except `S11`. Unless a scenario says otherwise, the actor is the treasurer: a `MEMBER` with the `SudoSOS - BAC PM` role arranged as in `N2`. `LOCAL_ADMIN` with `Super admin` appears only as the maintenance-override actor in S10.

### S1: A treasurer finds payment requests by status, person and date, and the view survives a reload
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** `arrange-payment-request` (`backend/cli/scenario/payments.ts`) gains a `--state pending|expired|cancelled|paid-online|paid-marked` option; non-pending states are set through the entity after creation, since `createPaymentRequest` refuses a past expiry. For member Anna it arranges a pending €25 request, an expired €10 request, a cancelled €5 request and a paid €40 request; for member Bram a pending €12.50 request created by a second admin. Creation times are one second apart, because the list has no tie-breaker on equal `createdAt` (`BE-payment-request-list-order`).
- **Action:** Opens Payment requests, filters on Pending, then on beneficiary Anna, then on creator, then on created from 1 March till 12 March, goes to page 2 with a small page size, reloads and presses Back.
- **Visible outcome:** Rows show beneficiary, amount in euros, status, expiry, creator and created date, newest first. Each filter narrows the rows. A request created on 12 March is included, because the end date is inclusive on screen. Filters and page are in the URL and survive reload and Back. An empty result keeps the table frame with an empty message. The loading skeleton matches loaded rows.
- **Backend side effect:** Only `GET /payment-requests` with `status`, `forId`, `createdById`, `fromDate`, `tillDate` (the start of 13 March, because the backend's `tillDate` is exclusive), `take`, `skip`. No writes.

### S2: A treasurer sends a top-up request to another association's invoice account
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** an `INVOICE` account "Study association Example" with an email address and a balance of €-184.20, no requests. That account never signs in.
- **Action:** Opens Create, picks the association, enters €184.20, keeps the default expiry, types "Drinks March", submits, then copies the share link.
- **Visible outcome:** Only after the server confirms, the dialog says the link was emailed to the association's address and shows `<origin>/pay/<uuid>` with a copy button. The new row appears at the top as Pending without a reload. Copying shows a short confirmation.
- **Backend side effect:** One `POST /payment-requests` with `forId`, `amount: { amount: 18420, currency: 'EUR', precision: 2 }`, a future ISO `expiresAt` and the description. A request exists with no `paidAt` and no `cancelledAt`, and an audit entry `payment_request.create` names the treasurer. One email with the `/pay/<uuid>` link is queued for the association (checked in the test mailer, `BE-payment-request-email`). The balance is unchanged.

### S3: A treasurer sends an inactive alumnus a link for exactly their debt, but cannot send one to a committee
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** an inactive member (`active: false`) whose membership expired with a balance of €-42.75, an inactive member with a balance of €3, an `ORGAN` account and a soft-deleted member. The alumni cannot sign in any more.
- **Action:** Picks the indebted alumnus, accepts "Pay off debt (€42.75)", and submits. Then picks the alumnus with €3 and the organ, and searches for the deleted member.
- **Visible outcome:** The indebted alumnus shows an "Inactive" badge; the dialog offers "Pay off debt (€42.75)" and fills €42.75 and "Debt payoff", both still editable. The create succeeds and the dialog says the link was emailed. The alumnus with a positive balance gets no prefill. The organ shows as not eligible; the deleted member is not offered.
- **Backend side effect:** `GET /balances/:id` once per picked beneficiary. One request of €42.75 exists for the indebted alumnus, and an email with the link is queued. Direct API probes return `400 INVALID_BENEFICIARY` for the organ and `404 BENEFICIARY_NOT_FOUND` for the deleted member, and store nothing.

### S4: Invalid input is stopped in the form and server errors keep what was typed
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** member Anna.
- **Action:** Tries an amount of €0, a negative amount, more than two decimals, an expiry in the past and a 256-character description. Then submits a valid form while a route stub answers `400 INVALID_EXPIRES_AT`, and again answering `404 BENEFICIARY_NOT_FOUND`.
- **Visible outcome:** Each client rule shows a message next to its field and sends nothing. Server errors show the server's message in the dialog, which stays open with every value kept.
- **Backend side effect:** No `POST` for client-rejected input; nothing stored. Stubs are needed because the server answers the client-rejected inputs with 500 today (`BE-payment-request-input-500`).

### S5: A treasurer reads who made, cancelled or settled a request
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** the S1 set, plus one request paid online (credit with no `fulfilledBy`), and one marked paid by a second admin with reason "Bank transfer 12 March".
- **Action:** Opens each request from the list and by direct URL.
- **Visible outcome:** Detail shows beneficiary, amount, description, status, created and expiry dates and creator. Pending shows the share link and the Cancel and Mark paid actions. Cancelled shows who cancelled and when. Paid online shows "Paid online" with the date. Marked paid shows "Marked paid by <admin>" with the date. Expired, cancelled and paid show no actions and no share link. An unknown uuid shows a not-found state.
- **Backend side effect:** `GET /payment-requests/:id` per open; `404 PAYMENT_REQUEST_NOT_FOUND` for the unknown uuid. No writes.

### S6: A treasurer cancels a pending request, which closes its open checkouts, and a request settled meanwhile is not cancelled
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** three pending requests for Anna: €25 with an online checkout started but not paid, €8, and €12 whose checkout is processing (Stripe test intent in `processing`).
- **Action:** Cancels the €25 request and confirms; opens Cancel on the €8 request and backs out. With the €8 request's detail open, the Scenario CLI marks it paid, and the treasurer confirms Cancel on it. Then confirms Cancel on the €12 request.
- **Visible outcome:** The €25 request turns Cancelled in place and loses its actions. Backing out sends nothing. The stale cancel shows "This request is no longer pending" and the detail refreshes to Paid. The €12 cancel shows "A payment is being processed. Try again in a few minutes." and the request stays Pending.
- **Backend side effect:** `POST /payment-requests/:id/cancel` 200 sets `cancelledAt` and `cancelledBy` to the treasurer, cancels the started Stripe intent, and writes `payment_request.cancel`; a webhook for that intent can no longer credit Anna. The stale call returns `409 INVALID_STATE_TRANSITION` and the request stays paid. The processing call returns `409 PAYMENT_IN_PROGRESS` and changes nothing (`BE-payment-request-open-intents`).

### S7: A treasurer records a bank transfer, the balance is credited once and fines are cleared
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** Anna with a balance of €-18.40 that includes an unpaid €5 fine, and a pending €18.40 request.
- **Action:** Chooses Mark paid, leaves the reason empty, then types "Bank transfer received 12 March", reads the confirmation and confirms. Before that, tries a reason longer than the allowed length.
- **Visible outcome:** An empty or too-long reason keeps the confirm button disabled and says why, with a live character count. The confirmation names €18.40 and Anna. The request has an online checkout started but not paid, which the backend closes before crediting (`N3`). After confirming, the request shows Paid, "Marked paid by <treasurer>", and no actions.
- **Backend side effect:** One `POST /payment-requests/:id/mark-fulfilled` 200. `paidAt` set and `fulfilledBy` is the treasurer. Exactly one €18.40 transfer from nowhere to Anna is linked to the request (`Transfer.paymentRequest`) with description `PaymentRequest <uuid> fulfilled externally by <treasurerId>: Bank transfer received 12 March`. Anna's balance is €0.00 and her current fine is cleared. An audit entry `payment_request.mark_fulfilled` holds the reason. The started Stripe intent is cancelled, so it can never add a second credit.

### S8: Expired requests are shown as expired and offer no actions
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** a request for Anna that expires a few seconds after arrangement.
- **Action:** Opens its detail while still pending, waits past `expiresAt`, then focuses the window again.
- **Visible outcome:** The status changes to Expired and the actions and share link disappear without a reload. The detail explains how to record a late bank transfer.
- **Backend side effect:** Direct API probes to cancel or mark it paid return `409 INVALID_STATE_TRANSITION`; the request stays expired.

### S9: A member without `get:all` access cannot open payment requests
- **Actor:** `MEMBER` with only the default `User` role (`own` grants on `PaymentRequest`).
- **Precondition (Scenario CLI):** that member and a pending request for another member.
- **Action:** Signs in to `/backoffice/`, looks for Payment requests, then opens `/backoffice/payment-requests` and a request's detail URL directly.
- **Visible outcome:** No Payment requests link. Direct URLs show the not-authorized state with no data or actions.
- **Backend side effect:** With the member's token, `GET /payment-requests`, `GET /payment-requests/:id` (other member's), `POST /payment-requests` for someone else, `POST .../cancel` and `POST .../mark-fulfilled` return 403. Nothing changes.

### S10: Maintenance blocks ordinary sessions while an override administrator keeps working
- **Actor:** `LOCAL_ADMIN` with `Super admin` (override) and the treasurer, whose role lacks `override:all:Maintenance`.
- **Precondition (Scenario CLI):** S1 data; `set-maintenance --on`.
- **Action:** The treasurer reloads the list; the override admin opens it and cancels a pending request.
- **Visible outcome:** The treasurer sees the maintenance notice and stays signed in. The override admin sees the maintenance banner and the list, and the cancel succeeds. Teardown turns maintenance off.
- **Backend side effect:** 503 for the treasurer; 200 for the override admin, and the request is cancelled.

### S11: On a server without Stripe, the page says payment links are not enabled
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition:** the unconfigured backend that `scripts/verify.mjs` starts for `balance-and-topup`, extended to `payment-requests` targets (`VERIFY_NO_STRIPE`).
- **Action:** Opens Payment requests.
- **Visible outcome:** "Payment links are not enabled on this server" in place of the table, with no Create button and no retry loop.
- **Backend side effect:** `GET /payment-requests` answers Express's 404 with no JSON body. Nothing changes.

### S12: A treasurer tells automatic debt links from manual requests
Runs once `BE-payment-request-automation` ships.
- **Actor:** treasurer (`MEMBER` with `SudoSOS - BAC PM`).
- **Precondition (Scenario CLI):** a member with a balance of €-30 whose membership expires: the sync deactivation command (`backoffice/operations/user-sync` scenario helpers) closes the account, so the backend creates the debt link. Plus one manual €10 request for another member.
- **Action:** Opens Payment requests, filters on Automatic, then on Manual, and opens the automatic request.
- **Visible outcome:** The automatic request shows an "Automatic" badge, €30 and the system as creator; the filters show only matching rows. Its detail has the same Cancel and Mark paid actions as a manual request.
- **Backend side effect:** One pending €30 request for the closed member, created by the system, and an expiry email that carries its link. No writes from the backoffice.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | A beneficiary can cancel a debt-collection link a treasurer made for them: the `User` role grants `update:own:PaymentRequest`, and cancel treats the beneficiary as owner (`default-roles.ts:115-119`; `payment-request-controller.ts:102-110,171-176`). | Backend change: `own` cancel applies only when the caller is also the creator (`BE-payment-request-beneficiary-cancel`). | Resolved: a beneficiary must not cancel a request someone else made. Fix on `develop`. |
| `N2` | Admins sign in as members through GEWISWeb or LDAP, but the role dump in `docs/backend-nuance-audit.md` §4 lists no `PaymentRequest` rows, so it is unknown which production role holds the `all` grants. | Run S1–S8 as a `MEMBER` with the production treasurer role instead of `LOCAL_ADMIN`. | Resolved: `SudoSOS - BAC PM` manages payment requests. The Scenario CLI arranges a `MEMBER` with a `SudoSOS - BAC PM` role holding `get`, `create` and `update` with relation `all` on `PaymentRequest` and `get:all:User`; re-derive §4 to confirm the live rows. |
| `N3` | Cancel and mark-paid leave started checkouts open. A later Stripe success credits again after mark-paid, or credits a cancelled request that stays `CANCELLED` (`payment-request-service.ts:449-516,559-585`). The response has no attempt list, so the backoffice cannot see open sessions. | Backend fix before Stage B (`BE-payment-request-open-intents`, Blocker): cancel and mark-paid first cancel every open Stripe intent of the request. If one is already `processing`, refuse with `409 PAYMENT_IN_PROGRESS` and change nothing. A late success on a closed request is refunded or flagged instead of crediting. The backoffice shows the 409 as "try again in a few minutes" (S6). | Resolved: fix the backend. |
| `N4` | `specs/backoffice/shell.md:83` shows the link on `get` OR `create` OR `update` with `all`, but the list needs `get:all` (`payment-request-controller.ts:76-79`). A role with only `create:all` or `update:all` would see the link and then a 403. | Gate the entry on `get:all:PaymentRequest` only and update the shell row (its `index.ts:307-311` citation is also stale; the mount is at `:347-351`). | Resolved: gate on `get:all:PaymentRequest` only; `shell.md` updated. |
| `N5` | Mark-paid never checks the beneficiary, so it credits a user deleted after the request was made (`payment-request-service.ts:471-516`; `transfer-service.ts:200-202`). | Hide Mark paid when `for.deleted` and add a backend check in `fulfillExternally` (`BE-payment-request-fulfil-deleted`). | Resolved: accepted as proposed. |

## 6. API & Data Contract

- **Generated operations (`packages/api/src/generated/sdk.gen.ts`):** `getAllPaymentRequests`, `getSinglePaymentRequest`, `createPaymentRequest`, `cancelPaymentRequest`, `markPaymentRequestFulfilledExternally`; `getAllUsers` for the picker. Not used: `startPaymentRequestAuthenticated`, `getUsersPaymentRequests`, `getPublicPaymentRequest`, `startPaymentRequestPublic`.
- **Domain wrapper (`packages/api/src/domains/payment-requests.ts`):**
  - `paymentRequestsListOptions(filters)` / `usePaymentRequests(filters)` with `{ status, forId, createdById, fromDate, tillDate, take, skip }`, undefined filters omitted. `usePaymentRequest(uuid)` for the detail. `staleTime: 0` (money) and refetch on window focus.
  - `useCreatePaymentRequest`, `useCancelPaymentRequest(uuid)`, `useMarkPaymentRequestPaid(uuid)`. Each invalidates every `getAllPaymentRequests` key and the affected `getSinglePaymentRequest` key. None writes its response into the detail cache, since the mark-paid response lacks `createdBy` (`BE-payment-request-mark-paid-response`). Mark-paid also invalidates the beneficiary's balance, ledger, fines and debtor keys, and `getUsersPaymentRequests`, because it creates a transfer and can clear fines.
  - On `409 INVALID_STATE_TRANSITION`, invalidate list and detail before showing the error, so the screen shows the real state.
  - Errors: `PaymentRequestErrorResponse` codes `INVALID_FILTER`, `BENEFICIARY_NOT_FOUND`, `INVALID_EXPIRES_AT`, `INVALID_BENEFICIARY`, `PAYMENT_REQUEST_NOT_FOUND`, `INVALID_STATE_TRANSITION`, `REASON_REQUIRED` and, after `BE-payment-request-open-intents`, `PAYMENT_IN_PROGRESS` map to messages. `PAYMENT_IN_PROGRESS` also invalidates the detail, since the payment may settle meanwhile. Body-validator 400s (`{ valid: false, errors }`) use a separate parser. A 404 with no JSON body on the list means Stripe is off (S11). 403, 500 and 503 stay distinct.
  - Domain contract test for invalidation and error mapping; exports in `packages/api/src/index.ts`.
- **Form schemas (feature-local Zod):**
  - Create: `forId` integer of an eligible user. `amountCents` integer ≥ 1, entered as euros with at most two decimals and sent as `{ amount, currency: 'EUR', precision: 2 }`. `expiresAt` a local date and time strictly after now, sent as `toISOString()`. `description` trimmed, optional, at most 255 characters, sent only when non-empty.
  - Mark paid: `reason` trimmed, non-empty, at most `177 - String(actorId).length` characters (255 minus the prefix `PaymentRequest <36-char uuid> fulfilled externally by <actorId>: `, `service/payment-request-service.ts:492-504`). Compute it in a `*.pure.ts` helper with a unit test that matches the backend prefix.
- **Search params:** the date range is inclusive on screen; send `fromDate` as the start of the first day and `tillDate` as the start of the day after the last day, because the backend's `tillDate` is exclusive (`payment-request-service.ts:362-364`). Unit test the conversion.
- **Share link:** `${window.location.origin}/pay/${uuid}` from a pure helper. Wallet and backoffice share one origin (`docs/frontend-architecture.md`).
- **Client state:** TanStack Router typed search params for filters and pagination; dialog state local. No store libraries, no raw `useEffect`.
- **New `@sudosos/ui` primitives needed:** a user combobox (search-as-you-type over `GET /users`) if `backoffice/users` has not landed one, and a copy-to-clipboard field. Each lands in a prep PR with Storybook interaction and a11y tests. Money and date-time inputs reuse what `backoffice/catalog` and `backoffice/operations/banners` use.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on this spec; all `N*` questions resolved and merged on `next`.
- [ ] `BE-payment-request-email`, `BE-payment-request-open-intents` and `BE-payment-request-mark-paid-response` are fixed on `develop`, merged into `next`, and `pnpm generate:api` has run.
- [ ] `canOpenPaymentRequests` in `packages/api/src/backoffice-access.ts:67-73` checks only `get:all:PaymentRequest` (`N4`), with its test and the shell story updated.
- [ ] `docs/backend-nuance-audit.md` drops its stale development RBAC bypass claim and lists the `SudoSOS - BAC PM` payment-request rows.
- [ ] `arrange-payment-request` in `backend/cli/scenario/payments.ts` gains `--state`, and an `inspect-payment-request` command returns the request, its credit transfers, the beneficiary balance and current fines.
- [ ] `scripts/verify.mjs` starts the unconfigured backend for `payment-requests` targets too.
- [ ] Playwright specs in `e2e/specs/backoffice/payment-requests.spec.ts` map 1:1 to S1–S11 with ARIA handles and backend assertions; proof saved in `e2e/proof/payment-requests/`. S12 is added when `BE-payment-request-automation` ships.
- [ ] Unit tests cover `*.pure.ts` (debt prefill from a balance, euro parsing, reason limit, share link, status with client-side expiry, date-range conversion, search params, error mapping) and hooks.
- [ ] List and detail views have stories for loading (same size as loaded), empty, failed, not-enabled and loaded; new primitives have interaction and a11y stories.
- [ ] `pnpm check` passes cleanly (0 TS errors, 0 lint warnings, EN/NL i18n parity).
- [ ] `pnpm verify backoffice/payment-requests` passes against the isolated backend under `NODE_ENV=test`.
- [ ] GitHub Project Draft card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-payment-request-mark-paid-response` | Blocker | The mark-paid 200 response omits the required `createdBy`: `findForUpdate` loads no relations and only `for` is eager (`service/payment-request-service.ts:454,464-469`; `entity/payment-request/payment-request.ts` `createdBy`; `helpers/revision-to-response.ts:92`). The controller test does not check it. | Reload with relations after the update and assert the full response. The frontend refetches instead of trusting the body, but the generated type lies until fixed. |
| `BE-payment-request-input-500` | Hardening | Create catches only `InvalidPaymentRequestBeneficiaryError`, so a past expiry, a non-positive amount or a description over 255 characters returns 500 (`controller/payment-request-controller.ts:299-306`; `service/payment-request-service.ts:270-283`). Currency and precision are never checked: `Dinero(body.amount)` keeps the raw number, so `{ amount: 18400, precision: 3 }` (€18.40) is stored as €184.00 (`controller/payment-request-controller.ts:286`). Mark-paid returns 500 for a reason that overflows the transfer description (`controller/payment-request-controller.ts:441-448`; `service/payment-request-service.ts:500-504`). The beneficiary lookup hides `POINT_OF_SALE` and deleted users as `BENEFICIARY_NOT_FOUND` (`controller/payment-request-controller.ts:264`). | Map `InvalidInputError` to 400 with a code, reject non-EUR or non-2 precision, return `INVALID_BENEFICIARY` for ineligible users, add controller tests. The form already mirrors the rules. |
| `BE-payment-request-status-filter-type` | Hardening | `status` accepts a comma-separated list but Swagger declares a single enum (`controller/payment-request-controller.ts:186`; `service/payment-request-service.ts:137-144`; `packages/api/src/generated/types.gen.ts:6068`). | Declare it as a list; regenerate. The UI filters on one status meanwhile, no cast. |
| `BE-payment-request-open-intents` | Blocker | Cancel and mark-paid leave started checkouts open; a later Stripe success credits again or credits a cancelled request (`service/payment-request-service.ts:422-434,449-516,559-585`). | Per `N3`: cancel open intents before closing the request, refuse with `409 PAYMENT_IN_PROGRESS` while one is processing, and never credit a closed request from a late success. |
| `BE-payment-request-email` | Blocker | Nothing emails the beneficiary when a request is created, although the docs promise "an email with an amount and a URL" (`docs/content/general/1-core-concepts.md` "Payment requests"; no payment-request code in `src/mailer` or `src/notifications`). The beneficiaries this slice serves (invoice accounts, local users) never sign in, so they never learn of the request. | Send a localized email with amount, description, expiry and the `/pay/<uuid>` link on create; tell the creator in the response whether it was sent. |
| `BE-payment-request-cancel-lock` | Hardening | Cancel takes no row lock and saves the copy loaded at policy time, so a concurrent Stripe settlement can leave a request both paid and cancelled (`controller/payment-request-controller.ts:172-175,325-333`; `service/payment-request-service.ts:422-434`). | Reload with `findForUpdate` inside the cancel transaction, like mark-paid. |
| `BE-payment-request-list-order` | Hardening | The list sorts only on `createdAt DESC` (`service/payment-request-service.ts:370`); rows with the same second can repeat or vanish across pages. | Add `id` as a secondary sort key. The Scenario CLI spaces creation times meanwhile. |
| `BE-payment-request-beneficiary-cancel` | Hardening | A beneficiary can cancel a request someone else made for them: cancel resolves `own` from `for`, not `createdBy` (`controller/payment-request-controller.ts:102-110,171-176`; `rbac/default-roles.ts:115-119`). Resolved in `N1`. | Use `own` for cancel only when the caller is the creator; admins keep `all`. |
| `BE-payment-request-automation` | Hardening (feature) | Closing an account with debt gives the person no way to pay: the expiry email states the balance without a link, and LDAP sync only logs (`gewis/service/gewisdb-sync-service.ts:123-175`; `service/sync/user/ldap-sync-service.ts:121-155`; `mailer/messages/membership-expiry-notification.ts`). | Create one debt link per inactive account (system creator, exact debt, replaced when the debt changes) and put it in the closure email and later emails to inactive accounts. Add a per-account billing mode (Manual, Monthly statement, Automatic invoice) and send a monthly statement with the debt link to accounts on Monthly statement; never to active users unless opted in. Behind a new server setting `paymentRequestOnClose`, default off, like `allowGewisSyncDelete`, with its toggle in `backoffice/operations/server-settings`. |
| `BE-payment-request-fulfil-deleted` | Hardening | Mark-paid never validates the beneficiary, so it credits a user deleted after the request was made (`service/payment-request-service.ts:471-516`; `service/transfer-service.ts:200-202`). Resolved in `N5`. | Call `validatePayable` in `fulfillExternally` and return 400 `INVALID_BENEFICIARY`. |

## 9. Future Work (After the v2 Cutover)

This slice ships **manual top-up requests** only. The rest of "Four ways to ask an account for money" (Section 1) waits until the v2 frontend is finished. Each item has a home that survives this spec:

| Item | What it adds | Tracked in |
|---|---|---|
| Automatic debt links on closure | A debt link in the email when a sync or a treasurer closes an account with debt | `BE-payment-request-automation` |
| Monthly statements | Purchases since the last statement plus a debt link, for accounts whose billing mode is *Monthly statement* | `BE-payment-request-automation` |
| Per-account billing mode | Manual, Monthly statement or Automatic invoice, on the user's Invoicing tab. `specs/backoffice/invoices.md` already shows `InvoiceUser.automatic` there as an "Automatic invoicing" checkbox that no backend code reads; the billing mode replaces that checkbox | `BE-payment-request-automation` |
| Invoices paid through a top-up request | A "Send payment link" action on an invoice; settlement design still open | Draft card "Design invoices paid through payment requests" |
| Automatic invoicing | Periodic invoices with a payment link for accounts on *Automatic invoice* | Same Draft card (builds on the item above) |
| Bulk debt links | "Send links to all inactive debtors" | `backoffice/debt-and-fines` |
| Resend link | Send the email again from the detail view | `BE-payment-request-email` |
| A member's own requests | View and pay own requests in the wallet; `/pay/:id` checkout | `wallet/public-pay` (no spec yet) |
