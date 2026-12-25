# Slice Spec: `backoffice/audit-log`

- **App:** `backoffice`
- **Domain:** Operations (`operations`, order 6 in `backoffice/shell`)
- **Wave:** `3`
- **Status:** `Implemented` (Stage B, 2026-12-25, PR #748; `S1`-`S5` in `e2e/specs/backoffice/audit-log.spec.ts`)
- **Baseline:** `next` (`4ba1ebfd`). Backend citations are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/audit-controller.ts` (`GET /v1/audit-logs`), `controller/user-controller.ts` (`GET /v1/users`, `GET /v1/users/:id`, person filter only).
- **Domain docs:** `backend/docs/content/general/3-system-architecture.md` (Audit log), module JSDoc in `entity/audit/audit-log-entry.ts`.
- **Product sources:** maintainer briefing of 2026-12-24, issue [#89](https://github.com/GEWIS/sudosos/issues/89) (many people have admin access, one is responsible for the books).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`; fresh-context Nuance Auditor run on 2026-12-24 (findings folded in below).
- **Related work:** split from `backoffice/financial-reporting`. `backoffice/transactions-transfers` shows the history of one purchase or transfer on its own page.

> **Quarantine rule:** Authored from backend code, backend docs, `docs/`, `specs/`, issues and git history. Nothing under legacy `frontend/` was opened for this slice.

## 0. Intent and domain realities

Many people can change things in SudoSOS. When a number, price, role or till is not what it should be, someone has to find out **who changed it, when, and what it was before**. The audit log is that check on each other. It plays no part in the bookkeeping, so it has its own page.

Two ways in: "what happened to this thing?" and "what did this person do?".

- **Append-only, newest first** (`service/audit-service.ts`). Purchases on account are not in it, only corrected and deleted ones.
- **It is busy.** Each card payment at a till adds two entries (`service/terminal-payment-service.ts:284,331`). Members' own actions are in it too: top-ups, settings, accepted terms. So are syncs, Stripe and the expiry job. The page shows everything, so nothing is hidden without the reader knowing. Good filters are therefore the heart of this page (maintainer call, 2026-12-24).
- **"Automatic" means that the system did it** (`systemActor`). Two of these were started by someone who was not signed in: a payment through a public link and a password reset request (`entity/audit/audit-log-entry.ts:169-172`). `automated=false` gives everything else, including entries of removed people.
- **`actorName` is the name at the time.** The person can have another name now. An entry without `actor` and without `systemActor` belongs to a person who was removed; those cannot be found by person.
- **A till can be the actor** of `terminal_payment.*` entries. Every till account is called `"Point of Sale"`, and the response does not say that it is a till (`BE-audit-till-actor`). `GET /users/:id` answers `404` for tills. So the actor of these entries is never a link.
- **Each value in `changes` has its own shape,** and one entry can mix them: `{ before, after }` with possibly `null` on one side, a plain value, a list of ids or objects (fines, permissions, rows), or `{ changed: true }` for a user's name, nickname and email address, which are never stored. Money is a Dinero object. The shape follows from the value, not from the action. `changes` can be absent.
- **The log holds personal data:** names and postal addresses of changed invoices and invoice accounts (`service/invoice-service.ts:537-546`), fines and write-offs per person, and free-text descriptions. Addresses stay readable, because their history is needed (maintainer call, 2026-12-23).
- **The action does not name the kind of object.** `organ.update_members` is stored under `User`, `fine.waive` under `UserFineGroup`, `fine.handout` under `FineHandoutEvent`. The UI needs an explicit map.
- **Some changes are stored elsewhere.** A role given to a user is an entry of the role (`service/rbac-service.ts:675-680`). A write-off closes an account but only writes an entry of the write-off (`service/write-off-service.ts:171-179`).
- **`entityId` is a string:** a number, a uuid for payment requests, or a key for server settings. For `InvoiceUser` it is the user's id. Numbers repeat across kinds, so the number filter only works together with a kind.
- **Money that went wrong at Stripe is in here:** `payment_request.settle_refused` and the `*.settle_failed` actions mark payments that Stripe took and SudoSOS did not credit. They are automatic entries.

## 1. User Stories (Parity Checklist)

- [x] Someone with access finds out who changed an object and what it was before (`S1: the log shows who changed a price`)
- [x] They see everything one person did in a period, also when the account is closed (`S2: the log shows what one person did`)
- [x] They narrow a busy log down to the entries that matter (`S3: filters narrow down a busy log`)
- [x] They understand every kind of entry, also without details or with hidden personal data (`S4: every kind of entry is readable`)
- [x] Only people with the permission see the log (`S5: only permitted people see the log`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`all`, full token) under `/backoffice/audit-log`. | `index.ts:277` |
| **RBAC permissions** | Page and entry: `get:all:AuditLog:*`. The person filter also needs `get:all:User` on `id`, `firstName` and `lastName`. By default only `Super admin` holds `AuditLog`; `SudoSOS - BAC PM` gets it before go-live (`N2`). | `controller/audit-controller.ts`; `rbac/permission-vocabulary.ts:56`; `rbac/default-roles.ts:52-58,209-211` |
| **Allowed `UserType`s** | **Actor:** any backoffice account with the grant. **In the log:** every type. | `packages/api/src/backoffice-access.ts` |
| **`active: false` behavior** | **Actor:** allowed, except an inactive `LOCAL_ADMIN` (`401`). | `middleware/token-middleware.ts` |
| **`acceptedToS: NOT_ACCEPTED`** | **Actor:** `403`; the shell sends them to `/backoffice/tos`. | `middleware/restriction-middleware.ts` |
| **`deleted: true` behavior** | **Actor:** `401`. Entries of a closed account keep its name and link. | `entity/audit/audit-log-entry.ts` |
| **Maintenance mode (`503`)** | Not exempt; `overrideMaintenance` sessions keep working. | `middleware/restriction-middleware.ts` |
| **Client-enforced-only rules** | The number filter is only offered with a kind. | `controller/request/filters/audit-filters.ts:31-55` |

## 3. Scope & Non-Goals

- **In scope:** one page with filters, entries that open in place, and links to the changed objects.
- **Out of scope:** undoing a change, exporting, server logs, and history cards on other pages.

### 3a. Layout

Sidebar entry `"Audit log"` / `"Auditlog"` in the `operations` domain. Follows `docs/design/DESIGN.md`; all state is in the URL.

- **Filters stay in view above the table,** each with its current value, plus `"Clear filters"`:
  - Period (`?since=`, `?until=`, the last day that counts), with `"Today"`, `"Last 7 days"` and `"Last 30 days"`.
  - Who (`?by=`): everyone, people, or automatic.
  - Person (`?actor=`). Searches open and closed accounts, which takes two requests because `GET /users` returns one or the other. Without access to users, an active person filter shows as a label that can be cleared.
  - Kinds (`?kind=`), several at once, with `"Select all"`. Leaving out card payments is: select all, then clear `"Terminal payment"`.
  - Actions (`?action=`), several at once, grouped by the chosen kinds.
  - Number (`?id=`), only with exactly one kind.
  - Changing the kinds clears actions that no longer fit and the number. Invalid values in the URL are dropped, because the backend answers them with `400`.
- **Table:** time, who, what (the action in words), and the object with its number. 25 entries per page, with the total count.
- **Object links** follow a rule per kind: only kinds with a page the viewer may open. The page itself handles an object that no longer exists. Kinds without a page show the number.
- **An entry opens in place** (`?open=`) and shows each field as `before → after`, as a plain value, as a list, or as `"Changed"`. Money shows as euros. Without details it says `"No details recorded"`. An unknown field, action or shape shows its raw name and value.
- **From an entry:** `"All changes to this object"` sets the kind and number and clears the rest. `"All changes by this person"` clears the rest too. It shows only when the entry has an `actor`, and takes the name from the entry. On a reload the name comes from `GET /users/:id`, or stays `"Account 12"` when that is not allowed or not found.
- **Who:** the name at the time, a link with `get:all:User`; the system's name with an `"Automatic"` badge; `"Removed account"` next to the name when the person is gone.

## 4. Acceptance Scenarios

One Playwright test per scenario in `e2e/specs/backoffice/audit-log.spec.ts`, named `<ID>: <title>`, under `pnpm verify`. The reader is a `MEMBER` with `get:all` on `AuditLog`, `User` and `Product`. `arrange-audit-entries` dates its entries in March 2025; arranging the accounts writes newer ones, so the scenarios set the period to March.

### S1: The log shows who changed a price
- **Precondition (Scenario CLI):** 30 entries by Jan and Piet in March, among them the create of product `"Cola"` at €1.00 by Jan and a price change to €1.20 by Piet.
- **Action:** Sets the period to March, goes to page 2, picks kind `"Product"`, opens the price change and chooses `"All changes to this object"`. Reloads and goes back.
- **Visible outcome:** 25 entries, then 5. The change shows Piet, the time and `€1.00 → €1.20`. The object view shows the create and the change, newest first. Reload keeps the filters, Back restores the previous ones.
- **Backend side effect:** None. `GET /audit-logs` with the period, then `entityType`, then `entityId`.

### S2: The log shows what one person did
- **Precondition (Scenario CLI):** as S1. Jan Jansen is renamed to Jan de Vries afterwards; Piet's account is deleted.
- **Action:** Filters on Piet, then on Jan.
- **Visible outcome:** Piet is found although his account is closed, and only his changes show. Jan's entries still say `"Jan Jansen"` and link to his page.
- **Backend side effect:** None. `GET /users` once for open and once for closed accounts, then `GET /audit-logs` with `actorId`.

### S3: Filters narrow down a busy log
- **Why:** card payments and syncs surround the one change that matters.
- **Precondition (Scenario CLI):** in March: 40 card payment entries of a till, one role change by Jan, one account deactivated by the GEWISDB sync, one refused Stripe payment on a payment request, and one product change by an account that was removed.
- **Action:** Opens March. Selects all kinds and clears `"Terminal payment"`. Chooses people, then automatic. Reloads. Clears the filters.
- **Visible outcome:** 44 entries, then 4. People leaves Jan's change and the one of the removed account; automatic leaves the sync and the refused payment, with the `"Automatic"` badge. Reload keeps the filters. After clearing, the log shows everything again, newest first.
- **Backend side effect:** None. `GET /audit-logs` with several `entityType` values, then `automated=false`, then `automated=true`.

### S4: Every kind of entry is readable
- **Precondition (Scenario CLI):** a user's email address changed, a cancelled payment request, an invoice with a changed address, a role with changed permissions, and a terminal payment started by a till.
- **Action:** Opens each entry.
- **Visible outcome:** The email address says `"Changed"` without the address. The cancelled request says `"No details recorded"`. The invoice shows the old and new address. The role lists its permissions. The till's entry says `"Point of Sale"`, without a link.
- **Backend side effect:** None.

### S5: Only permitted people see the log
- **Actor:** (a) a reader with only `get:all:AuditLog`; (b) a member with only `get:all:Transfer`; (c) a reader during maintenance.
- **Precondition (Scenario CLI):** `arrange-custom-role`; `set-maintenance --on` for (c).
- **Action:** Each opens the backoffice and then `/backoffice/audit-log`.
- **Visible outcome:** (a) sees the log without the person filter and without links to people; `"All changes by this person"` still works. (b) has no entry and gets the no-access state. (c) sees the maintenance notice.
- **Backend side effect:** The UI causes no `403`. With (b)'s token `GET /audit-logs` answers `403`. `503` for (c).

Proof screenshots: S1 with an open entry (light and dark, `1280x800`), S3, and S1 at `768x900` and `390x844`.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Card payments, members' own actions and the system write entries next to admins (`service/terminal-payment-service.ts:284,331`; `service/audit-service.ts:83-84`). | Hide them until asked for. | Show everything, but filters are important (2026-12-24) |
| `N2` | Only `Super admin` holds `get:all:AuditLog` by default (`rbac/default-roles.ts:52-58`), and the log holds personal data. | Give it to `SudoSOS - BAC PM` too, before go-live. | Yes, and no other roles (2026-12-24) |
| `N3` | The backend filters on one kind and one action (`controller/request/filters/audit-filters.ts:31-55`), so card payments cannot be left out. | Accept several values. | No preference; technical choice that follows from `N1` (2026-12-24) |

## 6. API & Data Contract

- **Generated operations:** `getAllAuditLogEntries`, `getAllUsers`, `getIndividualUser`.
- **Domain wrapper (`packages/api/src/domains/audit-log.ts`, `staleTime: 0`, `retry: false`):** `useAuditLog(filters)`. `auditLogEntriesOptions` and `useAuditLogEntries` move here from `domains/transactions.ts`.
- **`BE-audit-multi-filter` contract (PR #727):** `entityType` and `action` accept repeated values (one of these). One value keeps working, an unknown value answers `400`, and `entityId` is only accepted with exactly one `entityType`.
- **`packages/api/src/backoffice-access.ts`:** new `canOpenAuditLog` (`get:all:AuditLog:*`), added to the capability union, with the row in `specs/backoffice/shell.md` §3.
- **Pure logic (unit-tested):** the map from kind to actions, with a test that every generated action has a kind; formatting of a change by its shape, with the fallback for unknown ones; links from kind and id to a page; search params; the period (`tillDate` is exclusive, so the request sends the start of the next day in Dutch time).
- **Shared code:** `DateRangeFields` and `AccountPicker` move to `apps/backoffice/src/lib/`, because features may not import each other. `components/AuditChangeList.tsx` reads any change by its shape. `HistoryCard` in `transactions-transfers` keeps its own list, which looks up the names behind its ids.
- **Client state:** TanStack Router search params only. No new `@sudosos/ui` primitives.
- **Scenario CLI (`backend/cli/scenario/backoffice-audit-log.ts`):** `arrange-audit-entries` writes entries through `AuditService` with given actors, including system actors and a removed account, and dates them with `setCreatedAt`, because `AuditService.log` takes no time.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-24).
- [x] `N1`-`N3` settled (2026-12-24).
- [x] `BE-audit-multi-filter` merged on `develop` (PR #727), synced to `next` (PR #732), `@sudosos/api` regenerated. No backend blockers left.
- [x] Playwright specs cover `S1`-`S5` with ARIA handles under `NODE_ENV=test`.
- [x] Unit tests cover every `*.pure.ts` and the domain wrapper.
- [x] The page has loading, empty, failed and loaded stories, and a test that loading and loaded have the same size.
- [x] `pnpm check` and `pnpm verify backoffice/audit-log` pass, with proof in `e2e/proof/`.
- [x] Project #14 Draft card moved to `Verified`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-audit-multi-filter` | Blocker | `GET /audit-logs` takes one kind and one action (`controller/request/filters/audit-filters.ts:31-55`; `service/audit-service.ts:203-219`). The list is paged on the server, so the client cannot filter it further. | Fixed with the contract in §6: PR #727 (`2eb85694`), synced to `next` in PR #732. |
| `BE-audit-till-actor` | Hardening | Every till account is called `"Point of Sale"`, and the response has neither the actor's type nor its till (`service/point-of-sale-service.ts:458-463`; `service/user-service.ts:123-134`). | `develop` PR that returns both. Does not block this slice. |

`BE-audit-system-actor-filter` (PR #678) already added the `automated` filter this slice uses.
