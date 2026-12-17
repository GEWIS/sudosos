# Slice Spec: `wallet/profile`

- **App:** `wallet` | **Domain:** Wallet | **Wave:** `1` | **Status:** `Stage B` (partially shipped)
- **Baseline:** `next` (`aca2842e`). Backend citations below are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/user-controller.ts` (`/users/:id`, `/authenticator/{pin,nfc,local}`, `/tos`, `/settings`), `controller/user-notification-preference-controller.ts`. Read-only context: `gewis/gewis.ts`, `gewis/service/gewisdb-sync-service.ts`, `service/sync/user/ldap-sync-service.ts`, `notifications/`, `service/user-expiry-service.ts`.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (Accounts and user types), `4-external-integrations.md` (GEWISDB, GEWIS Web, LDAP, Mail), module JSDoc in `entity/user/user.ts:21-66` and `entity/user-setting.ts:21-38`, Terms of Service `backend/static/terms-of-service/1.0.md` sections 2.2, 3.8 and 5.
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a separate critical pass with `docs/nuance-auditor-prompt.md` on 2026-12-17 that re-read every cited line. Its findings are folded into sections 2, 3, 5 and 8; the ones left open are listed in section 9.

> Quarantine: written from backend code, backend docs and `specs/` only. Nothing under legacy `frontend/` was opened.

## 0. Intent, name and approach

The page serves two groups differently.

- **GEWIS members (`MEMBER`), most users.** GEWIS syncs their details, so for them the page is mostly read-only. They come to set their till PIN, to see which details SudoSOS has, and to learn whom to ask when something is wrong. They can also unlink a lost card, choose email receipts and give or withdraw consent.
- **Local accounts (`LOCAL_USER`), rare externals.** For them this is the real account management page: password, email and PIN, plus everything a member has.

Every field says whether the user can change it, and if not, who can. The page works on a phone.

**Name.** The route, the menu item and the page title are all "Profile" (`apps/wallet/src/features/profile/routes.tsx`, `apps/wallet/src/layouts/WalletMenu.tsx`), and no account spec existed, so this slice is `wallet/profile`. Stage B renamed `features/account` to `features/profile`. Wrapped has its own feature flag and endpoints, so it is a separate slice (`wallet/wrapped`).

**What shipped.** `features/profile/views/ProfileView.tsx` reads `GET /users/:id` rather than the JWT claims. JWT claims are a snapshot from the last login or refresh (`specs/wallet/session.md` 1d.1), so a name the GEWISDB sync changed overnight would stay old until the next refresh. The page has every card from 5a except the email form, which waits for `BE-local-email-change` (S12). Two cards ship ahead of their backend work, by maintainer ruling on 2026-12-17: the password form asks no current password until `BE-credential-guards` adds the check (N4), and the consent switch ships before `BE-05` (#330) makes the same `PATCH` delete Wrapped.

**Approach.** Capability first, type second. Each control appears only when the session's permissions allow the exact attribute (`can(permissions, 'update', 'own', 'Authenticator', 'pin')` from `packages/api/src/rbac.ts`), **and** the user type says the field is not owned by another system. The type alone never grants a control. The second rule matters for admins: admins are GEWIS members with the `Super admin` role assigned (`rbac/default-roles.ts:206-261`), so `can()` is true for every attribute, but their names still come from GEWIS and are edited in the back office, not here.

## 1. User Stories (Parity Checklist)

- [x] A GEWIS member sees their name, email and member number and learns where to change them (`S1`).
- [x] A local account holder sees which details only the administration can change, including when the account expires (`S2`).
- [x] A member changes their till PIN; a PIN that is not four digits is refused before it is sent (`S3`, `S4`, `S14`).
- [x] A GEWIS member sees no sign-in section (`S6`).
- [x] A local account holder changes their password (`S5`). No current password is asked until `BE-credential-guards` adds the check.
- [x] A member chooses which optional emails they get and sees which emails are always sent (`S7`).
- [x] A member withdraws or gives consent for data processing (`S8`). That withdrawing deletes their Wrapped is proven once `BE-05` (#330) merges.
- [x] A member unlinks a lost NFC card (`S9`).
- [x] An inactive member and an invoice account see a profile that fits their account (`S10`, `S11`).
- [ ] A local account holder changes their email after it is validated server-side (`S12`). Waits for `BE-local-email-change`.
- [x] The page keeps its shape while loading, and the chosen colour theme sticks (`S13`, `S15`).

The shipped stories are proven by `e2e/specs/wallet/profile.spec.ts`. S12 has no test yet.

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (own), full wallet token. Route `/profile` in the authenticated tree. Both controllers mount after `TokenMiddleware`. | `index.ts:186-187`, `:294`, `:316` |
| **RBAC permissions** | Read: `get:own:User:*` (`GET /users/:id`, `GET /users/:id/tos`, `GET /users/:id/settings`), `get:own:UserNotificationPreference:*`. Write: `update:own:Authenticator:pin`, `update:own:Authenticator:nfcCode`, `update:own:Authenticator:password`, `update:own:User:email`, `update:own:User:extensiveDataProcessing`, `update:own:User:settings`, `update:own:UserNotificationPreference:*`, `delete:own:Authenticator:nfcCode`. `DELETE .../authenticator/nfc` used to check no attributes, which every token passed; `BE-rbac-empty-attributes` fixed that and granted members `delete:own:Authenticator:nfcCode`. Full grant matrix in section 3. | `rbac/default-roles.ts:60-167`; `controller/user-controller.ts:174-241`, `:408-418`; `controller/user-notification-preference-controller.ts:63-81`; `rbac/role-manager.ts:110-122` |
| **Allowed `UserType`s** | Everyone with the `User` role: `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`, `VOUCHER`, `ORGAN`. Sections shown per type in section 4. `INTEGRATION` and `POINT_OF_SALE` have no `User` role and never reach the wallet; `GET /users/:id` would answer 403. | `rbac/default-roles.ts:60-61`, `:172-173` |
| **`active: false` behavior** | Allowed. No handler in this slice checks `active`. The page explains what inactive means (S10). | `controller/user-controller.ts:554-575`, `:885-960`; `middleware/token-middleware.ts:119-131` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked by the session slice's pre-ToS gate; every route here keeps the default `acceptedTOS` restriction. | `middleware/restriction-middleware.ts:94-98`; `specs/wallet/session.md` 1c |
| **`deleted: true` behavior** | Cannot sign in. Every write here also loads the user with `deleted: false` and answers 404. | `middleware/token-middleware.ts:119-131`; `controller/user-controller.ts:561`, `:597`, `:741`, `:930` |
| **Maintenance mode (`503`)** | Blocked by the session slice unless the token has `overrideMaintenance`. | `middleware/restriction-middleware.ts:72-76` |
| **Client-enforced-only rules** | (1) A PIN is exactly four ASCII digits; the backend accepts `-123`, ` 123` and `0x1F` (`BE-pin-format`). (2) GEWIS-synced fields are never editable in the wallet, even when `can()` allows it. (3) Mandatory notification types never get a switch; the backend refuses toggling them with 400 since #331. (4) Withdrawing consent asks for confirmation, because it deletes Wrapped (after `BE-05`). (5) The wallet never sends a lesser token. Since #189 the backend refuses one on every write here except NFC link and unlink, which accept it for the own account. | `controller/request/validators/update-pin-request-spec.ts`; `gewis/service/gewisdb-sync-service.ts:104-116`; `notifications/notifier.ts:86-88`; `middleware/restriction-middleware.ts:89` |

## 3. What a user can change, and who else can

Every field the backend stores about a person, grouped by section. "Self" is the default role grant with `own` scope. "Others" lists default grants only: `Super admin` holds `admin` on `User` and `Authenticator` (`rbac/default-roles.ts:216`, `:241-245`). GEWIS roles such as BAC or board come from AD groups (`service/ad-service.ts:176`), and their permissions are set in the back office, so this spec cannot list them; the copy therefore names a contact, not a role.

### 3a. Identity

| Field (entity) | Self today | Others | Source of truth | Wallet shows | Evidence |
|---|---|---|---|---|---|
| `firstName`, `lastName` (`User`) | No. No default role grants them. | Admin, `PATCH /users/:id` | `MEMBER`: GEWISDB nightly sync and every GEWIS Web login overwrite them. Others: SudoSOS. LDAP-only members get AD `givenName`/`sn` once. | Read-only | `rbac/default-roles.ts:66-73`; `gewis/service/gewisdb-sync-service.ts:104-116`; `gewis/gewis.ts:100-102`; `gewis/helpers/gewis-helper.ts:30-37`; `service/authentication-service.ts:237-245` |
| `nickname` (`User`) | No. | Admin | SudoSOS only. Never synced, so an admin edit sticks. Visible to tills (`Point of Sale` reads it). | Read-only, row hidden when empty. Members do not set it themselves (N1). | `gewis/helpers/gewis-helper.ts:30-37`; `rbac/default-roles.ts:177`; `entity/user/user.ts:284-289` |
| `email` (`User`) | `LOCAL_USER` only: `update:own:User:email`. Not validated on update. | Admin | `MEMBER`: GEWISDB and GEWIS Web, as for names. Members created by LDAP login start with `''` until the sync fills it. Others: SudoSOS. | `MEMBER`: read-only. `LOCAL_USER`: editable after `BE-local-email-change` (S12). Empty: "No email address on file". | `rbac/default-roles.ts:113-115`; `controller/user-controller.ts:885-960`; `controller/request/validators/user-request-spec.ts:63-67` (create only); `service/authentication-service.ts:237-245` |
| `memberId` (`MemberUser`) | No. | Nobody via the API; set on first GEWIS login or by LDAP binding. | GEWIS member number, called the M-number (GEWIS Web `sub`, AD `employeeNumber`). The till's default PIN login uses it. | Read-only "Number", shown as `{memberId}` without prefix, `MEMBER` only (N7) | `entity/user/member-user.ts:30-48`; `gewis/gewis.ts:60-80`, `:135-141`; `controller/member-authentication-secure-controller.ts:71-77` |
| `id` (`User`) | n/a | n/a | SudoSOS. Called the external number or E-number, although it is SudoSOS's internal user id (N7). The till's PIN login takes it after switching input method. | Read-only "Number", shown as `E{id}`, everyone except `MEMBER`. Never shown to members (N7). | `controller/request/authentication-pin-request.ts:29-31` |
| `type` (`User`) | No. | Admin, `PATCH /users/:id/usertype` (`MEMBER` and `LOCAL_USER` only); GEWIS Web login converts `LOCAL_USER` to `MEMBER`. | SudoSOS | As a sentence, not an enum: "GEWIS member account" / "Local account" | `controller/user-controller.ts:419-425`, `:2052-2110`; `gewis/gewis.ts:105-108` |

### 3b. Account status

| Field | Self today | Others | Wallet shows | Evidence |
|---|---|---|---|---|
| `active` | No. | Admin; GEWISDB sync (re-activates, or closes an expired member when `allowGewisSyncDelete` is on); GEWIS Web login re-activates; the daily expiry job deactivates local accounts. | A notice only when `false` (S10) | `entity/user/user.ts:122-128`; `gewis/service/gewisdb-sync-service.ts:112`, `:126-164`; `gewis/gewis.ts:102`; `service/user-expiry-service.ts:44-71`; `cron.ts:126` |
| `expiryDate` | No. | Admin, at most 18 months ahead; only for `LOCAL_USER`/`LOCAL_ADMIN`. A mail goes out 30 days before. | "Account valid until March 3, 2027" for local accounts (S2) | `entity/user/user.ts:226-246`; `controller/user-controller.ts:908-925`, `:937-941`; `service/user-service.ts:378-382`; `service/user-expiry-service.ts:80-110` |
| `canGoIntoDebt` | No. | Admin; set `true` for members created by GEWIS login; cleared by `closeUser` and the LDAP sync for organs. | Read-only "Balance below €0.00: allowed / not allowed" | `entity/user/user.ts:171-177`; `gewis/gewis.ts:124`; `service/user-service.ts:437`; `service/sync/user/ldap-sync-service.ts:96`; ToS 3.2 |
| `ofAge` | No. | Admin; GEWISDB sync and GEWIS Web login (`is_18_plus`). LDAP-created members start `false`. | Read-only "Age check: 18 or older / not confirmed". The till refuses alcohol on `ofAge: false` (client-enforced, `BE-10`). | `gewis/helpers/gewis-helper.ts:36`; `service/authentication-service.ts:244`; `docs/backend-nuance-audit.md` section 3 |
| `deleted` | No (`DELETE /users/:id` refuses yourself and any non-zero balance). | Admin; GEWISDB sync; write-offs. | Never (a deleted user cannot sign in) | `controller/user-controller.ts:974-1003`; `service/user-service.ts:422-439` |
| `tosRequired`, ToS acceptances | Accept only through `/tos`. | Nobody edits acceptances. | "Terms of Service: version 1.0, accepted on September 2, 2026" with a link to `/terms`; hidden when `NOT_REQUIRED` | `controller/user-controller.ts:251-258`, `:1091-1121`; `controller/response/terms-of-service-response.ts:42-61` |
| Roles, organ memberships | No. | Admin (`/users/:id/roles`), LDAP group sync. | Not shown (N8) | `controller/user-controller.ts:268-289`; `service/ad-service.ts:176` |
| `currentFines`, `inactiveNotificationSend`, `lastSeen`, `expiryNotificationSent`, `productSelfService` | No. | Services only (fines, inactivity costs, refresh, expiry job); `productSelfService` is organs only. | Not shown; balance and fines belong to `wallet/balance-and-topup` and `wallet/activity` | `entity/user/user.ts:215-263`; `service/inactive-administrative-cost-service.ts:195`, `:336` |

### 3c. Credentials

| Credential | Self today | Others | Wallet | Evidence |
|---|---|---|---|---|
| PIN (`PinAuthenticator`, bcrypt hash) | `MEMBER`, `LOCAL_USER`, `VOUCHER`, `INVOICE` via `Buyer`: `PUT /users/:id/authenticator/pin` `{ pin }`. No current PIN asked. 204. | Admin | "Change PIN" (S3, S4). The `ChangedPin` mail exists but is never sent (`BE-pin-change-mail`). | `rbac/default-roles.ts:122-131`; `controller/user-controller.ts:174-182`, `:554-575`; `notifications/notification-registry.ts:42-46` |
| NFC card (`NfcAuthenticator`, plain UID, unique) | Link: `Buyer` grants `update:own:Authenticator:nfcCode` (`PUT .../nfc`, 400 on duplicate). Unlink: `Buyer` grants `delete:own:Authenticator:nfcCode` (`DELETE .../nfc`; fixed in `BE-rbac-empty-attributes`). 403 `No saved nfc` when none. | Admin | "Unlink card" only (S9): members may unlink their own card (N3). Linking needs the card's UID, which a browser cannot read reliably; it stays at the till. | `entity/authenticator/nfc-authenticator.ts`; `controller/user-controller.ts:183-196`, `:625-648`; `controller/request/validators/update-nfc-request-spec.ts`; `service/authentication-service.ts:288-308` |
| Local password (`LocalAuthenticator`) | `LOCAL_USER` via `Local User`: `PUT /users/:id/authenticator/local` `{ password }`, checked with `validator.isStrongPassword`. No current password asked. | Admin, on any type | "Change password" for local accounts with the grant (S5). It asks no current password until `BE-credential-guards` adds the check (N4). Members: "You sign in with your GEWIS account" (S6). | `rbac/default-roles.ts:106-116`; `controller/user-controller.ts:213-221`, `:733-756`; `controller/request/validators/update-local-request-spec.ts` |
| API key (`KeyAuthenticator`) | No (`update:*:Authenticator:key` is admin only). | Admin | Not shown | `controller/user-controller.ts:199-212`; `rbac/default-roles.ts:216` |
| EAN code (`EanAuthenticator`) | No endpoint sets it. | Nobody via the API | Not shown; vouchers only | `entity/authenticator/ean-authenticator.ts:27-39` |
| GEWIS account (`LDAPAuthenticator`, GEWIS Web) | No; managed by GEWIS. | GEWIS | Nothing; members know they sign in with GEWIS | `gewis/gewis.ts:60-80`; `service/sync/user/ldap-sync-service.ts:62-104` |
| Which of the above exist | Nothing reads it: `get:own:Authenticator:*` is granted, but no `GET` endpoint exists. | n/a | Blind actions with result messages until `BE-authenticator-status` | `rbac/default-roles.ts:77-79`; `controller/user-controller.ts:174-221` |

### 3d. Consent, preferences and settings

| Setting | Self today | Wallet | Evidence |
|---|---|---|---|
| `extensiveDataProcessing` | `MEMBER`, `LOCAL_USER` via `AuthorizedBuyer`: `PATCH /users/:id { extensiveDataProcessing }`. Also set at every ToS acceptance. The PATCH skips the Wrapped deletion that `UserService.updateUser` and `acceptToS` do (`BE-05`). It also gates Wrapped and per-person container summaries. ToS 5 promises members can change it later. | Switch with the ToS gate's wording (S8). Hidden for types without the grant. | `rbac/default-roles.ts:163-166`; `controller/user-controller.ts:955`; `service/user-service.ts:449-458`, `:488-491`; `service/wrapped-service.ts:123`; `service/transaction-summary-service.ts:105` |
| Notification preferences (`UserNotificationPreference`, per type and channel) | Everyone with the `User` role: `GET /user-notification-preferences?userId=<own>`, `PATCH /user-notification-preferences/:id { enabled }`. Only `EMAIL` exists. Rows are created **only** by the 01:00 job (and `maintenance.ts:106` in development), with `enabled: false`. | Switches for the two optional types only (S7); mandatory types listed as text | `controller/user-notification-preference-controller.ts:63-81`, `:214-254`; `service/user-notification-preference-service.ts:209-238`; `cron.ts:118` |
| `language` (`UserSetting`) | `PATCH /users/:id/settings { language }` (`nl-NL`, `en-US`). Stored only; mails are always English. | Not used until `BE-mail-language` (D4) | `entity/user-setting.ts:50-58`; `mailer/mailer.ts:84-93`; `notifications/channels/mail-channel.ts:85-87` |
| `betaEnabled` (`UserSetting`) | Same endpoint | Existing "App version" switch, only in the trial build | `apps/wallet/src/components/BetaPreferenceButton.tsx` |
| `dashboardTheme` (`UserSetting`) | Same endpoint | Not used: it names an organ for the legacy dashboard, not one of the eight wallet themes | `entity/user-setting.ts:45-48` |
| Colour theme, light/dark | Device only (`localStorage`) | Theme picker on this page (S15); light/dark stays in the top bar | `packages/ui/src/themes/theme.ts` |

### 3e. Notifications

`Notifier.notify` always mails mandatory types and adds channels from enabled preference rows (`notifications/notifier.ts:86-100`). Optional types: `TransactionNotificationSelf`, `TransactionNotificationChargedByOther` (a purchase the member made, or one someone else put on their account, `subscriber/transaction-subscriber.ts:136-156`), and `HelloWorld` (test controller only). Everything else is mandatory (`notifications/notification-registry.ts:42-148`).

| What members get | Can turn off | Wallet copy |
|---|---|---|
| Receipt for your own purchase | Yes (off by default) | "Email me a receipt when I buy something" |
| Receipt when someone else puts a purchase on your account | Yes (off by default) | "Email me when someone else puts a purchase on my account" |
| Debt notice when you go below €0.00, debt reminders, fines, upcoming fines, inactivity costs, membership or account expiry, welcome and password mails, account type changes | No | Listed under "Always sent": "We always email you about debt, fines, inactivity costs, account expiry and sign-in changes." |

Missing, and expected by members (backend cards, not this slice): a low-balance warning, a top-up confirmation mail, mails in the member's language (`BE-mail-language`), and the PIN-changed mail that is defined but never sent (`BE-pin-change-mail`).

### 3f. Account lifecycle

| Need | Backend today | Wallet |
|---|---|---|
| Data export (GDPR art. 15/20) | Nothing complete. Own purchase reports exist per period (`GET /users/:id/transactions/purchases/report[/pdf]`, `controller/user-controller.ts:330-345`). | Copy pointing to the GDPR address and the GEWIS privacy statement (`backend/static/terms-of-service/1.0.md:113`). Self-service comes later with GEWIS/sudosos#28, "Data Request Service" (N5). |
| Close or delete my account | Admin only. `DELETE /users/:id` refuses yourself and any non-zero balance; ToS 3.8 promises removal after a year at €0.00, which no job implements. | Copy: bring the balance to €0.00 first, then email the GDPR address (N5) |
| Sign out everywhere | No revocation; tokens live until `exp`, sliding refresh keeps active ones alive (`specs/wallet/session.md` 1d.4). | Not offered; `BE-session-revocation` |

## 4. Differences per user type

| Section | `MEMBER` (GEWIS) | `LOCAL_USER` | `LOCAL_ADMIN` | `INVOICE` | `VOUCHER` | `ORGAN` |
|---|---|---|---|---|---|---|
| Details | Read-only, "from GEWIS"; member number | Read-only names; email editable (S12, after `BE-local-email-change`); valid-until date | As `LOCAL_USER`, but email read-only in the wallet (D2) | Read-only | Read-only | Read-only |
| Paying at the till | PIN, unlink card, number `{memberId}` | PIN, unlink card, number `E{id}` | PIN, unlink card, number `E{id}` (through `Super admin`) | PIN, unlink card | PIN, unlink card | Hidden (no `Buyer`; organs never buy) |
| Sign-in | Hidden (members know they sign in with GEWIS) | Change password | Change password | Hidden | Hidden | Hidden |
| Emails | Two switches + always-sent list | Same | Same | Same | Same | Same |
| Privacy | Consent switch, export and closure copy, ToS line | Same | Same (through `Super admin`) | Copy only (no ToS, no `AuthorizedBuyer`) | Copy only | Copy only |
| Appearance | Theme picker | Same | Same | Same | Same | Same |

For a `MEMBER` the PIN is the main action; everything in Details is read-only. `LOCAL_USER` is the group with the most to manage. Members with an assigned `Super admin` or other GEWIS role look exactly like `MEMBER`. `LOCAL_USER` is rare (externals); `INVOICE`, `VOUCHER` and `ORGAN` reach the wallet only if an admin gave them a local password (`specs/wallet/session.md` 1a).

## 5. Layout and copy

### 5a. Sections and order

One column, centred, up to 48 rem, on every width; nothing here benefits from comparison ([design charter](../../docs/design/DESIGN.md#choose-density-by-context)). Order follows why members come: identity first because it is short, then the till PIN, then emails.

1. **Page heading** "Profile", then one muted line with the account kind (the name is already in the top bar and in Your details): "GEWIS member account" / "Local account" / "Invoice account" / "Voucher" / "Organ account". If `active: false`, a notice sits directly under it (copy below).
2. **Card "Your details"**: Name, Email, Number (`{memberId}` for `MEMBER`, `E{id}` for everyone else), Account valid until (local), Balance below €0.00, Age check. A source note under the rows (copy below). Label/value grid from `sm`, stacked labels below `sm`, as the current `ProfileView`.
3. **Card "Paying at the till"**: a short line with the number the till asks for, "Change PIN" (primary action of the card) and "Unlink card" (secondary, text button).
4. **Card "Sign-in"**, for local accounts only: the "Change password" trigger. Members, invoice, voucher and organ accounts get no card.
5. **Card "Emails"**: the two switches, then the always-sent sentence.
6. **Card "Privacy"**: GDPR comes first. The consent switch (members and local accounts), then the export and closure copy with the privacy statement link, then at the bottom a muted, smaller ToS line with the "Read the terms" link. Without a consent switch the export and closure copy leads.
7. **Card "Appearance"**: the eight colour themes as a radio group of swatches; in the trial build, the "App version" button.

Change PIN, change password and change email open a dialog (`layout="sheet"` below `sm`, like the ledger detail), so the form never pushes the page. Switches save on change, show progress inline, and roll back with an inline error on failure. Every card title uses `CardTitle` defaults. Touch targets stay at least 44 px.

### 5b. Proposed EN copy

`{financialEmail}` is the value the footer already uses (`import.meta.env.WALLET_FINANCIAL_RESPONSIBLE`, built from `FINANCIAL_RESPONSIBLE` or `VITE_APP_TREASURER_EMAIL`, `apps/wallet/vite.config.ts:9-16`, fallback in `layouts/WalletFooter.tsx:25`). Stage B moves that resolution into one helper shared by footer and profile. `{secretaryEmail}` (the GEWIS secretary, N2) and `{privacyEmail}` (the GDPR address, N5) are new build variables resolved the same way: `VITE_APP_SECRETARY_EMAIL` and `VITE_APP_PRIVACY_EMAIL`, set in the deployment's env file like `VITE_APP_TREASURER_EMAIL`. A build without one fails, as for the treasurer address. The values are `secretary@gewis.nl` and `privacy@gewis.nl`.

| Where | Copy |
|---|---|
| Source note, `MEMBER` | "Your name, email and age check come from the GEWIS member administration. To change them, contact the GEWIS secretary at {secretaryEmail}. Changes show here after your next GEWIS sign-in, or within a day." |
| Source note, other types | "Only the SudoSOS administration can change these details. Email {financialEmail}." |
| Nickname row (when set) | "Nickname" + value, read-only, help text: "Only the administration can change this." |
| Empty email | "No email address on file. You will not get receipts or reminders until one is added." + the source note |
| Valid until | Row "Account valid until" with the date as its value, help text: "To extend it, email {financialEmail}." Dates use the wallet's long format: "March 3, 2027" in English, "3 maart 2027" in Dutch, in Amsterdam time. |
| Balance below €0.00 | "Allowed" / "Not allowed", help text: "Only the administration can change this." |
| Age check | "18 or older" / "Not confirmed", help text for `MEMBER`: "This comes from the GEWIS member administration." For every other type: "Only the administration can change this." |
| Inactive notice, `MEMBER` | "Your account is inactive. You can still top up and see your history, but you cannot buy at the till. If this is wrong, email {financialEmail}." (N9) |
| Inactive notice, local | "Your account is inactive since {expiryDate}. You can still top up and see your history, but you cannot buy at the till. To reactivate it, email {financialEmail}." Only when the expiry date has passed. |
| Inactive notice, other non-members | Every other type (invoice, voucher, organ), and a local account whose expiry date has not passed: "Your account is inactive. You can still top up and see your history, but you cannot buy at the till. To reactivate it, email {financialEmail}." |
| Till line | `MEMBER`: "At the till, type your number {memberId} and your PIN." Others: "At the till, type your number E{id} (press E first) and your PIN." (N7) |
| Change PIN dialog | Title "Change PIN". Fields "New PIN", "Repeat new PIN" (`inputmode="numeric"`, `autocomplete="new-password"`). Errors: "Use exactly 4 digits." / "The PINs do not match." Button "Change PIN". Success: the dialog closes, focus returns to "Change PIN", and a status in the till card says "Your PIN has changed. Use it at the till from now on." The status stays until the next PIN or card action. There is no toast: `@sudosos/ui` has none and the wallet bans timers. |
| Unlink card | Button "Unlink card". Confirm: "Unlink your NFC card? You can no longer pay by tapping it until you link a card again at the till." Buttons "Unlink" / "Cancel". Success: "Card unlinked." When none: "No card is linked to your account." |
| Change password dialog | Title "Change password". Fields "New password", "Repeat new password". Rule line under "New password": "At least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol."; a weak password shows it as the error and keeps what was typed. Mismatch: "The passwords do not match." Button "Change password". Success: the dialog closes, focus returns to "Change password", and a status in the card says "Your password has changed." For now there is no "Current password" field; it returns, with "Your current password is not correct.", when the backend checks it (`BE-credential-guards`, N4). |
| Change email dialog (S12) | Title "Change email". Field "New email". Help: "You sign in with this address and we send your receipts and reminders to it." Success: "Your email has changed. Sign in with {email} from now on." |
| Emails card | Switch labels as in 3e. Always-sent sentence as in 3e. No not-ready state: the backend creates missing rows on the first read (`BE-notification-preference-rows`, fixed in #331). |
| Emails load failure | "Your email choices could not be loaded." Button "Try again". The always-sent sentence stays. |
| Consent switch | Label (same string as the ToS gate): "Allow SudoSOS to use my purchase history for statistics, such as SudoSOS Wrapped and organ rankings." Confirm on turning off: "Stop using your purchase history? Your SudoSOS Wrapped will be deleted. You can turn this on again later." Buttons "Stop" / "Keep". |
| ToS line | "Terms of Service: version {version}, accepted on {date}." Link "Read the terms". Muted and smaller than the copy above, at the bottom of the Privacy card. |
| ToS load failure | "The terms could not be loaded." Button "Try again", which reloads only the terms. Same place as the ToS line; the "Read the terms" link stays. |
| Export and closure | "Want a copy of your data, or close your account? Email {privacyEmail}. An account can only be closed when its balance is €0.00. Read how GEWIS handles your data in the privacy statement." (link to `https://gewis.nl/association/regulations/privacy-statement`) |
| Load failure | "Your profile could not be loaded." Button "Try again". |
| Save failure (any) | "That did not save. Check your connection and try again." The form keeps what was typed. |

