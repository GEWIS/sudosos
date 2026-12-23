# Slice Spec: `backoffice/debt-and-fines`

- **App:** `backoffice`
- **Domain:** Money In
- **Wave:** `3`
- **Status:** `Draft`
- **Backend controllers:** `backend/src/controller/debtor-controller.ts` (`/v1/fines`), `backend/src/controller/write-off-controller.ts` (`/v1/write-offs`), `backend/src/controller/inactive-administrative-cost-controller.ts` (`/v1/inactive-administrative-costs`), `backend/src/controller/balance-controller.ts` (`GET /v1/balances/all`, debtor list). Not used: `POST /v1/inactive-administrative-costs` (single charge) and `POST /v1/users/:id/fines/waive` (owned by `backoffice/users`).
- **Domain docs:** `backend/docs/content/general/2-key-workflows.md` ("Fine round", "account closure"), `backend/docs/content/general/1-core-concepts.md` ("Transfers"), `backend/docs/content/general/3-system-architecture.md` ("Audit log"), module docs in `backend/src/service/debtor-service.ts:21-99` and `backend/src/entity/fine/userFineGroup.ts`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` plus fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`) on this draft. Backend claims and citations re-checked against `next` at `3d121621a`, after the fixes in section 8 were synced.
- **Related work:** depends on `specs/backoffice/shell.md` for `/backoffice/login`, the Money In navigation entry (`canOpenDebtAndFines`, `packages/api/src/backoffice-access.ts:74-82`) and the authenticated layout. Waiving fines stays in `backoffice/users` (`specs/backoffice/users.md` 4d); this slice links to the user page. Bulk payment links for debtors wait for `BE-payment-request-automation` (`specs/backoffice/payment-requests.md` section 9). Fine, waiver, write-off and fee transfers show read-only in `backoffice/transactions-transfers` and `wallet/activity`. Open backend work for this slice: `BE-inactive-cost-report-vat`, `BE-fine-handout-total-amount`, `BE-inactive-cost-fee-value` and `BE-inactive-cost-eligible-details`; the other nine defects found in Stage A are fixed (section 8).

> **Quarantine rule:** Author and implement this slice strictly from backend sources (`backend/src/`, `backend/docs/content/general/`, `backend/test/`, git history). Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

**Who it is for.** The treasurer (BAC) chases money that members owe. A **debtor** is anyone with a balance below €0 (`debtor-service.ts:21-28`). Who can get there depends on the account:

- **Members** may always go into debt. Every member account is created with `canGoIntoDebt: true`, whether it comes from GEWIS Web or from AD (`backend/src/gewis/gewis.ts:134-143`; `backend/src/service/authentication-service.ts:297-304`). Most debtors are members.
- **Local users** start with `canGoIntoDebt: false` (`entity/user/user.ts:170`); an admin can turn it on per account in `backoffice/users`.
- **Invoice accounts are not debtors.** They are not people who sign in (`entity/user/user.ts:126-128`); they buy on account and are settled with invoices, which top up their balance (`1-core-concepts.md:92-98`), in `backoffice/invoices`. They never appear in this slice.
- **Organs are sellers, never buyers.** An organ can never be the buyer of a purchase, the AD sync keeps its `canGoIntoDebt` off, and the only money on its account is sales revenue, which leaves through seller payouts (`2-key-workflows.md:26`; `service/sync/user/ldap-sync-service.ts:100-119`; `1-core-concepts.md:114-129`). An organ is never a debtor: it is never listed, fined, warned, reminded or written off in this slice.

The slice has three tools, each with its own rhythm:

| Tool | What it does | Rhythm | Money |
|---|---|---|---|
| **Fine round** | Fines people who stayed €5 or more in debt since the last round, and warns people who are newly in debt | Usually weekly (`2-key-workflows.md:214`) | User → nobody, €1 per full €5 of debt, at most €5 per round (`debtor-service.ts:164-175`) |
| **Write-off** | Gives up on a debt that will never be paid: the balance goes to €0 and the account is closed and deleted | Rare, per person | Nobody → user, the full debt (`write-off-service.ts:147-171`) |
| **Inactivity fee** | Charges an administrative fee to accounts with money left that nobody used for three years, after a warning at two years | Yearly | User → nobody, the fee capped at the balance (`inactive-administrative-cost-service.ts:63-65,117-123`) |

Debt reminders (an email saying "your balance is negative", without fines) sit next to the fine round (`POST /fines/notify/debt`, `debtor-service.ts:670-683`). They add to the automatic `UserDebtNotification` that the backend already sends when a purchase takes a `MEMBER`, `LOCAL_USER` or `LOCAL_ADMIN` below €0 (`subscriber/transaction-subscriber.ts:146-168`; `entity/user/user.ts:113-115`).

