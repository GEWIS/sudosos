# Slice Spec: `wallet/payouts`

- **App:** `wallet`
- **Domain:** Wallet
- **Wave:** `1`
- **Status:** `Implemented` (Stage B, 2026-12-25, PR #796; `S1`-`S19` in `e2e/specs/wallet/payouts.spec.ts`)
- **Backend controllers:** `backend/src/controller/payout-request-controller.ts` (`/v1/payout-requests`), `backend/src/controller/balance-controller.ts` (own balance). The own list is new: `GET /v1/users/:id/payout-requests` (`BE-payout-request-own-list`).
- **Domain docs:** `backend/docs/content/general/2-key-workflows.md` ("Payout request (withdraw balance)"), `backend/static/terms-of-service/1.0.md` (3.5, 6.3), module JSDoc of `backend/src/entity/transactions/payout/payout-request.ts`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`; fresh-context Nuance Auditor ran on the first draft and again on this version
- **Related work:** split from `specs/wallet/activity.md` (`N1`). `specs/backoffice/member-payouts.md` owns approving and denying. An approved payout appears in the history through `packages/ledger`, which already renders `payout` entries. Section 3 lists what this slice changes elsewhere.

> **Quarantine rule:** Author and implement this slice strictly from backend sources. Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

**Who it is for.** Someone who stops using SudoSOS and wants their money back on their bank account: people who leave GEWIS (ToS 3.5), and people who do not agree with new terms (ToS 6.3). A payout is always the full balance. The account is inactive from the request on, so after the approval the balance is €0.00. The treasurer makes the bank transfer by hand, outside SudoSOS.

- [x] A member asks for their full balance to be paid out to their bank account (`S1`)
- [x] A member is stopped before sending when the name or IBAN is wrong (`S2`)
- [x] A member knows that the request makes their account inactive, and cannot buy or top up while it waits (`S3`)
- [x] A member sees their requests with what happened to each, also a request the treasurer made for them (`S4`, `S5`)
- [x] A member cancels a waiting request and can use their account again (`S6`)
- [x] A member who cancels too late sees that the payout was approved (`S7`)
- [x] A member gets exactly the balance they have when the treasurer approves (`S8`)
- [x] A member downloads the PDF of an approved payout (`S9`)
- [x] Accounts that cannot get a payout cannot open the page (`S10`), and nobody can read or cancel someone else's request (`S11`)
- [x] During maintenance the member sees the maintenance notice (`S12`)
- [x] A member has at most one waiting request at a time (`S13`)
- [x] Signing in through GEWIS does not reopen the account while a request waits (`S14`)
- [x] A top-up that is still being processed is not lost (`S15`)
- [x] Someone who does not agree with new terms asks for a payout from the terms page, with or without closing their account, and can still change their mind (`S16` to `S19`)

## 2. Auth Surface & Account-State Eligibility

Rules marked **new** do not exist in the backend yet; section 8 has the backend item for each.

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (own) for `/payouts`. Pre-ToS for the payout on `/tos` (**new**). Tokens from a PIN, NFC or EAN sign-in at a till are refused, because these endpoints do not opt in to them. | `backend/src/index.ts:271`; `backend/src/middleware/restriction-middleware.ts:146-153` |
| **RBAC permissions** | `get:own`, `create:own` and `update:own` on `PayoutRequest:*`, plus `get:own:Balance:*`. No default role of a `MEMBER` or `LOCAL_USER` holds the three `PayoutRequest` grants today, only `Super admin` does; the `User` role gets them (**new**). `GET /v1/payout-requests` asks for `all`, whatever the filter, so members get their own list (**new**). | `backend/src/controller/payout-request-controller.ts:64-124`; `backend/src/rbac/default-roles.ts:52-61,70-118,209-211` |
| **Allowed `UserType`s** | `MEMBER` and `LOCAL_USER`. `LOCAL_ADMIN` is allowed today and must be refused (**new**): an inactive local admin cannot sign in, so they would lock themselves out. `ORGAN` and `INVOICE` answer `400 INVALID_USER_TYPE`. The wallet hides the page for all three. | `backend/src/entity/user/user.ts:148-155`; `backend/src/service/payout-request-service.ts:154-156`; `backend/src/middleware/token-middleware.ts:97-100` |
| **`active: false` behavior** | Allowed, on purpose: people who leave are often inactive already. A request makes an active account inactive (**new**). An inactive account can sign in, but not buy, sell or add money. It can only pay off its exact debt (**new**, `N8`). | `payout-request-service.ts:149-158` (no `active` check); `backend/src/service/transaction-service.ts:321,487` |
| **`acceptedToS: NOT_ACCEPTED`** | Every payout endpoint answers `403 TOS_NOT_ACCEPTED` today. Creating, listing, reading and cancelling one's own request, and `GET /v1/balances` (own balance, no id), open up for people who have not accepted (**new**). Everything else stays closed for them, also acting for someone else with an `all` grant. | `restriction-middleware.ts:55-60,168-174`; `backend/src/controller/user-controller.ts:166-175` (precedent) |
| **`deleted: true` behavior** | The session is rejected. Nothing in the API reopens a closed account: `PATCH /v1/users/:id` answers `404` for it, and signing in through GEWIS is refused (`N9`). | `token-middleware.ts:98`; `backend/src/controller/user-controller.ts:525-531,1039`; `backend/src/gewis/gewis.ts:104-105` |
| **Maintenance mode (`503`)** | Blocked. `/payouts` shows the maintenance notice, or a banner to someone who may override it. On `/tos` everyone sees the notice. | `restriction-middleware.ts:119`; `apps/wallet/src/layouts/AuthenticatedLayout.tsx`; `apps/wallet/src/layouts/PreTosLayout.tsx:29-30` |
| **Client-enforced-only rules** | Someone with `get:all:PayoutRequest`, such as a treasurer, gets anyone's request from the API, so the wallet itself must check that `requestedBy` is the session user. | `backend/src/rbac/role-manager.ts:88-94` |

### The rules of a payout

1. **Always the full balance.** Nobody chooses an amount, also not the treasurer who makes a request for someone else. The payout takes the balance at the moment of approval. A request needs a balance above €0.00.
2. **The amount can still change while the request waits.** Purchases and top-ups are blocked, but an inactivity fee, a waived fine, a corrected purchase or any other correction by the treasurer still counts. The waiting request always shows the current balance.
3. **The treasurer approves the amount they saw.** The approval sends that amount. If the balance is different by then, the backend answers `409 AMOUNT_CHANGED`, and the treasurer sees the new amount and confirms again. At €0.00 or less the request cannot be approved, only denied. The backend checks in this order: state, closed account, `INSUFFICIENT_BALANCE`, `AMOUNT_CHANGED`.
4. **The account is inactive while the request waits.** Creating the request makes it inactive in the same transaction. Nothing makes it active before the request is handled: not signing in through GEWIS, not the nightly GEWISDB sync, not a change of user type, and not a user edit in the Backoffice.
5. **Cancelled or denied: the account goes back to what it was.** It becomes active again only if it was active before the request. Only `active` changes; `canGoIntoDebt` and the NFC card stay as they are. If the membership ended or the account expired in the meantime, the nightly jobs make it inactive again and send their usual email.
6. **Approved: the account stays inactive with €0.00.** A current member becomes active again when they sign in through GEWIS, or at the next nightly sync. A local user stays inactive until an administrator makes the account active.
7. **At most one waiting request per person,** also when the treasurer makes it. A second one answers `409 OPEN_REQUEST_EXISTS`.
8. **No open top-ups.** Top-ups and payment links that were started but not paid are cancelled at Stripe before the request is made. If one is already being processed, the request answers `409 DEPOSIT_PENDING`. Deleting an account already works this way (`backend/src/service/user-service.ts:491-531`). The order matters, because a cancellation cannot be undone: check the user type, the balance and for a waiting request; cancel at Stripe, outside the transaction; then lock the user and check everything again, also for a payment that was started in between.

### What a request goes through

| State | Label (EN) | What the member reads |
|---|---|---|
| `CREATED` | Waiting | The treasurer still has to look at this. Your account is inactive while you wait. |
| `APPROVED` | Approved | Your balance was taken off your account. The treasurer transfers it to your bank account by hand, so it can take a few days. |
| `DENIED` | Denied | Your balance has not changed. Questions? Email the financial contact. |
| `CANCELLED` | Cancelled | Your balance has not changed. |

- The last three are final. To change the name or IBAN, cancel the request and make a new one.
- SudoSOS does not know whether the bank transfer was made. This page never says "paid" or "received". The PDF and the activity entry do say "Paid out"; they stay as they are.
- The member gets an email when the treasurer approves or denies. A denial has no reason, so that email and the page give the financial contact address. The treasurer gets no email about new requests and checks the list in the Backoffice (`N3`).

### Disagreeing with new terms

Someone who has to accept new terms can refuse them on `/tos`, in two ways: "Disagree and request a payout", or "Disagree, request a payout and close my account". ToS 6.3 promises the payout without asking anyone to close their account, so closing is a choice.

- Both ask for the name and IBAN. The first says that the account stays, but cannot be used until its owner agrees with the terms. The second says that the account closes once the treasurer approves.
- **Without closing,** the request carries no `closeAccount` and follows the rules above. After the approval the account still exists with €0.00, and `/tos` shows the terms again on every visit.
- **With closing,** the request carries `closeAccount: true`. Approving it takes the balance and closes the account in the same transaction, with the existing `UserService.closeUser` (`user-service.ts:560-594`), which also removes the NFC card. Until then the account is inactive, not closed.
- Approving first resolves open payments outside the transaction, like deleting a user does, and answers `409 DEPOSIT_PENDING` if one is being processed. Inside the transaction the order is: lock the user, check, save `APPROVED`, make the transfer, close the account, write the `USER_DELETE` audit entry. Closing before `APPROVED` is saved would cancel the request itself (`user-service.ts:584`).
- While a request with `closeAccount` waits, `/tos` shows it with a Cancel button in place of the terms. Cancelling brings back the terms. Someone who wants to agree after all cancels first; the backend refuses to accept terms while such a request waits.
- While a request without `closeAccount` waits, `/tos` shows the terms and the request, also when the treasurer made it or the terms changed while it waited. The member can agree while it waits, or cancel it to choose the other option. Agreeing does not cancel the request, and the account stays inactive until it is handled.
- A denied request leaves the account open and restores it, so the next visit shows the terms again.
- After closing, the member cannot sign in any more. The approval email is the last message and says that the account is closed.
- `closeAccount` is only for people who have not accepted the current terms, for their own account. The backend checks this in the database, because the token can be out of date. Closing an account in general stays with `BE-gdpr-self-service`.

## 3. Scope & Non-Goals

- **In scope:** the page `/payouts` with the balance, the request form, the list of own requests, the detail of one request, cancelling, and the PDF of an approved request. A link to `/payouts` beside the sentence in the profile that an account can only be closed at €0.00. That link is the only way to the page: a payout is meant for people who stop using SudoSOS, so the app menu does not offer it. The two payout choices on `/tos`.
- **Out of scope:**
  - Approving, denying, and requests for someone else (`backoffice/member-payouts`).
  - Payouts of organ sales (`backoffice/seller-settlements`).
  - Paying out part of a balance.
  - Saving a bank account for next time. The IBAN lives only on the request.
  - Filters on the list. Members have a handful of requests.
  - Closing an account without refusing new terms (`BE-gdpr-self-service`).

### The page

- **Balance.** One card shows the balance and the "Request payout" button, and says that a payout is meant for people who plan to stop using SudoSOS. While a request is waiting, the card shows that request instead of the button. At €0.00 or less the card says there is nothing to pay out and has no button. Never show €0.00 for a balance that is still loading or failed to load. Show the button only once both the balance and the waiting request are known.
- **Request form.** "Request payout" opens a dialog with the full balance as plain text, the account holder name (filled with the member's own name) and the IBAN. Above the button it says what happens: the account becomes inactive right away, so the member cannot buy or top up; the payout is the balance at the moment of approval; the treasurer makes the transfer by hand. Someone whose account is already inactive does not read the first part. An active local user also reads that the account stays inactive after the payout.
- **List.** Hidden for someone who never had a request, also while it is still loading. Newest change first, 20 per page, with the reference (`SDS-PR-0012`), the amount, the state and the date of the last change (`updatedAt`). The backend sorts it by that date.
- **Detail.** Opens in a dialog and has its id in the URL, like an activity entry. It shows the state and its explanation, the amount, the name and the IBAN in groups of four, and the dates of each step in order. An approved request has a PDF button.
- **Names stay out.** The response tells who approved, denied or created a request. The wallet writes "the treasurer" instead. A request someone else made for the member says "Requested for you by the treasurer": the `CREATED` status has a `changedBy` other than the member. Older requests have no `changedBy` and say nothing.
- **Not found.** A request that does not exist, that the API refuses, or that belongs to someone else shows the same "not found". For a member the API answers `403` for all of these, because an unknown id counts as someone else's (`payout-request-controller.ts:119-124`).

### Changes to other slices

| Slice | Change |
|---|---|
| `backoffice/member-payouts` | The form for a new request has no amount and warns that the account becomes inactive; `LOCAL_ADMIN` stays refused. Approving sends the amount on screen and handles `AMOUNT_CHANGED`. A request with `closeAccount` says that approving closes the account, and approving it also refreshes the user. The texts that say no email is sent change. Every scenario that gives one person several waiting requests or a partial amount changes (`S1` to `S8`, `S10`). |
| `wallet/session` | `/tos` gets the two payout choices, and its list of allowed requests grows (sections 1a to 1c, `S3`). Signing in through GEWIS makes an account active, except while a payout request waits. |
| `wallet/balance-and-topup` | An inactive account can only pay off its exact debt, so the amount is fixed, and without debt there is no top-up. `S3` (an inactive member clears a small debt) stays. |
| `wallet/public-pay`, `backoffice/payment-requests` | A payment link for an inactive account can only be for its exact debt (`N8`). Both specs allow any amount today. |
| `wallet/profile` | The notices "You can still top up" for inactive accounts change. |
| `backoffice/users` | Making an account active is refused while a payout request waits. An administrator can reopen a closed account (`N9`). |
| `docs/backend-nuance-audit.md` | The pre-ToS exemptions, and the rule never to keep inactive users from topping up. |

## 4. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/wallet/payouts.spec.ts`, named `<ID>: <title>`, under `NODE_ENV=test`. Unless a story says otherwise, the user is a `MEMBER` with only the default roles, active, with the current terms accepted; do not arrange an extra role. Requests come from `arrange-payout-request`, `transition-payout-request` and `inspect-payout-request` (`backend/cli/scenario/backoffice-member-payouts.ts`). They change with the new rules: no `--amount`, no `--count` above 1 for waiting requests, and a new `--created-by`, because the command always creates a request as the requester. After every scenario the balance invariant holds.

### S1: An inactive member asks for their balance back
- **Actor:** Bram, a member who left GEWIS (`active: false`).
- **Precondition (Scenario CLI):** a balance of €42.50 and no requests.
- **Action:** opens "Request a payout" under "Data use" in the profile, chooses "Request payout", types the IBAN in lower case with spaces, and sends it with a double tap.
- **Visible outcome:** the app menu has no Payouts item, and the page has no list yet. The form shows €42.50 and has no amount field. The request appears at the top of the list as Waiting without a reload, and in the card in place of the button. The home page still shows €42.50.
- **Backend side effect:** one `POST /v1/payout-requests` answers `201`. One request with one `CREATED` status by Bram, and the IBAN stored in capitals without spaces. No transfer.

### S2: A wrong name or IBAN is stopped before it is sent
- **Actor:** Anna, a member with €25.00.
- **Action:** tries an empty name, an empty IBAN and an IBAN with a wrong check digit.
- **Visible outcome:** each field explains what is wrong and keeps what she typed.
- **Backend side effect:** no `POST`. Her account stays active.

### S3: A request makes the account inactive, and a denial makes it active again
- **Actor:** Anna, an active member with €25.00.
- **Action:** reads the warning, requests a payout, and opens the home page. The test tries to sell her a €1.00 product and to start a top-up for her. Then the treasurer denies the request.
- **Visible outcome:** the form says that her account becomes inactive right away. While the request waits, the home page has no top-up. After the denial the page shows Denied with the financial contact address, and top-up is back.
- **Backend side effect:** `active` is false after the `POST`. The sale and the top-up are refused. After the denial `active` is true, the balance is €25.00, and no transfer exists.

### S4: A member sees what happened to each of their requests
- **Actor:** Anna.
- **Precondition (Scenario CLI):** four requests, made one after the other: approved, denied, cancelled and waiting. After the approved one the treasurer transfers €10.00 to her, so that there is a balance again. Another member has a waiting request.
- **Action:** opens Payouts, then each request, then reloads on a detail.
- **Visible outcome:** four rows, never the fifth. Each detail explains its state in the words of section 2, with the steps in order. The treasurer's name appears nowhere. The reload opens the same detail.
- **Backend side effect:** `GET /v1/users/:id/payout-requests` returns four records. No writes.

### S5: A request the treasurer made for a member shows up and can be cancelled
- **Actor:** Bram, inactive.
- **Precondition (Scenario CLI):** a waiting request for Bram, created by the treasurer.
- **Action:** opens the request and cancels it.
- **Visible outcome:** the detail says "Requested for you by the treasurer". After cancelling it shows Cancelled.
- **Backend side effect:** `CREATED` by the treasurer, `CANCELLED` by Bram. No transfer. Bram stays inactive, because he was inactive before.

### S6: Cancelling a waiting request makes the account active again
- **Actor:** Anna, active before she made her request.
- **Precondition (Scenario CLI):** a balance of €30.00 and a waiting request.
- **Action:** chooses Cancel, backs out once, then confirms.
- **Visible outcome:** backing out changes nothing. After confirming, the request shows Cancelled, the "Request payout" button is back and the home page offers top-up again, without a reload.
- **Backend side effect:** one `POST /v1/payout-requests/:id/cancel`. `active` is true. No transfer.

### S7: Cancelling too late shows that the payout was approved
- **Actor:** Anna, with her waiting request open and a balance of €30.00.
- **Precondition (Scenario CLI):** the treasurer approves the request while Anna looks at it.
- **Action:** confirms Cancel.
- **Visible outcome:** the detail shows Approved with €30.00, without a warning, and the balance shows €0.00.
- **Backend side effect:** `409 INVALID_STATE_TRANSITION`. One transfer of 3000 cents from Anna. Her account stays inactive.

### S8: The payout is the balance at the moment of approval
- **Actor:** Bram, inactive, with €42.50 and a waiting request.
- **Precondition (Scenario CLI):** the treasurer charges the yearly inactivity fee of €10.00 while the request waits.
- **Action:** opens the request before and after the fee. The treasurer then approves with €42.50, and again with €32.50.
- **Visible outcome:** the waiting request shows €42.50 and later €32.50. After the approval it shows Approved with €32.50, and the balance is €0.00.
- **Backend side effect:** the first approval answers `409 AMOUNT_CHANGED` and changes nothing. The second makes one transfer of 3250 cents.

### S9: Only an approved payout has a PDF
- **Actor:** Anna.
- **Precondition (Scenario CLI):** one approved request, then a transfer of €10.00 to her by the treasurer, and one waiting request.
- **Action:** downloads the PDF of the approved one, then opens the waiting one.
- **Visible outcome:** the browser saves `payout-request-<id>.pdf`. The button shows progress while the PDF is made. The waiting request has no PDF button.
- **Backend side effect:** `200 application/pdf`. A direct request for the waiting one answers `409 PAYOUT_REQUEST_NOT_APPROVED`.

### S10: Accounts that cannot get a payout cannot open the page
- **Actor:** an `INVOICE` account and a `LOCAL_ADMIN`, each with a positive balance.
- **Action:** each opens the row about their data in the profile, then `/payouts` directly.
- **Visible outcome:** no link to payouts in the profile, and `/payouts` goes to the home page.
- **Backend side effect:** the page sends no payout request. A direct `POST` with a valid body answers `400 INVALID_USER_TYPE`, and both accounts stay active.

### S11: Nobody can read or cancel someone else's request
- **Actor:** Bram, and a treasurer who may see all requests in the Backoffice. Both have the id of Anna's waiting request.
- **Action:** each opens `/payouts` with Anna's request in the URL. The test also calls the API directly with Bram's session, and with the session of a second treasurer who has not accepted the terms.
- **Visible outcome:** both see "not found", without any of Anna's details. An id that does not exist looks the same.
- **Backend side effect:** with Bram's session `403` for reading, listing, cancelling and creating for Anna (with a valid body). The second treasurer gets `403 TOS_NOT_ACCEPTED` for the same calls, for Anna's balance and for approving. Her request stays `CREATED`.

### S12: Maintenance replaces the page and it recovers afterwards
- **Actor:** Anna.
- **Precondition (Scenario CLI):** `set-maintenance --on` after the page loaded.
- **Action:** reloads, then maintenance ends.
- **Visible outcome:** the maintenance notice, still signed in. Afterwards the page works again.
- **Backend side effect:** `503` during maintenance, no writes.

### S13: A second request is refused while one is waiting
- **Actor:** Anna, with €30.00 and the form open.
- **Precondition (Scenario CLI):** while the form is open, the treasurer makes a request for her.
- **Action:** sends her own request.
- **Visible outcome:** a message says that she already has a waiting request. The page shows that request, without a "Request payout" button.
- **Backend side effect:** `409 OPEN_REQUEST_EXISTS`. Only the treasurer's request exists. When it is cancelled, Anna is active again.

### S14: Signing in through GEWIS does not reopen the account while a request waits
- **Actor:** Anna, a current GEWIS member with a waiting request.
- **Action:** signs out and signs in through GEWIS. The treasurer approves. She signs in through GEWIS again.
- **Visible outcome:** after the first sign-in she sees her waiting request and no top-up. After the second she has €0.00 and can top up.
- **Backend side effect:** `active` stays false after the first sign-in and is true after the second.

### S15: A top-up that is being processed blocks the request, an unpaid one is cancelled
- **Actor:** Anna, with €10.00.
- **Precondition (Scenario CLI):** a €20.00 top-up that is being processed.
- **Action:** requests a payout, waits until the top-up succeeds, starts another top-up without paying it, and requests a payout again.
- **Visible outcome:** the first time a message says that a top-up is still being processed and to try again later. The second time the request shows €30.00.
- **Backend side effect:** `409 DEPOSIT_PENDING` and her account stays active. Then `201`, and the unpaid top-up is cancelled.

### S16: Someone who does not agree with new terms gets a payout and their account is closed
- **Actor:** Carla, an active member with €12.50 who has not accepted the current terms.
- **Action:** signs in, chooses "Disagree, request a payout and close my account" on `/tos`, fills in the name and IBAN, and confirms. She signs in again later. The treasurer approves.
- **Visible outcome:** `/tos` shows the waiting request with €12.50, also after the second sign-in. Nothing else in the wallet opens. After the approval she is signed out on her next request, and she cannot sign in any more.
- **Backend side effect:** no `TermsOfServiceAcceptance` row. One request with `closeAccount`. After the approval one transfer of 1250 cents, a balance of €0.00 and a closed account. The approval email says that the account is closed.

### S17: Someone who refused the terms can cancel and agree after all
- **Actor:** Carla, with her waiting request on `/tos`.
- **Action:** cancels the request, then agrees with the terms.
- **Visible outcome:** the terms come back after cancelling. After agreeing she is in the wallet with €12.50.
- **Backend side effect:** `active` is true again. Accepting the terms while the request still waited would answer `409 PAYOUT_REQUEST_OPEN`; the test checks this with a direct call.

### S18: Without a positive balance the terms page offers no payout
- **Actor:** Daan with €0.00, Eva with €-8.33, and a `LOCAL_ADMIN` with €10.00. None has accepted the current terms.
- **Action:** each opens `/tos`.
- **Visible outcome:** Daan and the local admin read whom to email to close their account. Eva reads that she has to pay her debt first, and whom to email for a payment link. Nobody sees a payout choice.
- **Backend side effect:** a direct `POST` answers `409 INSUFFICIENT_BALANCE` for Daan and Eva, and `400 INVALID_USER_TYPE` for the local admin. All accounts stay active.

### S19: Someone who does not agree with new terms gets a payout and keeps their account
- **Actor:** Fleur, an active member with €12.50 who has not accepted the current terms.
- **Action:** signs in, chooses "Disagree and request a payout" on `/tos`, fills in the name and IBAN, and confirms. The treasurer approves. She signs in again and agrees with the terms.
- **Visible outcome:** while the request waits, `/tos` shows it together with the terms. Nothing else in the wallet opens. After the approval she can still sign in, and `/tos` shows the terms and no payout choice. After agreeing she is in the wallet with €0.00.
- **Backend side effect:** one request without `closeAccount`. After the approval one transfer of 1250 cents, a balance of €0.00 and an account that is not closed. The approval email does not say that the account is closed. The `TermsOfServiceAcceptance` row exists only after she agrees.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | ToS 3.5 lets every user ask for their balance back, but no default role of a member or local user holds an own `PayoutRequest` grant (`backend/src/rbac/default-roles.ts:70-118`). | Add `get`, `create` and `update` with relation `own` to the default `User` role, like `PaymentRequest`. `ORGAN` and `INVOICE` get them too, but the service refuses their requests. | Approved (maintainer, 2026-12-24) |
| `N2` | Someone can have several waiting requests (`payout-request-service.ts:147-181`). | At most one waiting request per person, enforced by the backend. | Decided by the maintainer (2026-12-24) |
| `N3` | Nobody is told when a request is made, approved or denied (`backend/src/notifications/notification-types.ts:45-66`), and a denial has no reason. | Email the member when a request is approved or denied, without a reason field. The approval email says that the treasurer makes the transfer by hand, not that the money was sent. | Approved (maintainer, 2026-12-24). The treasurer needs no email. The emails must be there before the wallet goes live, but do not block Stage B. |
| `N4` | Someone who does not accept new terms "can still request their balance to be paid out" (`backend/static/terms-of-service/1.0.md:128`), but every payout endpoint refuses them (`restriction-middleware.ts:168-174`). | Open the own payout endpoints before the terms are accepted, with two choices on `/tos`: "Disagree and request a payout", and "Disagree, request a payout and close my account". | Decided by the maintainer (2026-12-24) |
| `N5` | A request has its own amount, and approving only checks that the balance covers it (`payout-request-service.ts:157-163,223`), so money can stay behind. | A payout is always the full balance at the moment of approval. The account is inactive while the request waits. If the balance changed, the treasurer confirms the new amount. | Decided by the maintainer (2026-12-24) |
| `N6` | Signing in through GEWIS and the nightly sync make a member active again (`backend/src/gewis/gewis.ts:112-114`, `backend/src/gewis/service/gewisdb-sync-service.ts:105-122`). | Both leave the account inactive while a request waits. Cancelling or denying restores what the account was before. | Approved (maintainer, 2026-12-24) |
| `N7` | An inactive local admin cannot sign in (`token-middleware.ts:99`). | Local admins cannot request a payout. | Approved (maintainer, 2026-12-24) |
| `N8` | "Top-ups should not be allowed on an inactive account" (maintainer, 2026-12-24). Today topping up is the one thing an inactive account can still do, so that people who left can pay their debt (`user.ts:157-160`, `backend/src/service/payment-request-service.ts:177-179`, `S3` of `wallet/balance-and-topup`). | An inactive account can only pay off its exact debt, by top-up or payment link, and can never add money. The backend checks the amount when a payment starts, and refuses it while another payment for the account is open. A link whose amount no longer matches the debt is refused. While a payout request waits, no payment can start at all. | Approved (maintainer, 2026-12-24) |
| `N9` | A closed account cannot be reopened: `PATCH /v1/users/:id` answers `404`, and GEWIS sign-in is refused (`user-controller.ts:1039`, `gewis.ts:104-105`). A current member who refuses new terms could then never use SudoSOS again, also not after changing their mind a year later. | Let an administrator reopen a closed account, before the choice to close it on `/tos` goes live (`BE-reopen-closed-account`). | Approved (maintainer, 2026-12-24) |

## 6. API & Data Contract

- **Generated operations:** `getUsersPayoutRequests` (new), `getSinglePayoutRequest`, `createPayoutRequest`, `cancelPayoutRequest`, `downloadPayoutRequestPdf`, and the own balance through `useBalance`.
- **New contract:**
  - `POST /v1/payout-requests` takes `{ forId, bankAccountName, bankAccountNumber, closeAccount? }`. Sending an `amount` is no longer possible.
  - `amount` in a response is the current balance while the request waits. After that it is what was paid out, or for a denied or cancelled request the balance at that moment.
  - `POST /v1/payout-requests/:id/approve` takes `{ amount }`, the amount the treasurer saw.
  - `closeAccount` is in the response, so the Backoffice can show it.
  - New codes on payout requests: `409 OPEN_REQUEST_EXISTS`, `409 AMOUNT_CHANGED`, `409 DEPOSIT_PENDING` and `400 CLOSE_ACCOUNT_NOT_ALLOWED`. A missing or invalid `amount` on approve answers `400 INVALID_AMOUNT`.
  - New codes elsewhere: `409 PAYOUT_REQUEST_OPEN` when accepting terms, making an account active or starting a top-up while a request waits, and `409 USER_INACTIVE` when starting a payment that `N8` does not allow.
- **Domain wrapper (`packages/api/src/domains/payout-requests.ts`, exists):**
  - Add `useOwnPayoutRequests(userId, { page })` and `useOwnOpenPayoutRequest(userId)` (`status: ['CREATED']`, `take: 1`) with `staleTime: 0`. The second one decides the card and `/tos`, because the waiting request may not be on the current page of the list.
  - Add `getUsersPayoutRequests` to the three lists of query ids that mutations refresh.
  - Creating, cancelling and denying change `active`, so they also refresh the user (`getIndividualUser`) and the balance.
  - `createPayoutRequestOptions` refreshes nothing on an error today. On a `409` it must refresh the balance and the lists (`S13`, `S15`).
  - Never retry a create on its own. When the answer is lost, refresh the lists: a waiting request shows that it arrived.
- **Whether top-up is offered** follows the `active` field of the user, read from the API and not from the token: the token keeps the old value until it is refreshed.
- **Shared rules:** the IBAN check, the reference, `sortStatusHistory` (the backend does not sort `statuses`) and the error mapping live in `apps/backoffice/src/features/member-payouts/hooks/member-payouts.pure.ts`. Move them with their tests to `packages/api/src/domains/payout-requests.pure.ts`, and let the Backoffice import them. Do not copy them. The euro parsing there is no longer needed.
- **The form** is used by `/payouts` and `/tos`, which are different features, so it lives in `apps/wallet/src/components/payouts/`, like `components/activity/`. `TermsOfServiceGate` in `packages/auth` gets an optional slot for the payout choices. The Backoffice does not fill it.
- **Form schema (Zod):** name trimmed, 1 to 255 characters; IBAN with a valid length and check digits. The backend also checks the format per country, so on `400 VALIDATION_ERROR` keep the form open and show the error at the IBAN. It stores the IBAN as it is sent, so send it in capitals without spaces. `forId` is always the session user.
- **Client state:** the page number and the open request in typed search params.
- **Access:** `canOpenPayouts` in `apps/wallet/src/layouts/route-access.pure.ts`, next to `canOpenActivity`: `MEMBER` or `LOCAL_USER`, a full wallet session, and the grants of section 2. It decides the profile link and the page, which sends anyone else to `/`. Without `create:own` the page stays readable and has no request button; without `update:own` it has no cancel button.
- **New `@sudosos/ui` primitives:** none.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] All `N*` questions resolved.
- [x] Every blocker of section 8 is merged on `develop`, synced to `next`, and `@sudosos/api` is regenerated.
- [ ] The treasurer handles every waiting request in production before the new rules are deployed. An old request can be for part of a balance, and approving it afterwards would pay out everything.
- [x] The `develop` PR that removes `amount` also changes the current dashboard, which still sends it.
- [x] `backend/docs/content/general/2-key-workflows.md` and the module JSDoc of `payout-request.ts` and `user.ts` describe the new rules.
- [x] The changes to other slices in section 3 are made, with their specs and tests.
- [x] Playwright specs `S1` to `S19` in `e2e/specs/wallet/payouts.spec.ts`, with a driver in `e2e/drivers/`.
- [x] Unit tests cover the card states, access, the state texts and the moved helpers.
- [x] Stories for loading, empty, failed and loaded, and a test that loading and loaded have the same size.
- [x] `pnpm check` passes.
- [x] `pnpm verify` passes for `wallet/payouts`, `wallet/session`, `wallet/balance-and-topup`, `wallet/profile` and `backoffice/member-payouts`.
- [x] Draft card moved to `Verified`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-payout-request-own-list` | Blocker | A member cannot list their own payout requests: `GET /v1/payout-requests` always asks for `get:all` (`payout-request-controller.ts:65-68`), and there is no list under `/users/:id`. | Fixed in [PR #759](https://github.com/GEWIS/sudosos/pull/759) (`77b2f7f19`): add `GET /v1/users/:id/payout-requests`, like `GET /v1/users/:id/payment-requests` (`backend/src/controller/user-controller.ts:401-407,1663-1691`), with the status filter and pagination. Always take `requestedById` from the path, never from the query. |
| `BE-payout-request-own-grants` | Blocker | No default role of a `MEMBER` or `LOCAL_USER` holds an own `PayoutRequest` grant (`default-roles.ts:70-118`). | Fixed in [PR #770](https://github.com/GEWIS/sudosos/pull/770) (`fe9ae4a1a`): add the grants to `User`, together with or after the rules below, so that members never use the old ones. |
| `BE-payout-request-single-open` | Blocker | Someone can have any number of waiting payout requests (`payout-request-service.ts:147-181`). | Fixed in [PR #760](https://github.com/GEWIS/sudosos/pull/760) (`4121c75ec`): in `createPayoutRequest`, inside the existing user lock, refuse a requester who has a `CREATED` request with `409 OPEN_REQUEST_EXISTS`. |
| `BE-payout-request-full-balance` | Blocker | A request has its own amount, and approving pays that amount (`payout-request-service.ts:157-163,215-224,280-289`), so money can stay behind. | Fixed in [PR #765](https://github.com/GEWIS/sudosos/pull/765) (`d536f9ae0`): remove `amount` from the request. Pay out the balance at approval, inside the user lock, and refuse with `409 AMOUNT_CHANGED` when it differs from the amount the treasurer sent. Return the current balance as `amount` while a request waits, also in the personal data export (`backend/src/service/user-data-export-service.ts:310`). |
| `BE-payout-request-deactivate` | Blocker | A payout request leaves the account active, and GEWISWeb sign-in and the GEWISDB sync set `active: true` (`gewis.ts:112-114`, `gewisdb-sync-service.ts:105-122`). The sync and `updateUserType` save a user they loaded earlier, without a lock (`user-service.ts:836-844`). | Fixed in [PR #769](https://github.com/GEWIS/sudosos/pull/769) (`25b779b9e`): make the account inactive on create, without `closeUser`, because that also clears `canGoIntoDebt`. Remember on the request whether the account was active, and restore that on cancel and deny. Every path that sets `active` or saves a loaded user decides after locking the user and reading the request again. Follow the order of rule 8 for open payments. Remove `LOCAL_ADMIN` from `PayoutRequestUserTypes`. |
| `BE-inactive-topup` | Blocker | An inactive account can top up and receive payment links (`backend/src/service/stripe-service.ts:684-704`, `payment-request-service.ts:177-194`). | Fixed in [PR #764](https://github.com/GEWIS/sudosos/pull/764) (`1e0be7243`): refuse both starts with `409 USER_INACTIVE`, except for the exact debt (`N8`). Check this outside the branch that SQLite skips (`stripe-service.ts:687-694`), because `pnpm verify` runs on SQLite. |
| `BE-payout-request-decline-tos` | Blocker | Someone who has not accepted the current terms cannot use any payout endpoint, although ToS 6.3 promises them a payout (`restriction-middleware.ts:168-174`). | Fixed in [PR #777](https://github.com/GEWIS/sudosos/pull/777) (`b108a84c0`): open the own create, list, read and cancel endpoints and `GET /v1/balances` with `acceptedTOS: false`. That setting is per route and skips the check for everyone, so a caller who has not accepted must also need relation `own`, even with an `all` grant; otherwise answer `403 TOS_NOT_ACCEPTED`. Keep `GET /v1/balances/:id`, the PDF, approve and deny closed. Add `closeAccount`, and close the account as section 2 describes. Refuse to accept terms while a request with `closeAccount` waits. |
| `BE-reopen-closed-account` | Blocker for the closing choice on `/tos` only | Nothing in the API reopens a closed account (`user-controller.ts:525-531,1039`; `gewis.ts:104-105`). | Fixed in [PR #762](https://github.com/GEWIS/sudosos/pull/762) (`f6e932ca2`): let an administrator reopen one, with an audit entry (`N9`). The account comes back inactive, so rule 6 decides when it becomes active. |
| `BE-payout-request-notification` | Hardening | The member gets no email when a request is approved or denied (`notification-types.ts:45-66`). | Fixed in [PR #761](https://github.com/GEWIS/sudosos/pull/761) (`f5a3429cb`): add both emails in Dutch and English, registered as mandatory and sent with `afterCommit`. The approval email also says when the account is closed (`N3`). |