## 6. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/wallet/profile.spec.ts`, named `<ID>: <title>`. Fixtures go in `backend/cli/scenario/wallet-profile.ts` (section 7). Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC (`rbac/role-manager.ts:81`). A `MEMBER` signs in with `arrange-user --test-login`, since the verify backend has no GEWIS Web.

| Scenario | Story | What the member sees | Backend proof |
|---|---|---|---|
| **S1: A GEWIS member sees their details and learns where to change them** | Member Anna Jansen (`arrange-user --type MEMBER --test-login`, then `profile-member --member-id 7001`) opens `/profile`. | Name, email, "Number 7001", "GEWIS member account", and the GEWIS source note with the secretary's address. No control edits name or email. The till line names 7001. Her SudoSOS user id appears nowhere on the page, so she cannot mistake it for her number. | Reads only: `GET /users/:id`, `/tos`, preferences. |
| **S2: A local account holder sees which details only the administration can change** | A local account whose validity ends in 40 days (`profile-local --expires-in-days 40`) opens `/profile`. | "Local account", "Account valid until <date>" with a mail link to the financial contact, the administration source note, "Balance below €0.00: Not allowed". | Reads only. |
| **S3: A member changes their PIN and the new one works** | Member with PIN 2468 opens "Change PIN", enters 1357 twice, saves. | The dialog closes; a status says the PIN changed; focus returns to "Change PIN". | `PUT /users/:id/authenticator/pin` 204. `inspect-credentials --pin 1357` matches, `--pin 2468` does not. |
| **S4: A PIN that is not four digits is refused before it is sent** | Member enters `12a4`, then `123`, then 1357 and 1358. | "Use exactly 4 digits." twice, then "The PINs do not match." Nothing is saved. Exists because the backend accepts `-123` and `0x1F`. | No `PUT` request was made; `inspect-credentials --pin 2468` still matches. |
| **S5: A local account holder changes their password and signs in with it** | `LOCAL_USER` Lotte opens "Change password" and tries `password`, which is too weak, then `Str0ng!Pass` twice. Then she signs out and in again. There is no current-password step until `BE-credential-guards` adds the check. | The dialog has no "Current password" field. The weak one shows the rule line as the error and stays in the field. The second try saves: the dialog closes, "Your password has changed." shows and focus returns to "Change password". Her old password is refused; the new one lands her on `/`. | First attempt sends no `PUT`; second `PUT .../authenticator/local` 204; `inspect-credentials --password Str0ng!Pass` matches; `POST /authentication/local` 403 with the old password, 200 with the new. |
| **S6: A GEWIS member sees no sign-in section** | Member opens `/profile`. She knows she signs in with GEWIS, so the page does not repeat it. | No Sign-in card and no password field. The ToS line sits below the export and closure copy. | Reads only. |
| **S7: A member turns on receipts by email and sees what is always sent** | Member with preference rows (`profile-preferences`) turns on "Email me a receipt when I buy something". Reloads. | The switch stays on after reload. The second switch stays off. The always-sent sentence is there; no switch exists for debt or fines. | `PATCH /user-notification-preferences/:id` 200; `inspect-preferences` shows `TransactionNotificationSelf` enabled, `ChargedByOther` disabled. Relies on `BE-notification-preference-schema` (fixed in #331). |
| **S8: Withdrawing consent asks first, and giving it again does not** | Member Anna gave consent when she accepted the terms. She turns the switch off and presses "Keep", turns it off again and presses "Stop", then turns it on again. | "Keep" leaves the switch on and focus on it. "Stop" turns it off. Turning it on asks nothing. The switch stays on after a reload. The Wrapped deletion is proven once `BE-05` (#330) merges. | "Keep" sends no `PATCH`. "Stop" sends `PATCH /users/:id { extensiveDataProcessing: false }` 200, then `GET /authentication/refreshToken`; `inspect-user` shows `extensiveDataProcessing: false` and the stored token's claim is `false`. Turning on sends `true` and `inspect-user` shows `true`. After `BE-05`: `profile-wrapped` adds a Wrapped row that is gone after "Stop". |
| **S9: A member unlinks a lost card** | Member with card `04A1B2C3` (`profile-nfc`) unlinks it, then tries again. | "Card unlinked." Second time: "No card is linked to your account." | `DELETE .../authenticator/nfc` 204, then 403 `No saved nfc`; `inspect-credentials` shows no card. Relies on the `delete:own:Authenticator:nfcCode` grant from `BE-rbac-empty-attributes` (N3). |
| **S10: An inactive member can still read and use their profile** | Alumnus (`arrange-user --type MEMBER --test-login --inactive`) opens `/profile` and changes their PIN. | The inactive notice under the heading; all sections work. | PIN `PUT` 204 despite `active: false`. |
| **S11: An invoice account sees only what applies to it** | `INVOICE` account with an admin-set password (`arrange-user --type INVOICE --test-login`) opens `/profile`. | Details read-only, "Paying at the till" present, no consent switch, no ToS line, no password form. | Reads only. Proves `can()` gating: `INVOICE` has `Buyer` but not `AuthorizedBuyer` or `Local User`. |
| **S12: A local account holder changes their email and signs in with it** | `LOCAL_USER` changes email to `new@sudosos.test`, signs out and in with it. | Success copy names the new address; sign-in works with it. A malformed or taken address is refused with the backend's message. | `PATCH /users/:id { email }` 200; then 400 for both bad cases. Requires `BE-local-email-change`. |
| **S13: The profile shows placeholders while it loads and does not move** | Member opens `/profile` while `GET /users/:id` is held. | Card titles and labels are real; values are placeholders; one "Loading profile" status. When the data arrives no card moves. Reduced motion stops the pulse. | Reads only. The test holds the request and releases it. |
| **S14: A failed save keeps what the member typed** | The PIN `PUT` fails once with a 500 (route intercept). | The dialog stays open with both fields filled and the save-failure copy; a second try succeeds. | One failed, one 204. |
| **S15: A chosen colour theme applies at once and survives a reload** | Member picks "boom-mango" in Appearance, reloads. | The page recolours without reload and keeps the theme after it. | No request. `localStorage.sudosos_theme` is `boom-mango`. |

Proof screenshots: S1 and S2 at 1280 px and 390 x 844, S1 in Dutch dark mode at 320 px with a long name, the PIN dialog as a sheet at 390 px, the consent confirm at 1280 px and as a sheet at 390 px.

## 7. API & Data Contract

- **Reads (`packages/api/src/domains/profile.ts`, new):** `useProfile(id)` on `getIndividualUserOptions`; `useTosStatus(id)` on `getUserTosOptions`; `useEmailPreferences(id, { enabled })` on `getAllUserNotificationPreferencesOptions({ query: { userId: id } })`, relying on the default page of 25 that holds all 18 types on the one `EMAIL` channel (`BE-notification-preference-pagination`), requested only when the Emails card shows (without `userId` the policy falls back to `all` and answers 403, `controller/user-notification-preference-controller.ts:214-229`), filtered client-side to the two optional types (never the `enabled`/`isMandatory` query filters, which parse `"false"` as `true`, `service/user-notification-preference-service.ts:84-85`). Default `staleTime`; no money here.
- **Writes (shipped):** `useChangePin`, `useUnlinkCard`, `useChangePassword` (`PUT /users/:id/authenticator/local`) and `useSetConsent` (`PATCH /users/:id { extensiveDataProcessing }`) invalidate `getIndividualUserQueryKey`; `useSetEmailPreference` invalidates the preferences key. None retries. `isNoCardLinked(error)` tells the 403 `No saved nfc` apart from a missing grant. `useSetConsent` then calls `GET /authentication/refreshToken`, so the session claims (the ToS gate's consent default) match the database (`specs/wallet/session.md` 1d.1).
- **Writes (later, with S12):** `useChangeEmail`, invalidating `getIndividualUserQueryKey` and then refreshing the session claims (top-bar name) like `useSetConsent`.
- **Form schemas (zod):** PIN `/^\d{4}$/` plus confirm; password mirrors `validator.isStrongPassword` defaults, shared with `packages/auth/src/schemas.ts`; email `z.string().email().max(64)`.
- **Client state:** none beyond forms; theme through `applyTheme` from `@sudosos/ui`.
- **New `@sudosos/ui` primitives:** `Switch` with pending state and a swatch `RadioGroup`, if not present; land them first with Storybook and a11y tests.
- **Scenario CLI (`backend/cli/scenario/wallet-profile.ts`, on `next`):** `profile-member --email --member-id [--nickname]`, `profile-local --email --expires-in-days`, `profile-nfc --email --code`, `profile-preferences --email [--with-hello-world]` (creates this user's rows through `UserNotificationPreferenceService`), `inspect-credentials --email [--pin] [--password]`, `inspect-preferences --email`. Every command refuses to run outside `NODE_ENV=test`. `profile-wrapped --email` comes with S8.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-rbac-empty-attributes` | Blocker | `RoleManager.can` returns `true` when asked for no attributes and no permission matches (`rbac/role-manager.ts:110-122`). `DELETE /users/:id/authenticator/nfc` asks exactly that (`controller/user-controller.ts:191-196`), so any signed-in user, a till included, can unlink anyone's card. The unit test calls the own case "authorized" (`backend/test/unit/controller/user-controller.ts:1890-1907`). | Fix on `develop`: require a matching permission; grant `delete:own:Authenticator:nfcCode` to `Buyer` (N3). Fixed on `develop` in GEWIS/sudosos#327. |
| `BE-05` | Blocker (existing) | `PATCH /users/:id` calls `User.update` directly (`controller/user-controller.ts:955`), skipping the Wrapped deletion in `UserService.updateUser` (`service/user-service.ts:449-458`). | Fix to prove the Wrapped part of S8. The switch ships before it (maintainer, 2026-12-17): the wallet sends the same `PATCH` either way. |
| `BE-credential-guards` | Hardening | PIN, NFC, password, email and consent writes accept lesser (till) tokens, because routes without `lesser: false` allow them (`middleware/restriction-middleware.ts:89`; `controller/user-controller.ts:174-241`). None asks for the current PIN or password. No token is revoked afterwards. | Per N4: `lesser: false` on password, email and consent; the local password change takes and checks the current password; PIN changes ask no current PIN. `lesser: false` on PIN too, because the till never changes a PIN. NFC link and unlink keep accepting lesser tokens: the till's "Manage NFC" dialog sends them with the signed-in customer's lesser token. The token part is fixed in #189 (default deny, NFC opts in for the own account); the current-password check remains. |
| `BE-pin-format` | Hardening | The PIN check is `length === 4 && Number.isInteger(Number(p))`, so `-123`, ` 123`, `1e10`-style and `0x1F` pass (`controller/request/validators/update-pin-request-spec.ts`). A keypad cannot type them. | Require `/^\d{4}$/`. |
| `BE-pin-change-mail` | Hardening | `ChangedPin` is registered as mandatory with a template, but nothing sends it (`notifications/notification-registry.ts:42-46`; no `NotificationTypes.ChangedPin` sender in `src/`). | Send it from the PIN endpoint. |
| `BE-authenticator-status` | Hardening | `get:own:Authenticator:*` is granted (`rbac/default-roles.ts:77-79`), but no endpoint says whether a PIN, card or password exists. | Add `GET /users/:id/authenticators` returning booleans only. |
| `BE-local-email-change` | Hardening | `PATCH /users/:id` does not validate `email` (the validator runs on create only, `controller/request/validators/user-request-spec.ts:63-67`), checks no uniqueness, and asks no confirmation, although local login and reset look users up by email (`controller/authentication-controller.ts:292-294`; `service/authentication-service.ts:192-194`). A typo locks a local user out; a copied address can break another user's local login (`BE-09`). | Validate format and length (column is 64, `entity/user/user.ts:184-188`), reject duplicates, ideally confirm by mail. |
| `BE-notification-preference-schema` | Hardening | Swagger requires `userNotificationPreferenceId` in the PATCH body, but the id comes from the path and the route has no body model (`controller/request/user-notification-preference-request.ts:30-37`; `controller/user-notification-preference-controller.ts:76-79`). Mandatory rows can be toggled without effect. `enabled` and `isMandatory` filters parse `"false"` as `true` (`service/user-notification-preference-service.ts:84-85`). | Fix the typedef and validate the body; reject toggling mandatory types; parse booleans; regenerate `@sudosos/api`. Fixed in #331. |
| `BE-notification-preference-rows` | Blocker for the Emails card | Rows exist only after the 01:00 job (`cron.ts:118`; `service/user-notification-preference-service.ts:209-238`), so a new account has nothing to switch, and a new notification type appears a day late. | Create rows on user creation, or upsert on PATCH by type. Fixed in #331: rows are created on the first read. |
| `BE-notification-preference-pagination` | Hardening | `GET /user-notification-preferences` reads `take` and `skip` through `parseRequestPagination` but the JSDoc lists neither, so the generated client cannot pass them (`controller/user-notification-preference-controller.ts:92-122`). The default page of 25 holds all 18 types on the one EMAIL channel. | Document `take` and `skip` in the JSDoc and regenerate `@sudosos/api`. |
| `BE-mail-language` | Hardening | Mails are always English: `EmailChannel.send` passes no language and `Mailer.send` defaults to `Language.ENGLISH` (`notifications/channels/mail-channel.ts:85-87`; `mailer/mailer.ts:84-93`), while the `language` setting is stored but unused (`entity/user-setting.ts:21-38`). | Use the setting; then the wallet's language switch saves it (D4). |
| `BE-gdpr-self-service` | Feature (N5) | No data export, no closure request, `DELETE /users/:id` refuses yourself (`controller/user-controller.ts:978-981`); ToS 3.8's one-year removal has no job. | Later, as GEWIS/sudosos#28 "Data Request Service". Until then the wallet points to the GDPR address. |
| `BE-session-revocation` | Hardening | No endpoint revokes tokens; a PIN or password change leaves every session alive (`middleware/token-middleware.ts:119-131`; `specs/wallet/session.md` 1d.4). | Token version per user, bumped on credential change and on "sign out everywhere". |

## 9. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Nickname is local-only and admin-edited, yet tills read it (`rbac/default-roles.ts:177`). | Let members set it, max 64, shown to tills. | No. Members do not set their nickname. |
| `N2` | Members must change names and email at GEWIS; no contact for that is configured. | Add a secretary address to the build. | Yes, use the GEWIS secretary: `VITE_APP_SECRETARY_EMAIL` = `secretary@gewis.nl`. |
| `N3` | Unlinking a card works today only through `BE-rbac-empty-attributes`. Linking needs the card's UID. | After the fix, grant `delete:own:Authenticator` to `Buyer`; keep linking at the till. | Yes, members may unlink their own card. |
| `N4` | PIN and password change need no current secret and accept till tokens (`BE-credential-guards`). | Require `lesser: false` on password, email and consent; ask the current password for local accounts; leave PIN without current PIN (forgetting it is the main reason to change it). | Yes: full token; the local password change needs the current password; the PIN change does not. Checked against the till: the PIN gets `lesser: false` too (the till has no PIN change); NFC writes stay open to lesser tokens (the till links and unlinks cards with them). Interim (maintainer, 2026-12-17): the password change ships without the current password, because #189 already refuses till tokens and only rare local accounts have passwords; the field comes with `BE-credential-guards`. |
| `N5` | GDPR export and closure are email-only; who handles them? | Ship the copy now; decide owner and `BE-gdpr-self-service` scope later. | Use the GDPR address (`VITE_APP_PRIVACY_EMAIL` = `privacy@gewis.nl`). Self-service later, as GEWIS/sudosos#28. |
| `N6` | Receipts default to off for everyone (`service/user-notification-preference-service.ts:232`). | Keep off; consider "someone else put a purchase on your account" on by default (ToS 4.3). | No. Both receipts stay off by default. |
| `N7` | The till's PIN login takes a member number or a SudoSOS ID (`controller/member-authentication-secure-controller.ts:71-77`, `controller/request/authentication-pin-request.ts:29-31`). | Show the number the till asks for; confirm with `pos/operator-unlock`. | The till defaults to the GEWIS number (M-number) and has a button to switch input method to the SudoSOS number, called the external or E-number. The E-number is SudoSOS's internal user id. Members never see their E-number: GEWIS and the ABC read a bare number as the M-number. The page shows one "Number": `{memberId}` without prefix for members, `E{id}` for everyone else, as the till itself writes them. |
| `N8` | Roles and committees are in the session but not shown. | Leave them out; the back office shows them. | Agent call |
| `N10` | Who is the page for? | Mostly local accounts; members mostly set their PIN and read synced details (section 0). | Maintainer, 2026-12-17 |
| `N9` | Every GEWIS Web login sets `active: true` (`gewis/gewis.ts:100-102`), and the wallet offers no other member login, so a member rarely sees the inactive notice; local accounts do. | Keep the notice for both; S10 uses a test login to reach the state. | Agent call |

### Decisions taken without a question (review in the PR)

- **D1.** The page reads `GET /users/:id`, not JWT claims, and refreshes the session after writes that change claims.
- **D2.** The wallet never edits names, `canGoIntoDebt`, `ofAge`, type, expiry or roles, even for admins whose `can()` allows it. `LOCAL_ADMIN` email stays read-only here.
- **D3.** Only the two receipt types get switches; unknown optional types (such as `HelloWorld`) stay hidden.
- **D4.** Language stays in the top bar and is not saved to the backend until `BE-mail-language` makes it matter.
- **D5.** The colour theme is device-only; `dashboardTheme` is left to the legacy dashboard.
- **D6.** Wrapped and payouts are separate slices.

## 10. Proposed board cards (SudoSOS v2)

Not created; the maintainer creates them.

**Backend (`develop`)**

| Card | Scope | Depends on |
|---|---|---|
| Fix RBAC checks without attributes | `BE-rbac-empty-attributes`; `delete:own:Authenticator:nfcCode` grant for members (N3). Fixed on `develop` in GEWIS/sudosos#327. | none |
| Delete Wrapped when consent is withdrawn by PATCH | `BE-05` | none |
| Fix the notification preference API | `BE-notification-preference-schema` and `BE-notification-preference-rows`; regenerate the client. Done in #331. | none |
| Validate local email changes | `BE-local-email-change` | none |
| Harden PIN and password changes | `BE-pin-format`, `BE-pin-change-mail`, `BE-credential-guards` per N4 | none |
| Show which sign-in methods a user has | `BE-authenticator-status` | none |
| Send mail in the user's language | `BE-mail-language` | none |
| Build the data request service | `BE-gdpr-self-service`, GEWIS/sudosos#28 | none |
| Revoke sessions on credential change | `BE-session-revocation` | none |

**Wallet (`next`)**

| Card | Scope | Depends on |
|---|---|---|
| Show the profile with read-only explanations | Sections, copy, per-type gating, S1, S2, S6, S10, S11, S13; secretary and GDPR build variables; rename `features/account`; Scenario CLI | this spec |
| Change PIN | S3, S4, S14 | profile card |
| Change password for local accounts | S5. Shipped without the current-password field; the field follows the PIN and password hardening card (N4 interim) | profile card |
| Choose email receipts | S7 | preference API card |
| Give or withdraw data-processing consent | S8. Shipped before the backend fix; the Wrapped check follows the Wrapped deletion card | profile card |
| Unlink an NFC card | S9 | RBAC card; sign-in methods card (to hide the button when no card) |
| Change email for local accounts | S12 | email validation card |
| Pick a colour theme | S15 | profile card |