- [ ] A treasurer can list everyone in debt with balance, unpaid fines and last purchase, filter on account type, unpaid fines and inactive accounts, and keep filters and page in the URL (`S1`)
- [ ] A treasurer can run a fine round: review who is fined and who is only warned, and confirm, so the fined get one email and the warned get another (`S2`, `S3`)
- [ ] A round in which nobody is fined is still recorded, so the next round starts from today (`S4`)
- [ ] A failed handout sends no warnings, and failed warnings can be sent again without fining anyone twice (`S5`)
- [ ] A second handout for the same period is refused, and someone who paid after the review is not fined (`S16`)
- [ ] A treasurer can open a past fine round and delete one fine or the whole round, restoring the balances exactly (`S6`, `S7`)
- [ ] A treasurer can email a debt reminder to selected debtors (`S8`)
- [ ] A treasurer can write off a debt that will never be paid, which closes the account, and download the write-off PDF (`S9`, `S10`)
- [ ] A treasurer can warn accounts that are about to get an inactivity fee, charge the fee a year later, and refund a fee charged by mistake (`S11`, `S12`)
- [ ] A treasurer can download the fine report and the inactivity fee report for a period (`S13`)
- [ ] Someone with only some of these permissions sees only those tabs and actions; someone with none sees no Debt & fines link and gets 403 from the API (`S14`)
- [ ] During maintenance, a non-override session sees the maintenance notice while an override administrator keeps working (`S15`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | **Authenticated (all).** All three controllers mount after `TokenMiddleware` and declare no `restrictions`, so the defaults apply: no lesser tokens, ToS accepted, blocked during maintenance. Body validation runs before the policy, so a request with an invalid body gets 400 even without permission. | `backend/src/index.ts:348-349,358`; `backend/src/middleware/restriction-middleware.ts:101-155`; `backend/src/controller/base-controller.ts:114-123` |
| **RBAC permissions** | Every route checks relation `all` with attributes `["*"]`. Per tab: **Debtors** needs `get:all:Balance` (the list is `GET /balances/all`); debt reminders need `notify:all:Fine`. **Fine rounds** needs `get:all:Fine`; starting a round needs `create` and `notify` on `Fine`; deleting needs `delete:all:Fine` (which also guards waiving in `backoffice/users`). **Write-offs** needs `get:all:WriteOff`; creating needs `create:all:WriteOff`; no delete exists. **Inactivity fees** needs `get:all:InactiveAdministrativeCost`; warning needs `notify`, charging `create`, refunding `delete`. Align `canOpenDebtAndFines` (`packages/api/src/backoffice-access.ts:74-82`) and `specs/backoffice/shell.md` in Stage B to the union of the four tab gates (`get:all:Balance`, `get:all:Fine`, `get:all:WriteOff`, `get:all:InactiveAdministrativeCost`), dropping bare `create:all:Fine` and `notify:all:Fine` so nobody lands on an empty page with zero visible tabs. No seeded role except `Super admin` holds any of these; production roles are DB-only and §4 of the audit names only the `notify` verbs (`N1`). | `debtor-controller.ts:64-127`; `write-off-controller.ts:62-88`; `inactive-administrative-cost-controller.ts:80-133`; `balance-controller.ts:70-74`; `user-controller.ts:429-433`; `rbac/permission-vocabulary.ts:76-83,177-178`; `docs/backend-nuance-audit.md` §4 |
| **Allowed `UserType`s** | **Caller:** any type whose roles hold the grants. **Debtors in this slice:** members, who always may go into debt, and local users whose debt an admin allowed. Organs are never in debt, and invoice accounts are settled with invoices (section 1); neither appears in any list. **Fined and warned:** `GET /fines/eligible` covers `MEMBER` and `LOCAL_USER` unless `userTypes` says otherwise (`FineableUserTypes`); the slice still always sends the chosen `userTypes`, never with `ORGAN` or `INVOICE`, on the debtor list (which has no default) and on eligibility (`N2`). `POST /fines/handouts` and `POST /fines/notify` do not check the type of the listed users. **Debt reminder:** any listed user still below €0. **Write-off:** `MEMBER` and `LOCAL_USER` only, never the caller; anything else gets 400 `INVALID_USER_TYPE` or `CANNOT_WRITE_OFF_SELF` (`N4`). **Inactivity fee:** the eligibility lists hold only `MEMBER` and `LOCAL_USER`, and warn and charge skip everyone who is not on them. | `gewis/gewis.ts:134-143`; `authentication-service.ts:297-304`; `entity/user/user.ts:121-123,126-128,137-139,144-146,170`; `1-core-concepts.md:92-98`; `2-key-workflows.md:26`; `ldap-sync-service.ts:100-119`; `balance-service.ts:359,371-374`; `debtor-controller.ts:253-259`; `debtor-service.ts:670-683`; `write-off-service.ts:188-193`; `inactive-administrative-cost-service.ts:237-258,391-406,436-445` |
| **`active: false` behavior** | **Caller:** allowed, except an inactive `LOCAL_ADMIN`, whose token is rejected (401 `INVALID_TOKEN`). **Target:** the slice leaves inactive accounts out of fines and warnings by sending `active=true` to `GET /fines/eligible`, which includes them by default (`N2`). The handout does not check `active` itself. Inactive accounts are still listed as debtors, reminded, written off and charged inactivity fees. `BalanceResponse.active` says whether the account is active now, also when the balance is from an earlier date. For inactivity fees, "inactive" means no purchase or transfer for years, not `active: false`. | `middleware/token-middleware.ts:110-114`; `debtor-controller.ts:235,257`; `balance-service.ts:110-133,376`; `controller/response/balance-response.ts:35`; `inactive-administrative-cost-service.ts:186-258` |
| **`acceptedToS: NOT_ACCEPTED`** | 403 `TOS_NOT_ACCEPTED` on every route; the shell routes pre-ToS sessions to `/backoffice/tos`. Targets need no accepted ToS. | `restriction-middleware.ts:149-155` |
| **`deleted: true` behavior** | **Caller:** 401 `INVALID_TOKEN`. **Target:** excluded from the debtor list and the eligibility lists; listing a deleted id in a handout, warning or reminder fails the whole request with 400 (`usersMustExist`); write-off answers 404 `USER_NOT_FOUND`. Past fines, write-offs and fees of a deleted user still list, but deleting such a fine, its whole round, or refunding such a fee answers 409 `USER_DELETED` and changes nothing (`N5`). A write-off itself deletes the account. | `balance-service.ts:375`; `validators/general-validators.ts:82-92`; `user-service.ts:426-430,597-630`; `write-off-controller.ts:182-186`; `debtor-service.ts:247-254,425-504`; `inactive-administrative-cost-service.ts:279-302` |
| **Maintenance mode (`503`)** | No route is `availableDuringMaintenance`: every call returns 503 `MAINTENANCE_MODE` unless the token has `overrideMaintenance`. | `restriction-middleware.ts:105-112` |
| **Client-enforced-only rules** | The client splits the round: `A` (in debt now) and `F` (in debt on both dates) come from `GET /fines/eligible`, the client computes `W = A \ F`, and it must fetch every page of both lists (`2-key-workflows.md:217-224`). The same holds for both inactivity-fee candidate lists, which are also paged in memory. Hand out before warning, and send no warnings when the handout fails. Remove duplicate ids before sending: the fee endpoints reject them with 400. The server checks the money rules again: a handout skips users who are no longer eligible and refuses a second round for the same period, warn and charge skip users who are not on the matching list, and a write-off of the caller's own account is refused. Hide "Write off debt" on the caller's own row anyway. Only the client keeps excluded account types and inactive accounts out of a round (`N2`). | `debtor-controller.ts:244-277,291-312`; `debtor-service.ts:263-288,300-414`; `inactive-administrative-cost-controller.ts:311-336`; `validators/inactive-administrative-cost-request-spec.ts:54-65` |

### Fine round semantics checked in backend code

- **Two lists, one formula.** `GET /fines/eligible?referenceDates=…` returns users at or below €-5 on **every** listed date, with one balance per date and a `fineAmount` based on the **first** date (`debtor-service.ts:263-288`). For `F`, send the previous measurement date first, then now; for `A`, send only now. Only `amount` in those balances belongs to the date; the fine fields are always today's (`balance-service.ts:349-358`).
- **The amount.** `floor(debt / €5) × €1`, at most €5: €-5.00 gives €1, €-24.99 gives €4, €-25.00 and below give €5 (`debtor-service.ts:164-175`). The same debt is fined again every round while it lasts, so a €100 debt costs €5 a week.
- **The handout.** `POST /fines/handouts` with `referenceDate` = previous measurement date. In one transaction it locks the treasurer and the listed users, then checks again that each user is at or below €-5 both now and on the `referenceDate`. Someone who paid after the review is skipped: no fine, no email, not in the audit entry. The fine is computed from the balance on the `referenceDate`. It creates one `FineHandoutEvent`, one `Fine` and one user → nobody transfer per fined user, joins each fine to the user's open `UserFineGroup` (`User.currentFines`), and writes one audit entry with only the fined users (`debtor-service.ts:300-400`; `2-key-workflows.md:237`). The 201 response lists the fines that were created, so it can hold fewer people than the request. The `UserGotFined` emails go out after commit.
- **The warnings.** `POST /fines/notify` with `referenceDate` = now. It re-runs eligibility for that one date and silently skips users no longer at or below €-5 (`debtor-service.ts:643-663`). It answers 204 without saying who was emailed.
- **What a round stores.** `FineHandoutEvent` keeps `referenceDate` (the previous measurement date), `createdBy` and `createdAt`; the measurement date itself is not stored (`entity/fine/fineHandoutEvent.ts:37-42`). The list and the detail both return `createdBy`. The list returns only `count`, not the summed euro total, even though the fines are already loaded (`debtor-service.ts:205-214,232-242`; `controller/response/debtor-response.ts:80-89`; `BE-fine-handout-total-amount`).
- **The previous measurement date** defaults to the `createdAt` of the newest round (`2-key-workflows.md:217`). An empty handout is still saved, so it moves that default forward (`:224`). Deleting the newest round moves it back.
- **One round per period.** A round covers the time from its `referenceDate` until now. When another round was handed out in that time, the handout answers 409 `FINES_ALREADY_HANDED_OUT`, so a double submit or a second open tab cannot fine everyone twice. A `referenceDate` equal to the newest round's `createdAt` is allowed, an earlier one never is, and one in the future gets a validation 400 (`debtor-service.ts:303-322`; `debtor-controller.ts:300-308`). To run a round again, delete the earlier one first.
- **Emails are mandatory.** `UserGotFined`, `UserWillGetFined`, `UserDebtReminder`, `UserGotInactiveAdministrativeCost`, `InactiveAdministrativeCostNotification` and the automatic `UserDebtNotification` cannot be switched off by the user (`notifications/notification-registry.ts:55-59,79-106`).
- **Unpaid fines clear themselves.** As soon as a balance reaches €0 or more, through any incoming transfer (top-up, payment request, invoice, waiver, write-off) or a corrected or deleted purchase, `User.currentFines` is cleared and the next fine opens a new group (`debtor-service.ts:562-576`; `subscriber/transfer-subscriber.ts:38-41`; `transaction-service.ts:1459-1462,1503`).

### Deleting fines and fees

- `DELETE /fines/:id` and `DELETE /fines/handouts/:id` hard-delete the fines and their transfers: a rare exception to the rule that the ledger is reversed, not deleted (`debtor-service.ts:82-90,425-524`). An audit entry keeps who was fined how much, and any change to a waiver.
- A waiver never exceeds the fines that are left. Deleting a fine lowers the waiver of its group (`UserFineGroup.waivedTransfer`) to the total of the remaining fines, or deletes it with the last fine, in the same transaction. Deleting a fully waived €5 fine therefore leaves the balance as it was before the fine (`debtor-service.ts:491-553`; `entity/fine/userFineGroup.ts:114-116`).
- `DELETE /inactive-administrative-costs/:id` hard-deletes the fee and its transfer, which refunds it (`inactive-administrative-cost-service.ts:279-316`).
- All three lock the user and refuse with 409 `USER_DELETED` when the account was deleted in the meantime, for example by a write-off. A round is deleted completely or not at all: one deleted user in it blocks the whole round (`debtor-service.ts:425-457,504`; `inactive-administrative-cost-service.ts:302`). `FineResponse.user` and `InactiveAdministrativeCostResponse.from` are `BaseUserResponse` (`controller/response/user-response.ts:36-41`), which has no `deleted` field, so the UI cannot hide delete or refund beforehand and shows a message on the 409.
- Reports read the ledger as it is now: deleting a fine removes it from past fine reports and can lower a past waiver, and waiving again replaces the old waiver with one dated today (`debtor-service.ts:535-553,605-617,690-726`). A report of a past period can therefore change.

### Write-off semantics

- `POST /write-offs { toId }` writes off exactly the current negative balance, books it as a nobody → user transfer with the high VAT group, then closes and deletes the account (`deleted: true`, `active: false`, `canGoIntoDebt: false`), cancels its open payout requests and removes its NFC card, in one locked transaction with an audit entry (`write-off-service.ts:147-213`; `user-service.ts:597-630`). It cannot be undone, and a deleted user can no longer sign in.
- It refuses, in this order: the caller's own account with 400 `CANNOT_WRITE_OFF_SELF`, any type but `MEMBER` and `LOCAL_USER` with 400 `INVALID_USER_TYPE`, a balance of €0 or more with 409 `USER_HAS_BALANCE`, a missing or deleted high VAT group (`highVatGroupId` server setting, default `-1`) with 409 `VAT_GROUP_NOT_CONFIGURED`, and a processing or paid Stripe deposit with 409 `DEPOSIT_PENDING` (`write-off-controller.ts:177-210`; `write-off-service.ts:187-199`; `server-settings/setting-defaults.ts:30`).
- Unpaid Stripe deposits are cancelled only after the other checks pass, and none is cancelled when one of them is processing or paid, so a refused write-off normally leaves pending top-ups alone (`2-key-workflows.md:113`; `stripe-service.ts:299-313`).
- `GET /write-offs/:id/pdf/download` returns the PDF itself and needs `get:all:WriteOff` (`write-off-controller.ts:81-86,224-246`). When the PDF service fails it answers 502 `PDF_SERVICE_FAILED`.

### Inactivity fee semantics

- **Activity** is the newest transfer from or to the user, or the newest purchase the user paid for. Inactivity fees, reversed transfers and their reversals do not count. Years are completed years since that moment, counted by anniversary (`inactive-administrative-cost-service.ts:95-105,126-147,186-192`). A fine or a waiver counts as activity.
- **Warn list** (`GET /eligible-users?notification=true`): `MEMBER` and `LOCAL_USER`, `active` or not, idle for at least 2 years, not warned since their last activity (`User.inactiveNotificationSentAt`), balance above €0. There is no upper limit: someone idle for 5 years who was never warned is on this list (`inactive-administrative-cost-service.ts:63,199-206,237-258`).
- **Charge list** (`notification` false or absent): the same types with a balance above €0, idle for at least 3 years, warned after their last activity and at least a year ago, and not charged in the last year (`inactive-administrative-cost-service.ts:65-67,214-229`; `N3`). A fee does not clear the warning, so charging repeats every year until the balance is €0. A purchase or transfer after the warning starts the cycle over.
- **Both lists** are built in full and then sliced per page, looking up the activity of every member and local user on every page request (`inactive-administrative-cost-controller.ts:311-331`; `inactive-administrative-cost-service.ts:237-268`; `BE-inactive-cost-eligible-details`). They return names only.
- **The fee** is `administrativeCostValue` (default €10, `server-settings/setting-defaults.ts:31`), capped at the balance; nobody goes below €0 (`inactive-administrative-cost-service.ts:117-124`). No endpoint returns the configured value (`BE-inactive-cost-fee-value`).
- **Charging** (`POST /handout`) locks the users, checks the charge list again and skips everyone who is not on it, so a second run charges nobody twice. It answers 201 with the fees that were charged and emails those users after commit (`inactive-administrative-cost-service.ts:391-428`). The fee transfer carries no VAT group (`:349-382`; `BE-inactive-cost-report-vat`).
- **Warning** (`POST /notify`) locks the users, checks the warn list again, skips everyone who is not on it, stores the date in `inactiveNotificationSentAt` and emails them. When an email fails, that user's date is cleared again and they stay on the warn list, but the response is still 204 (`inactive-administrative-cost-service.ts:436-461`).
- **The fee report** splits VAT with the high VAT group as configured when the report runs, not when the fee was charged; without a high VAT group it fails with a generic 500 (`inactive-administrative-cost-service.ts:514-558`; `BE-inactive-cost-report-vat`).

### Proposed defaults (no open question)

- **Routes:** `/backoffice/debt-and-fines` with URL-synced tabs `debtors` (default), `fine-rounds`, `write-offs`, `inactivity-fees`, each shown only when its gate in section 2 holds. Detail routes `/backoffice/debt-and-fines/fine-rounds/$handoutId` and `/backoffice/debt-and-fines/write-offs/$writeOffId`. The fine round wizard is `/backoffice/debt-and-fines/fine-rounds/new`, with a leave guard once the review is loaded.
- **The measurement date is now.** The round's `createdAt` is then the measurement date, which the backend does not store separately. The treasurer picks only the previous measurement date, which defaults to the newest round's `createdAt`. It cannot be before that round, because the server would refuse the handout, and it must be in the past. With no earlier round it is required and has no default.
- **Wizard steps:** (1) previous date and account types, (2) review `F` and `W` side by side, each person with their balance on each date, (3) confirm, then the new round's detail page.
- **Excluding someone:** both review lists have a checkbox per person, all checked. Unchecking someone in `F` skips their fine, and they are not warned either. Unchecking someone in `W` skips the warning.
- **When the handout differs from the review:** on 409 `FINES_ALREADY_HANDED_OUT` the wizard refetches the rounds, says "A fine round was already handed out at <time>", sends no warnings and returns to step 1. When the server fined fewer people than were confirmed, the round's detail page says "<n> people paid after your review and were not fined".
- **Fine round list and detail** show the previous measurement date, the handout time, "Handed out by", the number of fines and their total. The total in the list waits for `BE-fine-handout-total-amount`, a Tier 1 blocker.
- **Debt reminder:** select debtors in the Debtors tab, then "Email a debt reminder". The confirmation names how many people are selected, says the email does not mention fines, and says people no longer in debt are skipped. The result says "Sent to everyone in the selection who is still in debt", because the backend returns no count.
- **Write-off** starts from a debtor row ("Write off debt") and from the write-offs tab ("New write-off", with a debtor picker). The confirmation names the person and the euro amount, says the account will be closed and deleted and that pending online top-ups are cancelled, and needs a checkbox "I understand this cannot be undone".
- **Inactivity fees tab:** three sections, "To warn", "To charge" and "Charged". Each candidate list loads every page and can be sent as a whole or with people unchecked. The charge confirmation shows the configured fee (`BE-inactive-cost-fee-value`, a Tier 1 blocker) and says nobody goes below €0. After warning, the candidate list is refetched, and anyone still on it is shown as not warned. After charging, the result shows the fees in the response, not the selection. Refunding a charged fee has its own confirmation.
- **Reports:** one date-range picker per report, inclusive on screen. `tillDate` is sent as the start of the next day, because the backend's `tillDate` is exclusive (`debtor-controller.ts:400-410`; `inactive-administrative-cost-controller.ts:390-401`). The report view says that deleted fines and replaced waivers change past totals.

## 3. Scope & Non-Goals

- **In scope:**
  - Debtors tab: `GET /balances/all` with `maxBalance=-1` (below €0) and always a `userTypes` list of person types (never `ORGAN` or `INVOICE`), filters account type within that list, "has unpaid fines" (`hasFine`) and "inactive accounts only" (`active=false`), ordered by balance ascending, paged with `take`/`skip`, all in URL search params. Columns: name (link to `/backoffice/users/$userId`), account type, an "Inactive" mark (`active`), balance, unpaid fines (`fine − fineWaived`), number of fines, fined since, last purchase (`lastTransactionDate`, `balance-service.ts:282,308-315`). Row actions: write off, open user (to waive).
  - Fine round wizard, fine round list (`GET /fines/handouts`, paged) and fine round detail (`GET /fines/handouts/:id`) with delete-one-fine and delete-round actions.
  - Debt reminders (`POST /fines/notify/debt`).
  - Write-offs: list (`GET /write-offs`, filters person and creation date), detail, create, PDF download.
  - Inactivity fees: warn list and action, charge list and action, charged list (`GET /inactive-administrative-costs`, filter person), refund.
  - Fine report and inactivity fee report, each with totals and a PDF download.
  - Loading, empty, failed and loaded states for every list; skeletons match loaded row geometry.
- **Out of scope:**
  - Waiving fines: `backoffice/users`. The debtor row links there.
  - Charging one person outside the yearly run (`POST /inactive-administrative-costs`): it skips the inactivity and warning checks (`inactive-administrative-cost-service.ts:318-347`).
  - Changing `administrativeCostValue` or `highVatGroupId`: no API endpoint reads or writes them; changes require a direct database update and restart (`specs/backoffice/operations/server-settings.md:66`).
  - Bulk payment links for debtors: future work, after `BE-payment-request-automation` and `backoffice/payment-requests`.
  - Editing a fine, a write-off or a fee: no update endpoints exist.
  - The audit log view: `backoffice/financial-reporting`.
  - Email wording: the backend owns the templates.

## 4. Acceptance Scenarios

Run every scenario under `NODE_ENV=test`. Unless a scenario says otherwise, the actor is the treasurer: a `MEMBER` with `SudoSOS - BAC PM` (`N1`), arranged by the Scenario CLI with `get`, `create`, `notify` and `delete` on `Fine` and `InactiveAdministrativeCost`, `get` and `create` on `WriteOff`, and `get:all:Balance`, all with relation `all`. Each scenario asserts only on the users it arranges: the dev seed that `scenario reset` runs already has debtors and two fine rounds (`backend/cli/scenario/harness.ts:30-46`; `backend/cli/dev-seed.ts:96-98`).

New Scenario CLI helpers in `backend/cli/scenario/backoffice-debt-and-fines.ts`. Every helper that backdates rows moves the linked transfers too and clears the balance cache of the users involved, because the core helper (`backend/cli/scenario/core.ts:110-125`) only rewrites `createdAt`, fine reports filter on the transfer's date (`debtor-service.ts:699-705`), and inactivity fee reports filter on `InactiveAdministrativeCost.createdAt` (`inactive-administrative-cost-service.ts:528-532`):
- `arrange-debtor --email --type --balance-history <iso>=<cents>,…`: a user whose balance is exactly each value at each moment, through backdated transfers.
- `arrange-fine-round --at <iso> --reference-date <iso> --user <email>…`: a past round through `DebtorService.handOutFines`, with the round, its fines and their transfers moved to `--at`. It first moves the seed's two rounds 60 days back, so arranged rounds are the newest.
- `arrange-idle-user --email --balance-cents --idle-years <n> [--warned-at <iso>] [--charged-at <iso>]`: a member whose last transfer is `n` years old, optionally warned and charged at the given moments. `--warned-at` must be after the last transfer, because an earlier warning does not count (`inactive-administrative-cost-service.ts:221-222`).
- `inspect-debt --email`: balance, `currentFines` with its fines and waiver, write-offs, inactivity fees, `active`, `deleted`, `inactiveNotificationSentAt`, and the `NotificationLog` rows (`entity/notifications/notification-log.ts`) of that user.

### S1: A treasurer finds who is in debt and the view survives a reload
- **Precondition (Scenario CLI):** Anna (member, €-12.40, one unpaid €1 fine), Bram (member, €-3.10), Cas (local user, €-48.00, inactive), Dirk (member, €5.00), and a deleted member at €-7.00.
- **Action:** Opens Debt & fines, filters on members, then on "has unpaid fines", then on inactive accounts only, goes to page 2 with a small page size, reloads and presses Back.
- **Visible outcome:** Unfiltered, Cas, Anna and Bram are listed in that order, most debt first; Dirk and the deleted member are not. Anna shows €1.00 unpaid fines. Each filter narrows the rows. Filters and page live in the URL and survive reload and Back. The skeleton matches the loaded rows.
- **Backend side effect:** Only `GET /balances/all` with `maxBalance=-1`, `orderBy=amount`, `orderDirection=ASC` and the filters. No writes.

### S2: A fine round fines people who stayed in debt and only warns people who are newly in debt
- **Precondition (Scenario CLI):** The last fine round was 7 days ago. Since then: Anna went from €-7.00 to €-9.00, Bram from €-24.99 to €-30.00, Cas from €-60.00 to €-61.00 (all active, fined); Eva was €0.00 and is now €-12.00 (warned); Gijs had €8.50 left and spent it down to €-6.00 (warned); Finn was €-15.00 and topped up to €-2.00 (neither); Henk, an inactive member (`active: false`), stayed at €-10.00 on both dates (excluded by `N2`); an `INVOICE` account stayed at €-10.00 on both dates (excluded by `N2`). Gijs is there because someone who had money at the last round must be warned, not fined, however deep they are in debt now.
- **Action:** Starts a fine round, keeps the default previous date and account types, reviews and confirms.
- **Visible outcome:** Step 2 lists Anna €1, Bram €4 and Cas €5 under "Fined", each with both balances; Eva and Gijs under "Warned only", Gijs with €8.50 on the previous date and €-6.00 now; Finn, Henk and the invoice account nowhere. The confirmation says "Fine 3 people €10.00 in total and warn 2 people". After confirming, the new round's detail page shows the three fines.
- **Backend side effect:** One `POST /fines/handouts` with Anna, Bram and Cas and the date of 7 days ago as `referenceDate`, then one `POST /fines/notify` with Eva and Gijs. One `FineHandoutEvent` with `createdBy` the treasurer and three fines (€1, €4, €5), each with its `referenceBalance` and a transfer from the user. Balances are €-10.00, €-34.00 and €-66.00; Eva, Gijs, Henk and the invoice account keep their balances. `NotificationLog` holds one `UserGotFined` each for Anna, Bram and Cas, one `UserWillGetFined` each for Eva and Gijs, nothing for Finn, Henk or the invoice account, and nobody has both.

### S3: The fine round reads every page of debtors
Why: `GET /fines/eligible` is paged; a review that reads only the first page skips everyone after it.
- **Precondition (Scenario CLI):** 60 members at €-10.00 on both dates. The client requests 50 per page.
- **Action:** Starts a fine round, reviews and confirms.
- **Visible outcome:** "Fined" shows 60 people, not 50.
- **Backend side effect:** At least two `GET /fines/eligible` pages per list. The handout holds 60 fines of €2.00 each.

### S4: A round in which nobody is fined is still recorded
- **Precondition (Scenario CLI):** The last round was 7 days ago; Eva is newly at €-8.00; nobody stayed in debt.
- **Action:** Starts a fine round and confirms "Fine nobody and warn 1 person".
- **Visible outcome:** The round appears in the fine round list with 0 fines. Starting a new round right after defaults the previous date to that round's time.
- **Backend side effect:** `POST /fines/handouts` with `userIds: []` creates an empty `FineHandoutEvent`; Eva gets one `UserWillGetFined`.

### S5: A failed handout sends no warnings, and failed warnings can be retried alone
- **Precondition (Scenario CLI):** The S2 set.
- **Action:** Confirms while a route stub answers `POST /fines/handouts` with 500. Then confirms again with the stub removed but `POST /fines/notify` answering 500 once, and presses "Send warnings again".
- **Visible outcome:** The first attempt says nothing was handed out and keeps the review. The second shows the round as handed out, with "The warnings were not sent" and a retry button; the retry succeeds and the button goes away.
- **Backend side effect:** After the first attempt, no handout and no `notify` call. After the retry, exactly one round with three fines and one `UserWillGetFined` each for Eva and Gijs.

### S6: A treasurer deletes one fine handed out by mistake and the balance is exactly restored
- **Precondition (Scenario CLI):** A past round fined Anna €1 (balance now €-10.00), Bram €4 (fully waived in `backoffice/users`), and Joep €2 (whose debt was later written off, so Joep is soft-deleted at €0.00).
- **Action:** Opens the round, deletes Anna's fine and confirms; deletes Bram's fine and confirms; tries to delete Joep's fine and confirms.
- **Visible outcome:** Each confirmation names the person and the amount. Anna's and Bram's rows disappear without a reload. Joep's attempt shows a clear message that a fine for a closed account cannot be deleted, and Joep's row stays.
- **Backend side effect:** Anna's fine and its transfer are gone and her balance is €-9.00. Bram's fine, its transfer and his waiver are gone, so his balance equals what it was before the fine. Each successful delete writes a `FINE_DELETE` audit entry. Joep's `DELETE /fines/:id` returns 409 `USER_DELETED`, leaving his fine intact and his balance at €0.00. Nobody gets an email.

### S7: A treasurer deletes a whole fine round and the next round starts from the round before
- **Precondition (Scenario CLI):** Rounds 14 and 7 days ago; the newer one fined Anna €1 and Bram €4, neither waived.
- **Action:** Opens the newer round, deletes it, then starts a new fine round.
- **Visible outcome:** The round disappears from the list. The new round's previous date defaults to 14 days ago.
- **Backend side effect:** `DELETE /fines/handouts/:id` removes the round, both fines and both transfers, and writes a `FINE_HANDOUT_DELETE` audit entry listing them. Balances go up by €1 and €4.

### S8: A treasurer emails a debt reminder to selected debtors
- **Precondition (Scenario CLI):** Anna €-12.40, Bram €-3.10, and Eva, who tops up to €0.50 after the list loaded.
- **Action:** Selects Anna, Bram and Eva in the Debtors tab and sends a debt reminder.
- **Visible outcome:** The confirmation says "Email 3 people that their balance is negative". The result says the reminder was sent to everyone in the selection who is still in debt.
- **Backend side effect:** One `POST /fines/notify/debt`. `UserDebtReminder` is logged for Anna and Bram, not for Eva. No balance changes.

### S9: A treasurer writes off an alumnus's unrecoverable debt and the account is closed
- **Precondition (Scenario CLI):** Cas, an inactive local user at €-48.00 with an unpaid €5 fine and an NFC card; Dirk at €5.00; Gert at €-20.00; and the treasurer's own account at €-5.00 so the treasurer appears in the Debtors tab.
- **Action:** Checks the treasurer's own row in the Debtors tab, then writes off Cas: reads the confirmation, ticks "I understand", confirms. Then writes off Gert while a route stub answers 409 `DEPOSIT_PENDING`; a real processing deposit needs the Stripe API (`stripe-service.ts:299-313`), and backend unit tests cover that check. Then sends direct API probes for Dirk and for their own account.
- **Visible outcome:** The treasurer's own row never offers "Write off debt". Cas's confirmation names him and €48.00 and says the account will be closed and deleted. Afterwards Cas leaves the debtor list and the write-off shows in the Write-offs tab. Gert's attempt says a top-up is being processed and nothing changed.
- **Backend side effect:** For Cas: one `WriteOff` of €48.00 with a nobody → Cas transfer in the high VAT group, balance €0.00, `deleted: true`, `active: false`, `currentFines` cleared, the NFC card removed, and a `WRITE_OFF_CREATE` audit entry. Gert: nothing stored. Dirk: 409 `USER_HAS_BALANCE`. Own account: 400 `CANNOT_WRITE_OFF_SELF`. Neither stores a write-off.

### S10: A treasurer finds a write-off and downloads its PDF
- **Precondition (Scenario CLI):** The S9 write-off and one from last year.
- **Action:** Filters the Write-offs tab on this year, opens Cas's write-off, presses "Download PDF".
- **Visible outcome:** The detail shows the person, the amount, the date and the transfer. The PDF downloads.
- **Backend side effect:** `GET /write-offs` with the date filter, `GET /write-offs/:id`, and `GET /write-offs/:id/pdf/download`. No writes.

### S11: Idle accounts are warned a year ahead, then charged every year until their balance is €0
Why: the fee may only be taken after a year's notice, and once a year, not once per run (`N3`).
- **Precondition (Scenario CLI):** Fee setting €10.
  - To warn: Hanna, idle 2 years with €25.00, never warned; Olaf, idle 3 years with €30.00, never warned.
  - To charge: Jet, idle 3 years with €4.00, warned 13 months ago; Kees, idle 3 years with €30.00, warned 13 months ago; Mila, idle 5 years with €6.00, warned 3 years ago and last charged 13 months ago.
  - Neither: Ivo, idle 2 years with €25.00, warned 3 months ago; Noor, idle 4 years with €20.00, warned 2 years ago and charged 3 months ago; Lars, idle 3 years with €0.00, warned 2 years ago.
- **Action:** Opens Inactivity fees, sends the warnings to "To warn", then charges "To charge", then reloads and runs "To charge" again.
- **Visible outcome:** "To warn" lists Hanna and Olaf; after sending they leave the list. "To charge" lists Jet, Kees and Mila, and the confirmation says the fee is €10 and nobody goes below €0. Afterwards "Charged" shows Jet €4.00, Kees €10.00 and Mila €6.00. After the reload "To charge" is empty.
- **Backend side effect:** Hanna and Olaf each have a warning dated now and one `InactiveAdministrativeCostNotification`; they cannot be charged before a year from now. Fees of €4.00, €10.00 and €6.00 exist with transfers from Jet, Kees and Mila in the high VAT group (`BE-inactive-cost-report-vat`), whose balances are €0.00, €20.00 and €0.00, each with a `UserGotInactiveAdministrativeCost` email and an audit entry. Kees's warning date is unchanged by the charge, so he is charged again in a year without a new warning. Jet and Mila are at €0 and are never charged again. The second run creates nothing.

### S12: A treasurer refunds an inactivity fee charged by mistake
- **Precondition (Scenario CLI):** Kees charged €10.00, balance €20.00.
- **Action:** Refunds Kees's fee in "Charged" and confirms.
- **Visible outcome:** The confirmation names Kees and €10.00. The row disappears without a reload.
- **Backend side effect:** `DELETE /inactive-administrative-costs/:id`: fee and transfer gone, balance €30.00, an `INACTIVE_ADMINISTRATIVE_COST_DELETE` audit entry. No email.

### S13: A treasurer downloads the fine and inactivity fee reports for a period
- **Precondition (Scenario CLI):** In March: fines of €1, €4 and €5 and a €2 waiver; fees of €4 and €10. In April: one €5 fine. All transfers are dated in their month. The high VAT group is the seed's 21% group.
- **Action:** Opens the fine report for 1 to 31 March and downloads the PDF; then the inactivity fee report for the same period.
- **Visible outcome:** Fine report: 3 fines, €10.00 handed out, 1 waiver, €2.00 waived. Fee report: 2 fees, €14.00 including VAT, €11.57 excluding VAT and €2.43 VAT. Both PDFs download. April is not counted.
- **Backend side effect:** `GET /fines/report` and `/report/pdf`, `GET /inactive-administrative-costs/report` and `/report/pdf`, with `tillDate` at the start of 1 April. No writes.

### S14: Partial and missing permissions hide what the user cannot do
- **Actors:** (a) a member with only `get:all:WriteOff`; (b) a member with `get` and `notify` on `Fine` and `get:all:Balance`, without `create`; (c) a member with only the default `User` role.
- **Precondition (Scenario CLI):** The S1 data and one write-off.
- **Action:** Each signs in to `/backoffice/` and opens Debt & fines and its tabs, also by direct URL.
- **Visible outcome:** (a) sees only the Write-offs tab, without "New write-off". (b) sees the Debtors and Fine rounds tabs and can send debt reminders, but has no "Start fine round" and no delete actions. (c) sees no Debt & fines link; direct URLs show the not-authorized state.
- **Backend side effect:** With (c)'s token, every endpoint of the three controllers and `GET /balances/all` answers 403 when called with a valid body. With (b)'s token, `POST /fines/handouts` with a valid body answers 403. Nothing changes.

### S15: Maintenance blocks ordinary sessions while an override administrator keeps working
- **Actors:** `LOCAL_ADMIN` with `Super admin` (override) and the treasurer, whose role lacks `override:all:Maintenance`.
- **Precondition (Scenario CLI):** The S1 data; `set-maintenance --on`.
- **Action:** The treasurer reloads the Debtors tab; the override admin opens it and sends a debt reminder to Anna.
- **Visible outcome:** The treasurer sees the maintenance notice and stays signed in. The override admin sees the maintenance banner and the list, and the reminder succeeds. Teardown turns maintenance off.
- **Backend side effect:** 503 for the treasurer; 204 for the override admin, and Anna gets a `UserDebtReminder`.

### S16: A second round for the same period is refused, and someone who paid after the review is not fined
Why: there is only ever one BAC PM, but they can have the wizard open in two tabs, and people top up between the review and the confirmation.
- **Precondition (Scenario CLI):** The last fine round was 7 days ago. Anna is at €-7.00 and Bram at €-24.99 on both dates.
- **Action:** The treasurer opens a fine round in two tabs and reviews it in both. Bram tops up to €1.00. The treasurer confirms in the first tab, then in the second.
- **Visible outcome:** Both reviews list Anna €1 and Bram €4. The first tab lands on the new round with only Anna's fine and "1 person paid after your review and was not fined". The second tab says "A fine round was already handed out at <time>" and is back at step 1, with the previous date set to the new round's time.
- **Backend side effect:** The first `POST /fines/handouts` answers 201 with one fine and an audit entry naming only Anna. The second answers 409 `FINES_ALREADY_HANDED_OUT`, and no `POST /fines/notify` follows. There is one new `FineHandoutEvent`; Anna is at €-8.00 and Bram at €1.00. Bram gets no fine email.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | No seeded role except `Super admin` holds `Fine`, `WriteOff` or `InactiveAdministrativeCost` grants, and §4 of `docs/backend-nuance-audit.md` names only the `notify` verbs on them, without saying which role holds `create` and `delete`. Admins are members, so proof must run as a member with the production role. | Run S1–S13 as a `MEMBER` with `SudoSOS - BAC PM` holding the grants in section 4, as `backoffice/payment-requests` does; re-derive §4 before Stage B to confirm the live rows. | Yes |
| `N2` | Members may always go into debt; organs never can and invoice accounts are settled with invoices (section 1). At Stage A, a fine round without `userTypes` covered every account type except `POINT_OF_SALE`, so local admins and integrations in debt would also be fined. Inactive members (`active: false`) cannot buy any more but were fined €5 every round while their debt lasted, and the round could not exclude them. | Fine and warn `MEMBER` and `LOCAL_USER` only; local admins and integrations are left out. Exclude `active: false` accounts from fines and warnings by default; they get debt reminders and, later, payment links instead. **Backend fixed:** `userTypes` defaults to these two types, and the slice sends `active=true` (`BE-fine-eligible-filters`; `debtor-controller.ts:253-259`). | Yes |
| `N3` | At Stage A, the charge list did not require that the user was warned, let alone a year earlier, because the backend stored only a boolean. Charging was not checked against the list, so the same users could be charged again on the next run. The fee transfer has no VAT group while the report applies today's high VAT group. | Store when the warning was sent, charge only users warned at least a year earlier and not charged in the last year, check eligibility on `POST /handout` and `POST /notify`, and store the VAT group on the fee transfer when it is charged. **Backend fixed** (`BE-inactive-cost-eligibility`; `inactive-administrative-cost-service.ts:199-258,391-461`), **except the VAT group**, which is still open and needed before Stage B (`BE-inactive-cost-report-vat`). | Warn a year before the first charge. After that, charge every year until the balance is €0, without a new warning in between. Someone idle 2 years or more who was never warned goes on the warn list, not the charge list. A purchase or transfer by the user themselves starts the cycle over; the fee's own transfer does not. |
| `N4` | At Stage A, a write-off accepted any non-deleted user except `POINT_OF_SALE`, including invoice accounts, integrations and the caller's own account. It cancelled unpaid Stripe deposits before checking the balance, and left the NFC card bound to the closed account. | Allow write-offs for `MEMBER` and `LOCAL_USER` only, never on your own account; invoice accounts are settled with invoices, not written off. Check the balance before touching Stripe and remove the NFC authenticator. **Backend fixed** (`BE-write-off-guards`; `write-off-service.ts:187-213`); the UI offers it only there. | Yes |
| `N5` | At Stage A, deleting a fine or a round kept the waiver credit of the fines it removed, and deleting a fine or refunding a fee of a deleted user credited a closed account. | Reduce or remove the waiver with the fine, so a delete restores the balance exactly, and refuse deletes and refunds for deleted users with 409. **Backend fixed** (`BE-fine-delete-keeps-waiver`, `BE-debt-delete-deleted-user`; `debtor-service.ts:491-553`; `inactive-administrative-cost-service.ts:302`), so the delete actions ship with the slice. | Wait for the backend fix dont ship without it |

## 6. API & Data Contract

- **Generated operations (`packages/api/src/generated/sdk.gen.ts`):** `getAllBalance`; `calculateFines`, `handoutFines`, `notifyAboutFutureFines`, `notifyAboutDebt`, `returnAllFineHandoutEvents`, `returnSingleFineHandoutEvent`, `deleteFine`, `deleteFineHandout`, `getFineReport`, `getFineReportPdf`; `getAllWriteOffs`, `getSingleWriteOff`, `createWriteOff`, `downloadWriteOffPdf`; `getInactiveAdministrativeCostsEligibleUsers`, `notifyInactiveAdministrativeCostsUsers`, `handoutInactiveAdministrativeCostsUsers`, `getAllInactiveAdministrativeCosts`, `deleteInactiveAdministrativeCost`, `getInactiveAdministrativeCostReport`, `getInactiveAdministrativeCostReportPdf`. Not used: `createInactiveAdministrativeCosts`, `getInactiveAdministrativeCosts`, `waiveUserFines` (already in `packages/api/src/domains/users.ts`).
- **Domain wrapper (`packages/api/src/domains/debt.ts`):**
  - Queries, all `staleTime: 0` (money) with refetch on window focus: `useDebtors(filters)`, `useFineRounds(page)`, `useFineRound(id)`, `useFineRoundCandidates({ previousDate, userTypes })` (fetches every page of `A` and `F` and returns `{ fined, warned }`, with `warned = A \ F` computed in `fine-round.pure.ts`), `useWriteOffs(filters)`, `useWriteOff(id)`, `useInactiveFeeCandidates(kind)` (fetches every page), `useInactiveFees(filters)`, `useFineReport(range)`, `useInactiveFeeReport(range)`.
  - Mutations: `useHandOutFineRound` runs the handout and, only when it succeeds, the warnings, and reports `{ round, skippedCount, warningsFailed }`, with `skippedCount` the requested users without a fine in the response; `useSendFineWarnings` retries warnings alone; `useSendDebtReminders`; `useDeleteFine`; `useDeleteFineRound`; `useCreateWriteOff`; `useWarnInactiveUsers`; `useChargeInactiveFees`; `useRefundInactiveFee`. Every mutation that takes a list of ids removes duplicates first.
  - Invalidation: every mutation that moves money (handout, both deletes, write-off, charge, refund) invalidates the debtor list, `getBalanceId` and `getUsersFinancialMutations` of each affected user, the round, write-off or fee lists and details, and both reports. Warnings and reminders invalidate only the candidate lists. A write-off also invalidates `getAllUsers` and `getIndividualUser`, because it deletes the account.
  - Errors: `DebtorErrorResponse` (`INVALID_FILTER`, `FINE_NOT_FOUND`, `FINE_HANDOUT_EVENT_NOT_FOUND`, `USER_DELETED`, `FINES_ALREADY_HANDED_OUT`, `PDF_SERVICE_FAILED`), `WriteOffErrorResponse` (`INVALID_FILTER`, `USER_NOT_FOUND`, `CANNOT_WRITE_OFF_SELF`, `INVALID_USER_TYPE`, `USER_HAS_BALANCE`, `VAT_GROUP_NOT_CONFIGURED`, `WRITE_OFF_NOT_FOUND`, `PDF_SERVICE_FAILED`), `OpenDepositsErrorResponse` (`DEPOSIT_PENDING`) and `InactiveAdministrativeCostErrorResponse` (`COST_NOT_FOUND`, `INVALID_FILTER`, `USER_DELETED`, `PDF_SERVICE_FAILED`) map to messages. Validation 400s (`{ valid: false, errors }`, for example an unknown or deleted user id) use the shared parser and refetch the candidates. `VAT_GROUP_NOT_CONFIGURED` says that the high VAT group is not set in the server settings; until `BE-inactive-cost-report-vat` ships, a 500 from the inactivity fee report can mean the same. 403, 500 and 503 stay distinct. On `USER_HAS_BALANCE` the debtor list is refetched, and on `FINES_ALREADY_HANDED_OUT` the rounds and candidates.
  - Domain contract test for paging to completion, the `A \ F` split, duplicate removal, invalidation and error mapping; exports in `packages/api/src/index.ts`.
- **Pure logic (`apps/backoffice/src/features/debt-and-fines/hooks/*.pure.ts`):** fine round split and totals, the previous-date default and validation, the euro fine formula (mirrors `debtor-service.ts:164-175` for display only; the server's `fineAmount` is what is shown), inclusive-to-exclusive date ranges, unpaid fines (`fine − fineWaived`), search params per tab.
- **Form schemas (feature-local Zod):** previous measurement date (required, before now, not before the newest round's `createdAt`), account types (non-empty), write-off confirmation (checkbox required), report ranges (`from <= to`).
- **Client state:** TanStack Router typed search params for tabs, filters and paging; wizard state in the wizard route; no store libraries, no raw `useEffect`.
- **PDF downloads:** `getFineReportPdf`, `getInactiveAdministrativeCostReportPdf` and `downloadWriteOffPdf` return the file; save it as a blob through `@sudosos/api`.
- **New `@sudosos/ui` primitives needed:** a stepper for the wizard, if no slice has landed one; a date-time picker if `backoffice/operations/banners` has not. Each lands in a prep PR with Storybook interaction and a11y tests. The user picker for "New write-off" reuses the Combobox (#508).

## 7. Verification Checklist (Stage B Definition of Done)

- [ ] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on this spec; all `N*` questions resolved and merged on `next`.
- [x] The nine fixed defects in section 8 (PRs #601 and #605–#611) are merged on `develop` and synced into `next`, and `@sudosos/api` is regenerated.
- [ ] `BE-inactive-cost-report-vat`, `BE-fine-handout-total-amount` and `BE-inactive-cost-fee-value` are fixed on `develop`, merged into `next`, and `pnpm generate:api` has run; the slice does not ship without them.
- [ ] `canOpenDebtAndFines` (`packages/api/src/backoffice-access.ts` and `specs/backoffice/shell.md`) is aligned to the union of the four tab gates (`get:all:Balance`, `get:all:Fine`, `get:all:WriteOff`, `get:all:InactiveAdministrativeCost`).
- [x] `2-key-workflows.md` and the `HandoutFinesRequest` JSDoc no longer say €0 fines are created, and `2-key-workflows.md:240-259` describes the inactivity fee.
- [ ] `2-key-workflows.md` gains the write-off flow (backport on `develop`); today it only mentions write-offs under deposits (`:113`).
- [ ] `docs/backend-nuance-audit.md` §4 lists the production rows for `Fine`, `WriteOff`, `InactiveAdministrativeCost` and `get:all:Balance` (`N1`).
- [ ] Scenario CLI helpers `arrange-debtor`, `arrange-fine-round`, `arrange-idle-user` and `inspect-debt` in `backend/cli/scenario/backoffice-debt-and-fines.ts`, backdating transfers and clearing balance caches as described in section 4.
- [ ] Playwright specs in `e2e/specs/backoffice/debt-and-fines.spec.ts` map 1:1 to S1–S16 with ARIA handles and backend assertions; proof saved in `e2e/proof/debt-and-fines/`.
- [ ] Unit tests cover every `*.pure.ts` and the hooks.
- [ ] Every data view has stories for loading (same size as loaded), empty, failed and loaded; the wizard has a story per step; new primitives have interaction and a11y stories.
- [ ] `pnpm check` passes cleanly (0 TS errors, 0 lint warnings, EN/NL i18n parity).
- [ ] `pnpm verify backoffice/debt-and-fines` passes against the isolated backend under `NODE_ENV=test`.
- [ ] GitHub Project Draft card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

Nine of the 13 defects are fixed on `develop`, synced to `next`, and reflected in `@sudosos/api`. The four below are open.

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-inactive-cost-report-vat` | Blocker | Fee transfers carry no VAT group, and the fee report splits VAT with the high VAT group configured when the report runs, so changing the setting changes past reports; a missing setting gives a generic 500 (`service/inactive-administrative-cost-service.ts:349-382,514-558`; `server-settings/setting-defaults.ts:30`). | Store the VAT group on the fee transfer when charging, as write-offs do (`service/write-off-service.ts:163-168`), and report from it (`N3`, verified in `S11`). |
| `BE-fine-handout-total-amount` | Blocker | `BaseFineHandoutEventResponse` returns only `count`, so the fine round list cannot show the euro total without fetching every round, even though `fines` is already loaded (`service/debtor-service.ts:205-214,232-242`; `controller/response/debtor-response.ts:80-89`). | Return the summed `totalAmount` on `BaseFineHandoutEventResponse`. |
| `BE-inactive-cost-fee-value` | Blocker | No endpoint returns `administrativeCostValue`, so the charge confirmation cannot say what the fee is (`service/inactive-administrative-cost-service.ts:107-109`; `controller/inactive-administrative-cost-controller.ts:311-336`). | Return the configured fee with `GET /inactive-administrative-costs/eligible-users`. |
| `BE-inactive-cost-eligible-details` | Hardening | `GET /inactive-administrative-costs/eligible-users` looks up the activity of every member and local user on every page request, slices the list in memory, and returns names only, so the review cannot show balance, last activity or per-user capped fee; `GET /balances/all` has no id filter to fetch them in one call (`controller/inactive-administrative-cost-controller.ts:311-331`; `service/inactive-administrative-cost-service.ts:237-268`; `controller/balance-controller.ts:142-154`). | Page in the query and return balance, last activity date, warning date and capped fee per user. Until then the lists show names and the configured fee from `BE-inactive-cost-fee-value`. |

Fixed:

| ID | Tier (`Blocker` / `Hardening`) | Defect | Resolution (`develop` PR, synced to `next`) |
|---|---|---|---|
| `BE-fine-delete-keeps-waiver` | Blocker | Deleting a fine or a round kept the waiver credit of the fines it removed. | Fixed in [PR #605](https://github.com/GEWIS/sudosos/pull/605) (`b849d4798`): the waiver is lowered to the remaining fines or deleted, in the same transaction, and audited. |
| `BE-debt-delete-deleted-user` | Blocker | Deleting a fine or a round, or refunding a fee, credited accounts that were already deleted. | Fixed in [PR #606](https://github.com/GEWIS/sudosos/pull/606) (`bffda9c26`): refused with `409 USER_DELETED`. |
| `BE-fine-eligible-filters` | Blocker | `GET /fines/eligible` covered every type except `POINT_OF_SALE` and could not exclude inactive accounts; `BalanceResponse` had no `active` field. | Fixed in [PR #607](https://github.com/GEWIS/sudosos/pull/607) (`cebac3527`): `active` filter on `GET /fines/eligible` and `GET /balances/all`, `active` on `BalanceResponse`, and `userTypes` defaults to `MEMBER` and `LOCAL_USER`. |
| `BE-fine-handout-list-created-by` | Blocker | The fine round list and detail omitted the required `createdBy`. | Fixed in [PR #601](https://github.com/GEWIS/sudosos/pull/601) (`006fc0b2b`): both return it. The euro total was not part of this fix (`BE-fine-handout-total-amount`). |
| `BE-inactive-cost-eligibility` | Blocker | Warning and charging never checked eligibility, a second run charged the same users again, and warnings had no date. | Fixed in [PR #608](https://github.com/GEWIS/sudosos/pull/608) (`effcb5286`): `inactiveNotificationSentAt`, both endpoints re-check with the users locked, and €0 fees are refused with `409 INSUFFICIENT_BALANCE`. The configured fee was not part of this fix (`BE-inactive-cost-fee-value`). |
| `BE-fine-handout-recheck` | Hardening | The handout did not look at today's balance, and a double submit fined everyone twice. | Fixed in [PR #609](https://github.com/GEWIS/sudosos/pull/609) (`714121dfd`): users are locked and checked on both dates, a second round for the same period gets `409 FINES_ALREADY_HANDED_OUT`, and only fined users are audited. |
| `BE-write-off-guards` | Hardening | Write-offs accepted the caller's own account and any type, cancelled top-ups before checking the balance, and left the NFC card bound. | Fixed in [PR #610](https://github.com/GEWIS/sudosos/pull/610) (`039f36a34`, `abc86fce1`): `MEMBER` and `LOCAL_USER` only, never yourself, checks before Stripe, NFC card removed, `VAT_GROUP_NOT_CONFIGURED`, and filter errors answer 400. |
| `BE-write-off-pdf-download` | Hardening | A write-off PDF could not be downloaded in production. | Fixed in [PR #610](https://github.com/GEWIS/sudosos/pull/610) (`039f36a34`, `abc86fce1`): authenticated `GET /write-offs/:id/pdf/download`. |
| `BE-debt-lists-stable-order` | Hardening | Rows with equal sort values could repeat or vanish across pages. | Fixed in [PR #611](https://github.com/GEWIS/sudosos/pull/611) (`24c9bb34f`, `f153d3492`): every list ends its order on `id`. |

## 9. Future Work

| Item | What it adds | Tracked in |
|---|---|---|
| Bulk payment links | "Send a payment link to all inactive debtors" from the Debtors tab | `BE-payment-request-automation`, `backoffice/payment-requests` |
| Measurement date on rounds | Store the measurement date on `FineHandoutEvent`, if treasurers want to run a round against a past date instead of now | Not tracked yet |
