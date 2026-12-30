# Slice Spec: `backoffice/api-keys`

- **App:** `backoffice`
- **Domain:** People & Access (`people`, order 3 in `backoffice/shell`, after Users and Access control)
- **Wave:** `3`
- **Status:** `Implemented` (Stage B, PR #894; `e2e/specs/backoffice/api-keys.spec.ts`). The backend part is PR #893, and PR #952 for `D1` and `S13`.
- **Baseline:** `next` (`c495c62be`). Backend citations are relative to `backend/src/` unless noted.
- **Backend controllers:** new `controller/api-key-controller.ts` (`/v1/api-keys`, section 6).
- **Domain docs:** `backend/docs/content/general/3-system-architecture.md` (authentication, authorisation, audit log), module JSDoc in `entity/authenticator/key-authenticator.ts`, `entity/rbac/permission.ts` and `rbac/permission-vocabulary.ts`.
- **Product source:** issue [#877](https://github.com/GEWIS/sudosos/issues/877) and the maintainer's answers of 2026-12-26 (section 8).
- **Depends on:** `BE-api-keys` (Tier 1). Nothing in this slice can be built before it.
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`. The fresh-context Nuance Auditor run is recorded in section 7.

> **Quarantine rule:** Authored from backend code, backend docs, `docs/`, `specs/` and v2 code. Nothing under legacy `frontend/` was opened.

## 0. Intent and domain realities

An admin gives a script or another GEWIS system access to SudoSOS, and can later see which systems have access, what they may do, who made them and whether they are still used.

**What the maintainer asked for (#877):**

- System-wide keys replace personal keys. A key's permissions do not follow from who created it, but SudoSOS stores who did.
- A key has a name, scopes, a creator, a last use and an optional expiry date.
- The scopes are the RBAC permissions. Nobody can give a key more than they have themselves.
- One "API keys" page under People & Access, in the style of Access control. The first characters of a key stay visible; the full key is shown only right after creating or rolling.
- A key can be rolled from the page.

**What exists today, and why it does not fit.** `backoffice/users` can already generate and revoke an API key on an account ([users.md](./users.md) `N5`, `S8`). That key is another way to sign in as that account:

| Today (`KeyAuthenticator`) | This slice |
|---|---|
| One key per account; a new one replaces the old one (`entity/authenticator/authentication-method.ts`, primary key `userId`) | Any number of keys |
| Can do everything its account can | Only its own scopes |
| No name, expiry or last use | A name, an optional expiry date and the last use, on one page |
| Exchanged for a login token (`POST /authentication/key` with user id and key). Revoking the key leaves that token working (`BE-session-revocation`) | Sent with every request. Revoking works on the next request |

**Terms.** A *key* is the record in the list. Its *secret* is the text a system sends. A *scope* is one thing the key may do, such as "Get · Invoice". *Rolling* a key replaces its secret and keeps everything else. **A key gets no access from the person who created it, and creating a key gives that person nothing.**

**Realities the design has to respect:**

- **A scope is a permission with relation `all`.** `own` and `organ` mean "of the account that is signed in" and "of its organs". A key is neither, so those relations are never offered. The page therefore has no "Their own / Everyone's" choice.
- **Some permissions give access.** `create` on `User` can create a `LOCAL_ADMIN`, who gets `Super admin` and a password mail (`controller/request/validators/user-request-spec.ts:48`; `service/user-service.ts:407-455`; `rbac/default-roles.ts:214-216`). That account would outlive the key. `update` on `PointOfSale` decides who may charge other people at a till (`service/point-of-sale-service.ts:493-495`). A key never gets these (section 2a).
- **Other permissions move money, and a key can have them.** That includes the consequences: a write-off closes the account (`service/write-off-service.ts:171`), and so does approving a payout request that asks for it (`service/payout-request-service.ts:462`).
- **Whoever rolls a key sees a working secret.** Rolling therefore needs every scope of the key, not only the ones that change. Otherwise it would be a way around the rule that nobody gives a key more than they have.
- **A field list is not a filter.** `GET /users` checks the fields a caller may read, but then removes only `email` from the response (`controller/user-controller.ts:569-572,646-647`). Every key that reads users also receives member numbers, the 18+ mark and other account details. The page says so instead of suggesting a finer choice.
- **Some endpoints check no permission at all.** Every signed-in session may call `GET /authentication/refresh-token` (`controller/authentication-secure-controller.ts:81-86`), which returns a new login token. A key that could call it would escape its own expiry.
- **Code expects a signed-in user.** Handlers pass `req.token.user` on as the actor, and the audit log and rows such as `PaymentRequest.createdBy` point to a user (`entity/audit/audit-log-entry.ts:211`; `entity/payment-request/payment-request.ts:143`). Each key therefore has an account of its own, of the existing type `INTEGRATION` (`D1`).

## 1. User Stories (Parity Checklist)

- [x] An admin sees every key with its first characters, scopes, creator, expiry date and last use (`S1: the list shows who made a key and whether it is still used`)
- [x] An admin creates a key with chosen scopes and sees its secret once (`S2: a new key works with exactly the scopes it was given`)
- [x] An admin changes the scopes of a key and the change applies at once (`S3: changing the scopes of a key applies to its next request`)
- [x] An admin revokes a key and it stops working at once (`S4: a revoked key stops working at once`)
- [x] An admin sees clearly that a key stopped working because it expired, and can make it work again (`S5: an expired key stays visible until it is rolled or revoked`)
- [x] An admin cannot give a key more access than they have themselves (`S6: an admin cannot give a key access they do not have`)
- [x] A key can never create more access, for itself or for others (`S7: a key can never hand out access`)
- [x] A key keeps working when the person who created it leaves (`S8: a key does not depend on the person who created it`)
- [x] The audit log names the key that made a change (`S9: the audit log names the key behind a change`)
- [x] Someone without the permission does not see the page (`S10: only permitted people see the API keys`)
- [x] A failed or outdated change never loses input or overwrites someone else's change (`S11: a failed or outdated change is not applied silently`)
- [x] An admin rolls a key: the old secret stops and the new one has the same scopes (`S12: rolling a key replaces its secret at once`)
- [x] A key records sales at a till where it is a cashier (`S13: a key sells only where it is a cashier`)

## 2. Auth Surface & Account-State Eligibility

This table is about the admin who uses the page. Section 2a is about requests made with a key.

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`all`, full token) under `/backoffice/api-keys`. | `index.ts` (`registerRoutes`, after `TokenMiddleware`) |
| **RBAC permissions** | New resource `ApiKey` with `get`, `create`, `update` and `delete`, relation `all`, no named fields. Page and entry: `get:all:ApiKey:*`. Each button needs its own action; rolling needs `update` and every scope of the key. `Super admin` gets the grants through the vocabulary. No other role gets them by default. | `rbac/permission-vocabulary.ts`; `rbac/default-roles.ts:52-60,214-216` |
| **Allowed `UserType`s** | Any backoffice session with the grant. | `packages/api/src/backoffice-access.ts` |
| **`active: false` behavior** | **Actor:** allowed, except an inactive `LOCAL_ADMIN` (`401`). **Creator of a key:** no effect on the key (`S8`). | `middleware/token-middleware.ts:96-101` |
| **`acceptedToS: NOT_ACCEPTED`** | **Actor:** `403`; the shell sends them to `/backoffice/tos`. | `middleware/restriction-middleware.ts` |
| **`deleted: true` behavior** | **Actor:** `401`. **Creator of a key:** no effect on the key. | `middleware/token-middleware.ts:155-169` |
| **Maintenance mode (`503`)** | Not exempt; `overrideMaintenance` sessions keep working. | `middleware/restriction-middleware.ts` |
| **Client-enforced-only rules** | None. The server refuses everything the page does not offer. | Section 6 |

### 2a. What a key can and cannot do

| Rule | Why |
|---|---|
| It is sent as `Authorization: Bearer <secret>` on every request. There is no login step, no login token and no `Set-Authorization` header. | Revoking, rolling, expiry and scope changes then apply to the next request, and "last used" is real. |
| It may call an endpoint only when its scopes satisfy that endpoint's normal permission check, including the field list. | One permission system for people and keys (`rbac/role-manager.ts:73`). |
| It is refused with `403 API_KEY_FORBIDDEN` on everything under `/v1/authentication` that needs a token, and on `/v1/api-keys`. | Those endpoints hand out login tokens or keys, most of them without a permission check. |
| It cannot open a WebSocket room that needs a sign-in. | Rooms accept login tokens only (`service/websocket-service.ts:380`). |
| During maintenance it gets `503`, unless it has "Override · Maintenance". | The same rule as for people (`middleware/restriction-middleware.ts:127`). "Update · Maintenance" is enough to switch maintenance on and off again, because that endpoint stays available (`controller/server-settings-controller.ts:69-75`). |
| An unknown, revoked or replaced secret gets `401 INVALID_TOKEN`. An expired key gets `401 API_KEY_EXPIRED`. | Only someone with the right secret learns that it expired. |
| It can approve and deny payout requests, but not cancel them or create one that closes the account. | Only the requester can do that (`controller/payout-request-controller.ts:324-329`; `service/payout-request-service.ts:204-206`). |
| It does not have to accept the terms of service. | It is not a person. |
| It works only while its account is active. Closing the account in Users revokes the key, and revoking the key closes the account. | Otherwise a closed integration would keep its access. |
| It records a sale only at a staffed till (`useAuthentication` off) where its account has a cashier role, and only with itself as `createdBy`. Nobody but a local admin can record a sale in its name. | The scope alone would let it charge everyone everywhere. At a self-service till buyers sign in themselves (`N7`). |
| Roles given to its account make it a cashier, but never add to its scopes. | The page has to show everything a key can do. |
| Endpoints about "my own" data answer about the key itself. `GET /balances` answers with its own balance, which is always zero; `GET /balances/all` gives everyone's. | An `all` permission also satisfies an `own` check (`rbac/role-manager.ts:88-94`; `controller/balance-controller.ts:102`). |

`GET /server-settings/wrapped-enabled` checks no permission (`controller/server-settings-controller.ts:77-81`), so every key can read that one setting. That is harmless.

**Scopes a key can have.** Every action in the permission vocabulary, with relation `all`, except the ones below. The server neither offers nor accepts those (`400 SCOPE_NOT_ALLOWED`).

| Not for a key | Reason |
|---|---|
| Everything on `ApiKey`; `create`, `update` and `delete` on `Role`; `create` and `delete` on `Permission` and `Roles`; `update` and `delete` on `Authenticator`; `create`, `update`, `delete` and `authenticate` on `User`; `create`, `update` and `delete` on `PointOfSale` | They change who has access (`N2`). `delete` on `User` also reopens accounts (`controller/user-controller.ts`, `/reopen`). |
| `create` on `TerminalPayment` | A card payment belongs to the till it is made at, and the permission would let a key start an existing payment on a card reader (`service/terminal-payment-service.ts:204-215`). |
| `create` on `StripeDeposit`; `acceptToS` on `User` | They only do something for the caller's own account (`controller/stripe-controller.ts:151`). |
| Everything on `SimpleFile` | Its endpoints exist only in development. |

Reading accounts, roles, sign-in methods and tills is allowed. So are background tasks: the API shows no content of a task (`service/task-service.ts:42-59`), and a retry sends the same message to the same person. Retrying also needs "Get · Task" (`controller/task-controller.ts`). `Get · User` always includes `id`, `firstName` and `lastName`, because the user lists need all three (`controller/user-controller.ts:154-156`). Whether it includes `email` is a choice.

## 3. Scope & Non-Goals

- **In scope:** the page with its list; creating a key; showing the secret once; changing the name, expiry date and scopes; rolling; revoking; keys as actor in the audit log and as creator elsewhere; removing the key buttons from the account page (`N3`).
- **Out of scope:**
  - **A period in which the old and the new secret both work.** Rolling replaces the secret at once. To switch without downtime, create a second key, move the system over and revoke the first.
  - An email before a key expires, a request history per key, limits per key and IP allowlists.
  - Keys for members in the wallet.

## 4. Layout, Navigation & Copy

Sidebar entry `"API keys"` / `"API-sleutels"` under People & Access, order 3. Follows `docs/design/DESIGN.md`. Everything happens on one page, with dialogs.

### 4a. List (`/backoffice/api-keys`)

- **Heading** "API keys". Header button "New API key" with `create:all:ApiKey`.
- **`TableCard`** with every key, sorted by name. The endpoint is not paginated, like the roles list; there will be tens of keys at most.

| Column | Content |
|---|---|
| Name | The name of the key. |
| Key | The first characters, such as `sudosos_a1B2c3…`, to recognise a key in the settings of a system. |
| Scopes | The first two scopes in words, then the number left out, such as "+3". |
| Created | Date and the name of the creator, linked to `/backoffice/users/$userId` when `canOpenUsers`. |
| Last used | Date and time, or "Never used". Accurate to one minute. |
| Expires | Date, or "Never". |
| Status | "Active", "Expires soon" from 30 days before, "Expired", or "Account inactive" when someone made the account of the key inactive in Users. |
| Actions | A menu with "Edit" and "Roll" with `update:all:ApiKey`, and "Revoke" with `delete:all:ApiKey`. The name opens the same dialog as "Edit". |

- A session with only the read grant, and an expired key, get "View" instead of "Edit": the same dialog, read-only, with every scope.
- Revoked keys are not in the list. The audit log keeps their history. Expired keys stay until someone rolls or revokes them (`N4`).
- **An expired key must be impossible to miss.** Its badge is red with an icon, its date reads "Expired on {date}", and the rest of the row is muted. While there are expired keys, an `Alert` above the table says "{count} keys have expired. Systems that use them have no access.", or "1 key has expired. Systems that use it have no access."
- "Roll" is disabled with "You can only roll a key when you have all its permissions yourself." when that applies.
- **States:** loading rows of the same height; failed with "Try again"; empty "There are no API keys yet." with "New API key".
- When the table gets narrower, Created disappears first, then Key and Last used, Expires and Scopes. Name, Status and the actions stay. The dialog has the rest.

### 4b. New API key dialog

- **Name**, required, 1 to 64 characters, unique among the keys in the list. Help: "Name the system that uses this key, for example Narrowcasting."
- **Expires**, choices "3 months", "6 months", "1 year", "Other date" and "Never". "1 year" is preselected (`D5`). The key works up to and including that day, Dutch time.
- **Scopes** (section 4c), at least one.
- Buttons "Cancel" and "Create key".

**After creating**, the dialog changes to "Your new API key": the full secret in a read-only field with "Copy", and the text "Copy the key now. You cannot see it again." It closes only with "Done", not with Escape or a click outside, because the secret would be lost. If copying fails, the field is selected so the admin can copy it by hand.

### 4c. Scope picker

- Follows Access control: grouped by resource, with the same names for resources and actions. Instead of adding permissions one by one, each resource has a checkbox per action it offers: "Get", "Create", "Update", "Delete", and for a few "Notify", "Cancel", "Retry" or "Override". There is no scope choice ("Their own", "Everyone's"): one line above the list says "A key always works on everyone's data."
- "Get · UserDataExport" has the help "Someone's complete personal data, including their email address." "Create · WriteOff" and "Update · PayoutRequest" have the help "Can close accounts." "Create · PayoutRequest" has "Makes the account inactive until the request is decided." "Create · Transaction" has "Only works at staffed tills where the account of the key has a cashier role."
- A "Filter scopes" field and a line with the number chosen.
- Checking "Get" for `User` shows one more checkbox, off by default: "Including email addresses". It appears because the server lists `email` under `optionalAttributes` (section 6a). Help: "Names, member numbers and other account details are always included."
- Only scopes the server offers and the admin holds can be checked (`S6`). When the key already has a scope the admin lacks, it is shown checked with "You do not have this permission yourself". It can be unchecked, but not checked again after saving.
- Nothing is preselected.

### 4d. Edit dialog

- Name, expiry date and scopes, prefilled. The first characters, the creator and the creation date are shown as text.
- An expired key can be viewed, rolled and revoked, not edited: changing the date would bring back a secret that was already dead. The server refuses it too.
- Only what changed is sent. "Save changes" is disabled until something changed.
- Status after saving: "Saved. This applies right away." When an answer got lost but the key now has exactly the values that were sent, that counts as saved.

### 4e. Roll

- Dialog "Roll {name}?": "The current key stops working right away. Systems that use it have no access until they get the new key." The last use is shown when the key was used in the last 7 days.
- **Expires**, as in 4b, starting with the current choice. For an expired key it starts with "1 year".
- Buttons "Cancel" and "Roll key". Then the same secret step as after creating.
- The name, scopes, creator and creation date stay. "Last used" becomes "Never used", so the admin can see when the system starts using the new key.

### 4f. Revoke

`ConfirmDialog`: "Revoke {name}? Systems that use this key lose access right away. This cannot be undone." When the key was used in the last 7 days, add "It was last used on {date}." Buttons "Cancel" and "Revoke key".

### 4g. Errors

| Code | Copy |
|---|---|
| `409 DUPLICATE_API_KEY_NAME` | On the name field: "Another key already has this name." |
| `403 SCOPE_ESCALATION` | "You can only give a key permissions you have yourself." When rolling: "You can only roll a key when you have all its permissions yourself." |
| `409 API_KEY_CHANGED` | "Someone else changed this key. Check the current values and save again." The dialog loads them. When rolling: "This key was changed in the meantime. Check it and roll again." |
| `409 API_KEY_EXPIRED` | "This key has expired. Roll it to use it again." The list reloads. |
| `404 API_KEY_NOT_FOUND` | "This key was already revoked." The list reloads. |
| Anything else | "That did not save. Check your connection and try again." The dialog keeps what was entered. |

`INVALID_API_KEY_NAME`, `INVALID_EXPIRY` and `SCOPE_NOT_ALLOWED` cannot be reached from the page; they show the last line. When creating fails on the connection, the key may exist without anyone having its secret. The list therefore reloads after every failed create, so the admin sees it and can roll or revoke it. When rolling fails on the connection, the old secret may already be dead. The dialog then says "We could not confirm the new key. Roll it again to get a working one." After every failed save or roll the dialog first loads the key again and uses its new `revision`, because the server may have finished the first try. The button stays disabled until that worked.

## 5. Acceptance Scenarios

One Playwright test per scenario in `e2e/specs/backoffice/api-keys.spec.ts`, named `<ID>: <title>`, under `pnpm verify`. Unless stated otherwise the admin is Sam, a `LOCAL_ADMIN`. "Calls with the key" are real HTTP requests to the backend with the secret as bearer token.

### S1: The list shows who made a key and whether it is still used
- **Precondition (Scenario CLI):** "Narrowcasting", created by Anna, used yesterday, never expires. "Old export", created by Sam, never used, expires in 10 days.
- **Action:** Sam opens "API keys" from People & Access.
- **Visible outcome:** Both keys with their first characters, scopes, creator, creation date, last use and expiry date. "Narrowcasting" expires "Never" and is "Active". "Old export" says "Never used" and "Expires soon". No full key is shown anywhere.
- **Backend side effect:** None. `GET /api-keys` contains neither a secret nor a hash.

### S2: A new key works with exactly the scopes it was given
- **Action:** Sam creates "Member lookup" with "Get · User", without email addresses. He copies the secret, tries Escape, and closes with "Done". A script then calls SudoSOS with the key.
- **Visible outcome:** Escape does not close the dialog. After "Done" only its first characters are left, also after a reload. The list shows the key with Sam as creator and "Never used", and after the script ran and a reload, with a time.
- **Backend side effect:** With the key, `GET /users` answers `200` without email addresses, and `GET /invoices` answers `403`. No response carries `Set-Authorization`. The database holds a hash, not the secret.

### S3: Changing the scopes of a key applies to its next request
- **Precondition (Scenario CLI):** "Reporting" with "Get · Invoice".
- **Action:** Sam adds "Get · Transfer" and removes "Get · Invoice".
- **Visible outcome:** "Saved. This applies right away." The row shows the new scope. The secret is not shown and did not change.
- **Backend side effect:** The same secret first gets `200` on `GET /invoices` and `403` on `GET /transfers`; afterwards the other way around. One `api_key.update` audit entry with the scopes before and after.

### S4: A revoked key stops working at once
- **Precondition (Scenario CLI):** "Narrowcasting", used today.
- **Action:** Sam chooses "Revoke", cancels, chooses it again and confirms.
- **Visible outcome:** The dialog says when the key was last used. Cancelling changes nothing. After confirming the row is gone. Sam can create a new key named "Narrowcasting".
- **Backend side effect:** The secret works until the confirm and gets `401 INVALID_TOKEN` right after it. An `api_key.delete` audit entry exists.

### S5: An expired key stays visible until it is rolled or revoked
- **Why:** when a system stops working, the page has to answer why.
- **Precondition (Scenario CLI):** "Old export" and "Test script", both expired yesterday.
- **Action:** A script calls with "Old export". Sam opens the page, rolls "Old export" with "Never", and revokes "Test script".
- **Visible outcome:** The notice above the table says that 2 keys have expired. Both rows have the red badge "Expired" and "Expired on" with the date, and no "Edit". After rolling, "Old export" is "Active". After revoking, the notice and "Test script" are gone.
- **Backend side effect:** The call gets `401 API_KEY_EXPIRED` and does not change "last used". A direct `PATCH` on an expired key answers `409 API_KEY_EXPIRED`. After rolling, the old secret gets `401 INVALID_TOKEN` and the new one works.

### S6: An admin cannot give a key access they do not have
- **Actor:** Bea, a `MEMBER` with a custom role: all four `ApiKey` permissions, `get:all:Invoice` and `get:all:User` on `id`, `firstName` and `lastName`.
- **Precondition (Scenario CLI):** "Finance export" with "Get · Invoice" and "Get · Transfer".
- **Action:** Bea creates a key, then tries to roll "Finance export". She opens it, renames it, unchecks "Get · Transfer" and saves.
- **Visible outcome:** For the new key she can choose "Get · Invoice" and "Get · User" without email. On "Finance export", "Get · Transfer" says that she does not have this permission herself. She can remove it but not put it back. "Roll" is disabled until it is gone, because she would get a secret with more access than she has.
- **Backend side effect:** Before her change, a direct roll answers `403 SCOPE_ESCALATION` and the old secret keeps working. Both saves succeed. A direct `PATCH` that adds "Get · Transfer" again answers `403 SCOPE_ESCALATION` and changes nothing.

### S7: A key can never hand out access
- **Why:** otherwise a leaked key could outlive its own revocation.
- **Precondition (Scenario CLI):** a key with every scope the server offers.
- **Action:** Sam opens the scope picker. A script tries to get around the limits with the key, with requests that are valid apart from the permission.
- **Visible outcome:** The picker offers only the scopes of section 2a.
- **Backend side effect:** With the key, `GET /authentication/refresh-token`, the same address with other capitals, and `GET` and `POST /api-keys` answer `403 API_KEY_FORBIDDEN`. Creating a user, changing a role, setting a PIN and changing who may sell at a till answer `403`. As Sam, `POST /api-keys` with "Create · User" answers `400 SCOPE_NOT_ALLOWED`.

### S8: A key does not depend on the person who created it
- **Precondition (Scenario CLI):** "Reporting" with "Get · Transfer", created by Anna, a member with a custom admin role.
- **Action:** Sam takes the role away from Anna and closes her account. A script calls with the key. Sam opens the page.
- **Visible outcome:** The key is "Active", with the same scopes and Anna as creator.
- **Backend side effect:** `GET /transfers` answers `200` before and after.

### S9: The audit log names the key behind a change
- **Precondition (Scenario CLI):** "Webshop sync" with "Get · Product", "Update · Product" and "Create · PaymentRequest", and a product "Cola" of €1.00.
- **Action:** A script reads the product, sends a `PATCH` with the same values and a price of €1.20, and creates a payment request of €5.00 for Anna. Sam opens the audit log and then the payment request.
- **Visible outcome:** The entry names "Webshop sync" with the badge "Integration" and shows `€1.00 → €1.20`. The payment request names it as creator. After the key is revoked, both still name it.
- **Backend side effect:** One `product.update` and one `payment_request.create` entry whose actor is the account of the key. No balance changed. After revoking, `GET /users/:id` shows the account as a deleted `INTEGRATION`.

### S10: Only permitted people see the API keys
- **Actor:** (a) a member with only `get:all:ApiKey`; (b) a committee member with only the `Seller` role.
- **Action:** Each opens the backoffice and then `/backoffice/api-keys`.
- **Visible outcome:** (a) sees the list and every scope, without buttons to create, edit, roll or revoke. (b) has no sidebar entry and gets the shell's not-found content.
- **Backend side effect:** The page causes no `403`. With (b)'s token `GET /api-keys` answers `403`.

### S11: A failed or outdated change is not applied silently
- **Precondition (Scenario CLI):** "Reporting" with "Get · Invoice". Sam and Nora, another `LOCAL_ADMIN`, both have its edit dialog open.
- **Action:** Nora removes "Get · Invoice", adds "Get · Transfer" and saves. Sam, who still sees the old scopes, adds "Get · Balance" and saves. Later Sam creates a key while the server answers `500` once, and tries again.
- **Visible outcome:** Sam sees that someone else changed the key, with the current scopes, and "Get · Invoice" does not come back. The failed create keeps everything he entered, and the second try works.
- **Backend side effect:** Sam's first save answers `409 API_KEY_CHANGED`. A script that keeps using "Reporting" in the meantime does not cause this error.

### S12: Rolling a key replaces its secret at once
- **Precondition (Scenario CLI):** "Narrowcasting" with "Get · Banner", used today, never expires.
- **Action:** Sam chooses "Roll", cancels, chooses it again and confirms. He copies the new secret and closes with "Done". A script then calls with the new secret.
- **Visible outcome:** The dialog warns that systems lose access until they get the new key. Cancelling changes nothing. Afterwards the row has other first characters, the same scopes, creator and creation date, and "Never used". After the script ran and a reload it shows a time.
- **Backend side effect:** The old secret works until the confirm and gets `401 INVALID_TOKEN` right after it. The new one gets `200` on `GET /banners` and `403` on `GET /invoices`. One `api_key.roll` audit entry exists, without the secret.
- **Lost response:** Sam rolls again, and the connection fails after the server finished. The dialog says that it could not confirm the new key. His next try works.

### S13: A key sells only where it is a cashier
- **Precondition (Scenario CLI):** Anna has a balance of €10.00. The till "Webshop" is staffed and "Fridge" is self-service. Both sell "Cola" for €1.00 and have the cashier role "Webshop cashier".
- **Action:** Sam creates the key "Webshop" with "Create · Transaction". A script sells Anna a Cola with it, before and after Sam gives the account of the key the cashier role. The script then tries to sell in the name of Sam, and at "Fridge". Sam makes the account inactive.
- **Visible outcome:** The scope says that the account needs a cashier role. At the end the key has the status "Account inactive".
- **Backend side effect:** The first sale answers `403 NOT_POS_CASHIER`. The second answers `201` with "Webshop" as `createdBy`, and Anna has €9.00 left. Selling in the name of Sam answers `403`, and at "Fridge" `403 POS_REQUIRES_AUTHENTICATION`. With the account inactive the key gets `401`.

Proof screenshots at `1280x800`: S1 (light and dark), the create dialog with chosen scopes, the secret step, S5 with expired keys, S6 and the roll dialog; S1 at `768x900` and `390x844`.

## 6. API & Data Contract

### 6a. Endpoints (`BE-api-keys`, on `develop`)

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /v1/api-keys` | `get:all:ApiKey:*` | Every key that is not revoked, expired ones included. |
| `GET /v1/api-keys/scopes` | `get:all:ApiKey:*` | The scopes a key may have (section 2a), as `{ entity, action, attributes, optionalAttributes }[]`. |
| `POST /v1/api-keys` | `create:all:ApiKey:*` | `{ name, expiresOn?, scopes }`. `201` with the key and its `secret`. |
| `PATCH /v1/api-keys/:id` | `update:all:ApiKey:*` | `{ revision, name?, expiresOn?, scopes? }`. `scopes` replaces the whole list. |
| `POST /v1/api-keys/:id/roll` | `update:all:ApiKey:*` | `{ revision, expiresOn? }`. `200` with the key and its new `secret`. Also for an expired key. |
| `DELETE /v1/api-keys/:id` | `delete:all:ApiKey:*` | Revokes, which deletes the key. `204`. |

`ApiKeyResponse`: `id`, `name`, `prefix` (the first characters), `createdBy` (id and names), `createdAt`, `active` (whether its account is active), `expiresOn` (a day, nullable), `expired` (decided by the server), `lastUsedAt` (nullable), `revision`, and `scopes` as `{ entity, action, attributes }[]`. A scope has no relation, because it is always `all`.

**Server rules:**

- **Escalation.** The same check as for roles (`RBACService.permissionsBeyond`, `service/rbac-service.ts:440`). Creating and rolling check every scope of the key; `PATCH` checks the scopes it adds (a new pair, or more fields). Removing scopes, renaming and changing the date need no more than `update:all:ApiKey`.
- **Allowed scopes.** The same shape checks as for roles (`service/rbac-service.ts:320`), then the exceptions of section 2a. A test fails when a vocabulary entry is neither offered nor excluded on purpose, so a new permission never becomes available to keys by accident. For `User`, `attributes` is exactly `id`, `firstName` and `lastName`, with or without `email`. It is never `["*"]`, which would also open someone's settings and terms history (`controller/user-controller.ts:319-323,483-485`).
- **Fields of a scope.** A scope always needs every field in `attributes`; fields in `optionalAttributes` can be added. For `User` these are `id`, `firstName` and `lastName`, with `email` as the optional one. Every other scope has only `*`.
- **Expired keys** can be rolled and revoked. `PATCH` answers `409 API_KEY_EXPIRED`.
- **Locking.** `PATCH`, roll and `DELETE` lock the row of the key as the first statement of their transaction, like role changes do (`service/rbac-service.ts:246-269`). Only then do they check that it is not revoked, its expiry, its `revision`, and the caller's permissions against the current scopes. Otherwise someone could roll a key while another admin adds a scope, and get a secret with access they do not have.
- **Rolling** replaces the hash and prefix and clears `lastUsedAt`, in one transaction. The creator does not change; the audit log records who rolled.
- **`expiresOn`** is a day or `null` for never. The key works until the end of that day in `Europe/Amsterdam`. The day may not be in the past. When it is left out, a new key never expires, and a changed or rolled key keeps its date. Rolling an expired key without a new date therefore answers `400 INVALID_EXPIRY`. The page always sends it when creating and rolling.
- **`revision`** goes up on every `PATCH` and roll, and an old one answers `409 API_KEY_CHANGED`. It cannot be the `version` column: TypeORM raises that on every update, so recording "last used" would cause false conflicts (`entity/base-entity-without-id.ts:43`).
- **Audit.** `api_key.create`, `api_key.update`, `api_key.roll` and `api_key.delete` on a new `AuditEntityType` `ApiKey`, written in the same transaction, never with the secret or hash.

### 6b. Backend design (proposed; the pull request may differ as long as 2a and 6a hold)

- **Secret:** `sudosos_` plus 32 random bytes in base64url. The prefix tells it apart from a login token and lets secret scanners find leaks. Stored as SHA-256 with a unique index, next to the prefix and the first 6 random characters for display. Bcrypt is for guessable passwords; at 12 rounds (`config.ts:216`) it would slow every request down, and it cannot be looked up.
- **`TokenMiddleware`** (`middleware/token-middleware.ts:126`) recognises the prefix, finds the key, refuses revoked and expired ones, and fills `req.token`: the key's account as `user`, its private role, no organs, `acceptedToS: NOT_REQUIRED`, `overrideMaintenance` from its scopes, read on every request, and no `posId`. It skips the sliding refresh. A login token must never be accepted as a key or the other way around.
- **`403 API_KEY_FORBIDDEN`** comes from middleware mounted on the two paths, not from comparing `req.path`: Express matches paths regardless of capitals, so a text comparison would let `/v1/Authentication/refresh-token` through.
- **Account:** each key has its own account of type `INTEGRATION` with `tosRequired: false`, the same id and the same name. It is an ordinary account: in the Users list, in lookups and as `createdBy`.
  - `403 API_KEY_FORBIDDEN` depends on how the request was made (`req.token.apiKey`), not on the type of the account, because an integration from AD can sign in.
  - `PATCH /users/:id` refuses another name with `409 API_KEY_ACCOUNT_NAME`, because names are unique among keys.
  - An integration is not listed as a cashier that someone else can choose (`PointOfSaleService.getPointOfSaleAssociates`).
  - The export of a person lists the keys they created that are not revoked.

  Revoking deletes the key and its private role and closes the account with `UserService.closeUser`. Its name is free again and no hash is left behind. The closed account stays, and with the audit log it keeps naming the key. Reopening it does not bring the key back.
- **Scopes:** one private role per key, with ordinary `Permission` rows. `RoleManager.can` takes role names and reads the rows on every check (`rbac/role-manager.ts:73-97`), so none of the permission checks change and an edit works at once.
  - It needs a marker of its own. `DefaultRoles.synchronize` deletes unknown `systemDefault` roles (`rbac/default-roles.ts:318-320`), and an ordinary role can be edited by id.
  - The marker keeps it out of `RBACService.getRoles` and `findCustomRole` (list, edit, assign), `rolesMustExist` (cashier roles) and the LDAP role sync.
  - Its name has a reserved prefix that `validateRoleName` refuses, and never contains the name of the key, because permission checks match on role name.
- **Last used:** written at most once a minute per key, with one conditional update that also checks the hash, so a late request with the old secret does not mark a rolled key as used. A failed write is logged and does not fail the request.
- **Responses:** `type` on `BaseUserResponse` (`UserService.asBaseUserResponse`), so that a `createdBy` or an actor in the audit log that is an integration can be told apart from a person. The key uses the id of its account as its own id, and renaming a key renames the account in the same transaction.

### 6c. Frontend (`next`)

- **`packages/api/src/domains/api-keys.ts`:** `useApiKeys`, `useApiKeyScopes`, `useCreateApiKey`, `useUpdateApiKey`, `useRollApiKey`, `useRevokeApiKey`. `staleTime: 0`, because the page answers a security question. Every mutation invalidates the list and the audit log, also after an error. No mutation is retried. The create and roll mutations use `gcTime: 0` and are reset on "Done", so the secret does not stay in the cache.
- **`packages/api/src/backoffice-access.ts`:** `canOpenApiKeys` (`get:all:ApiKey:*`), added to `canOpenBackoffice`, with the row in `specs/backoffice/shell.md` section 3. `isBackofficeSession` does not change.
- **Feature module:** `apps/backoffice/src/features/api-keys/`, shaped like `features/access-control/routes.tsx`, nav item `id: 'api-keys'`, `domain: 'people'`, `order: 3`. Access control already uses the `KeyRound` icon, so this entry uses `Webhook`.
- **Shared code:** the known actions and their order move from `features/access-control/hooks/permission-rows.pure.ts` to `apps/backoffice/src/lib/`, because features may not import each other.
- **Other pages:** the audit log gets labels for the four actions and the new kind, and the "Integration" badge for the actor, which links to its account like any other actor. The account page says that the account belongs to another system.
- **Forms:** `react-hook-form` with zod. Pure and unit-tested: scope choices from the offered scopes and `can()`, the changes to send, the summary in the list, and the expiry states around midnight Dutch time.
- **Client state:** none beyond the open dialog. The secret lives in component state only: never in the URL, storage or a log.
- **New `@sudosos/ui` primitives:** none. `DialogContent` has to allow blocking Escape and outside clicks, which dialogs already do while a request runs.
- **Scenario CLI (`backend/cli/scenario/backoffice-api-keys.ts`):** `arrange-api-key --name --created-by-email (--scope action:entity:fields… | --all-scopes) [--expires-in-days n] [--last-used-days-ago n]`, which prints the secret; a negative number of days makes an expired key, and without it the key never expires. `inspect-api-key --name` prints the record without the hash.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on the first draft, and a second one on the wider scopes and rolling (2026-12-26); findings folded in.
- [x] `N1`-`N6` answered by a maintainer (2026-12-26).
- [ ] `BE-api-keys` merged on `develop`, synced to `next`, `@sudosos/api` regenerated.
- [x] Backend docs describe keys and the scopes they can have (`backend/docs/content/general/3-system-architecture.md`), including an example request for people who build an integration.
- [x] Playwright specs cover `S1`-`S12` with ARIA handles under `NODE_ENV=test`.
- [x] Unit tests cover every `*.pure.ts` and the domain wrapper, including that the secret is gone from the cache after "Done".
- [x] The list has loading, empty, failed and loaded stories, with the same-size test. The scope picker has a story and an a11y test.
- [x] `backoffice/users` is updated for `N3`: key buttons, copy, `S8` there and its `N5`.
- [ ] `pnpm check` and `pnpm verify backoffice/api-keys` pass, with proof in `e2e/proof/`.
- [ ] Project #14 Draft card moved to `In Review`.

## 8. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Must every key expire, and can the date change? | Every key expires within 1 year, and the date is fixed. | No. The date is optional (#877), and it can change when editing or rolling a key (2026-12-26). |
| `N2` | Which scopes may a key have? Some permissions give access that outlives the key, such as creating a `LOCAL_ADMIN` (`service/user-service.ts:407-455`). Others move money or close accounts. | All RBAC permissions, including the ones for money, except those that give access: changing accounts, sign-in methods, roles, tills or API keys. | Yes, as proposed (2026-12-26). |
| `N3` | What happens to today's account keys? They bypass scopes. But tills in use still pair with one in their URL until each is paired by phone ([till-pairing.md](../pos/till-pairing.md) `N5`), and other systems may use one. | Remove the buttons from the account page with this slice, and the endpoints and `KeyAuthenticator` once all tills are paired by phone and other systems have a new key (`BE-remove-account-keys`). | Yes, as proposed (2026-12-26). Still needed before the endpoints go: a list of systems that use an account key. |
| `N4` | An expired key is not active, but it is the first thing to look for when a system stops working. | Keep expired keys in the list until someone revokes them. | Yes, and make it clear that they expired (2026-12-26). |
| `N5` | Should a key change when the person who created it loses permissions or leaves (`service/rbac-service.ts:440`)? | No. | No: the permissions of a key are not linked to who created it (#877). |
| `N6` | Does the old secret stop at once when a key is rolled, or do both work for a while? | At once. Someone who cannot have downtime makes a second key. | Yes, as proposed (2026-12-26). |
| `N7` | May an integration sell at tills where buyers sign in themselves (`useAuthentication`)? It could then charge members who never signed in there. | No. | No (2026-12-30). |
| `N8` | Can one integration have several keys? That would allow a replacement without downtime, and a key for integrations from AD. | One key per integration. | One each (2026-12-30). |

### Decisions taken without a question (review in the PR)

- **D1.** "Not linked to a user" is about people. A key is an `INTEGRATION` account, so it can be the actor of anything a user can be, such as a sale. This was first a hidden account of its own type; the maintainer changed that on 2026-12-30.
- **D2.** The secret is sent directly instead of exchanged for a login token, so that revoking and "last used" mean what they say.
- **D3.** Managing keys is its own permission instead of part of `Role` or `Authenticator`, so it can be given separately. It is powerful, but an admin can never add a scope they do not hold.
- **D4.** Card payments at a terminal, topping up and accepting the terms are left out besides the exceptions of `N2`. They belong to someone who is signed in, and almost all of them would fail or do nothing for a key.
- **D5.** "1 year" is preselected, because a key without an expiry date is easily forgotten. "Never" is one click away.

## 9. Backend Work (Perfect-World Policy)

| ID | Tier | Work & evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-api-keys` | Blocker | There is no key that is independent of an account. `KeyAuthenticator` holds one hash per user, without name, expiry date, last use or scopes (`entity/authenticator/key-authenticator.ts`; `controller/user-controller.ts:844-864`). | Build sections 2a, 6a and 6b on `develop` before Stage B. |
| `BE-user-search-email-leak` | Hardening | `GET /users?search=` also matches on `email` for callers who may not see it (`service/user-service.ts:298`). A key without email addresses, and today every till, can check whether an address belongs to someone. | Search on `email` only when the caller may read it. |
| `BE-remove-account-keys` | Hardening | Account keys give all rights of the account, and a login token made with one outlives its revocation (`controller/authentication-controller.ts:406-442`; `controller/user-controller.ts:844-896`). | Remove at the POS cutover (`N3`). The Playwright fixture that signs a till in with a key (`e2e/fixtures/scenario.ts:1850`) needs another way in first. |
