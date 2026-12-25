# Slice Spec: `wallet/profile`

- **App:** `wallet` | **Domain:** Wallet | **Wave:** `1` | **Status:** `Implemented` (Stage B, PR #333; `e2e/specs/wallet/profile.spec.ts`; self-service local email change `S12` remains unbuilt)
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

**What shipped.** `features/profile/views/ProfileView.tsx` reads `GET /users/:id` rather than the JWT claims. JWT claims are a snapshot from the last login or refresh (`specs/wallet/session.md` 1d.1), so a name the GEWISDB sync changed overnight would stay old until the next refresh. The page has everything in 5a except the email change, which waits for `BE-local-email-change` (S12). One card ships ahead of its backend work, by maintainer ruling on 2026-12-17: the password form asks no current password until `BE-credential-guards` adds the check (N4).

**Approach.** Capability first, type second. Each control appears only when the session's permissions allow the exact attribute (`can(permissions, 'update', 'own', 'Authenticator', 'pin')` from `packages/api/src/rbac.ts`), **and** the user type says the field is not owned by another system. The type alone never grants a control. The second rule matters for admins: admins are GEWIS members with the `Super admin` role assigned (`rbac/default-roles.ts:206-261`), so `can()` is true for every attribute, but their names still come from GEWIS and are edited in the backoffice, not here.

## 1. User Stories (Parity Checklist)

- [x] A GEWIS member sees their name, email and member number and learns where to change them (`S1`).
- [x] A local account holder sees which details only the administration can change, including when the account expires (`S2`).
- [x] A member changes their till PIN; a PIN that is not four digits is refused before it is sent (`S3`, `S4`, `S14`).
- [x] A GEWIS member sees no sign-in section (`S6`).
- [x] A local account holder changes their password (`S5`). No current password is asked until `BE-credential-guards` adds the check.
- [x] A member chooses which optional emails they get and sees which emails are always sent (`S7`).
- [x] A member reads when they get a receipt before opening anything, and a choice that only partly saves shows what was saved (`S16`, `S17`).
- [x] A member withdraws or gives consent for data processing (`S8`). That withdrawing deletes their Wrapped is proven by `S8` of `wallet/wrapped`.
- [x] A member or local account holder downloads a JSON copy of all personal data SudoSOS holds about them (`S18`).
- [x] A member unlinks a lost NFC card (`S9`).
- [x] An inactive member and an invoice account see a profile that fits their account (`S10`, `S11`).
- [ ] A local account holder changes their email after it is validated server-side (`S12`). Waits for `BE-local-email-change`.
- [x] The page keeps its shape while loading, and the chosen colour theme sticks (`S13`, `S15`).
- [x] Each card answers its question before any click: whose account this is, which number to type at the till, and when a receipt comes (section 5a).

The shipped stories are proven by `e2e/specs/wallet/profile.spec.ts`. S12 has no test yet.

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (own), full wallet token. Route `/profile` in the authenticated tree. Both controllers mount after `TokenMiddleware`. | `index.ts:186-187`, `:294`, `:316` |
| **RBAC permissions** | Read: `get:own:User:*` (`GET /users/:id`, `GET /users/:id/tos`, `GET /users/:id/settings`), `get:own:UserDataExport:*` (`GET /users/:id/export`), `get:own:UserNotificationPreference:*`. Write: `update:own:Authenticator:pin`, `update:own:Authenticator:nfcCode`, `update:own:Authenticator:password`, `update:own:User:email`, `update:own:User:extensiveDataProcessing`, `update:own:User:settings`, `update:own:UserNotificationPreference:*`, `delete:own:Authenticator:nfcCode`. `DELETE .../authenticator/nfc` used to check no attributes, which every token passed; `BE-rbac-empty-attributes` fixed that and granted members `delete:own:Authenticator:nfcCode`. Full grant matrix in section 3. | `rbac/default-roles.ts:60-167`; `controller/user-controller.ts:174-241`, `:273-280`, `:408-418`; `controller/user-notification-preference-controller.ts:63-81`; `rbac/role-manager.ts:110-122` |
| **Allowed `UserType`s** | Everyone with the `User` role: `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`, `ORGAN`. Sections shown per type in section 4. `INTEGRATION` and `POINT_OF_SALE` have no `User` role and never reach the wallet; `GET /users/:id` would answer 403. | `rbac/default-roles.ts:60-61`, `:172-173` |
| **`active: false` behavior** | Allowed. No handler in this slice checks `active`. The page explains what inactive means (S10). | `controller/user-controller.ts:554-575`, `:885-960`; `middleware/token-middleware.ts:119-131` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked by the session slice's pre-ToS gate; every route here keeps the default `acceptedTOS` restriction. | `middleware/restriction-middleware.ts:94-98`; `specs/wallet/session.md` 1c |
| **`deleted: true` behavior** | Cannot sign in. Every write here also loads the user with `deleted: false` and answers 404. | `middleware/token-middleware.ts:119-131`; `controller/user-controller.ts:561`, `:597`, `:741`, `:930` |
| **Maintenance mode (`503`)** | Blocked by the session slice unless the token has `overrideMaintenance`. | `middleware/restriction-middleware.ts:72-76` |
| **Client-enforced-only rules** | (1) A PIN is exactly four ASCII digits; the backend accepts `-123`, ` 123` and `0x1F` (`BE-pin-format`). (2) GEWIS-synced fields are never editable in the wallet, even when `can()` allows it. (3) Mandatory notification types never get a switch; the backend refuses toggling them with 400 since #331. (4) Withdrawing consent asks for confirmation, because it deletes Wrapped. (5) The wallet never sends a lesser token. Since #189 the backend refuses one on every write here except NFC link and unlink, which accept it for the own account. | `controller/request/validators/update-pin-request-spec.ts`; `gewis/service/gewisdb-sync-service.ts:104-116`; `notifications/notifier.ts:86-88`; `middleware/restriction-middleware.ts:89` |

## 3. What a user can change, and who else can

Every field the backend stores about a person, grouped by section. "Self" is the default role grant with `own` scope. "Others" lists default grants only: `Super admin` holds `admin` on `User` and `Authenticator` (`rbac/default-roles.ts:216`, `:241-245`). GEWIS roles such as BAC or board come from AD groups (`service/ad-service.ts:176`), and their permissions are set in the backoffice, so this spec cannot list them; the copy therefore names a contact, not a role.

### 3a. Identity

| Field (entity) | Self today | Others | Source of truth | Wallet shows | Evidence |
|---|---|---|---|---|---|
| `firstName`, `lastName` (`User`) | No. No default role grants them. | Admin, `PATCH /users/:id` | `MEMBER`: GEWISDB nightly sync and every GEWIS Web login overwrite them. Others: SudoSOS. LDAP-only members get AD `givenName`/`sn` once. | Read-only | `rbac/default-roles.ts:66-73`; `gewis/service/gewisdb-sync-service.ts:104-116`; `gewis/gewis.ts:100-102`; `gewis/helpers/gewis-helper.ts:30-37`; `service/authentication-service.ts:237-245` |
| `nickname` (`User`) | No. | Admin | SudoSOS only. Never synced, so an admin edit sticks. Visible to tills (`Point of Sale` reads it). | Read-only, row hidden when empty. Members do not set it themselves (N1). | `gewis/helpers/gewis-helper.ts:30-37`; `rbac/default-roles.ts:177`; `entity/user/user.ts:284-289` |
| `email` (`User`) | `LOCAL_USER` only: `update:own:User:email`. Not validated on update. | Admin | `MEMBER`: GEWISDB and GEWIS Web, as for names. Members created by LDAP login start with `''` until the sync fills it. Others: SudoSOS. | `MEMBER`: read-only. `LOCAL_USER`: editable after `BE-local-email-change` (S12). Empty: "No email address on file". | `rbac/default-roles.ts:113-115`; `controller/user-controller.ts:885-960`; `controller/request/validators/user-request-spec.ts:63-67` (create only); `service/authentication-service.ts:237-245` |
| `memberId` (`MemberUser`) | No. | Nobody via the API; set on first GEWIS login or by LDAP binding. | GEWIS member number, called the M-number (GEWIS Web `sub`, AD `employeeNumber`). The till's default PIN login uses it. | Read-only, shown once as the large number in "Paying at the till" ("Member number"), without prefix, `MEMBER` only (N7) | `entity/user/member-user.ts:30-48`; `gewis/gewis.ts:60-80`, `:135-141`; `controller/member-authentication-secure-controller.ts:71-77` |
| `id` (`User`) | n/a | n/a | SudoSOS. Called the external number or E-number, although it is SudoSOS's internal user id (N7). The till's PIN login takes it after switching input method. | Read-only, shown once as the large number `E{id}` in "Paying at the till" ("Number"), everyone except `MEMBER`. Never shown to members (N7). | `controller/request/authentication-pin-request.ts:29-31` |
| `type` (`User`) | No. | Admin, `PATCH /users/:id/usertype` (`MEMBER` and `LOCAL_USER` only); GEWIS Web login converts `LOCAL_USER` to `MEMBER`. | SudoSOS | Not shown as text; it decides the number format, the valid-until line and which rows appear | `controller/user-controller.ts:419-425`, `:2052-2110`; `gewis/gewis.ts:105-108` |

### 3b. Account status

| Field | Self today | Others | Wallet shows | Evidence |
|---|---|---|---|---|
| `active` | No. | Admin; GEWISDB sync (re-activates, or closes an expired member when `allowGewisSyncDelete` is on); GEWIS Web login re-activates; the daily expiry job deactivates local accounts. | A notice only when `false` (S10) | `entity/user/user.ts:122-128`; `gewis/service/gewisdb-sync-service.ts:112`, `:126-164`; `gewis/gewis.ts:102`; `service/user-expiry-service.ts:44-71`; `cron.ts:126` |
| `expiryDate` | No. | Admin, at most 18 months ahead; only for `LOCAL_USER`/`LOCAL_ADMIN`. A mail goes out 30 days before. | "Valid until March 3, 2027" as a lead line in Your details for local accounts (S2) | `entity/user/user.ts:226-246`; `controller/user-controller.ts:908-925`, `:937-941`; `service/user-service.ts:378-382`; `service/user-expiry-service.ts:80-110` |
| `canGoIntoDebt` | No. | Admin; set `true` for members created by GEWIS login; cleared by `closeUser` and the LDAP sync for organs. | Read-only "Balance below €0.00: allowed / not allowed", behind "View account details" | `entity/user/user.ts:171-177`; `gewis/gewis.ts:124`; `service/user-service.ts:437`; `service/sync/user/ldap-sync-service.ts:96`; ToS 3.2 |
| `ofAge` | No. | Admin; GEWISDB sync and GEWIS Web login (`is_18_plus`). LDAP-created members start `false`. | Read-only "Age check: 18 or older / not confirmed", behind "View account details". Buyer `ofAge` alcohol checks remain frontend-only by design; the backend intentionally does not block under-18 accounts from buying alcohol (`BE-10`). | `gewis/helpers/gewis-helper.ts:36`; `service/authentication-service.ts:244`; `docs/backend-nuance-audit.md` section 3 |
| `deleted` | No (`DELETE /users/:id` refuses yourself and any non-zero balance). | Admin; GEWISDB sync; write-offs. | Never (a deleted user cannot sign in) | `controller/user-controller.ts:974-1003`; `service/user-service.ts:422-439` |
| `tosRequired`, ToS acceptances | Accept only through `/tos`. | Nobody edits acceptances. | "Terms of Service: version 1.0, accepted on September 2, 2026" with a link to `/terms`; hidden when `NOT_REQUIRED` | `controller/user-controller.ts:251-258`, `:1091-1121`; `controller/response/terms-of-service-response.ts:42-61` |
| Roles, organ memberships | No. | Admin (`/users/:id/roles`), LDAP group sync. | Not shown (N8) | `controller/user-controller.ts:268-289`; `service/ad-service.ts:176` |
| `currentFines`, `inactiveNotificationSend`, `lastSeen`, `expiryNotificationSent`, `productSelfService` | No. | Services only (fines, inactivity costs, refresh, expiry job); `productSelfService` is organs only. | Not shown; balance and fines belong to `wallet/balance-and-topup` and `wallet/activity` | `entity/user/user.ts:215-263`; `service/inactive-administrative-cost-service.ts:195`, `:336` |

### 3c. Credentials

| Credential | Self today | Others | Wallet | Evidence |
|---|---|---|---|---|
| PIN (`PinAuthenticator`, bcrypt hash) | `MEMBER`, `LOCAL_USER`, `INVOICE` via `Buyer`: `PUT /users/:id/authenticator/pin` `{ pin }`. No current PIN asked. 204. | Admin | "Change PIN" (S3, S4). `ChangedPin` mail shipped in PR #371 (`BE-pin-change-mail`). | `rbac/default-roles.ts:122-131`; `controller/user-controller.ts:174-182`, `:554-575`; `notifications/notification-registry.ts:42-46` |
| NFC card (`NfcAuthenticator`, plain UID, unique) | Link: `Buyer` grants `update:own:Authenticator:nfcCode` (`PUT .../nfc`, `409 NFC_ALREADY_IN_USE` for a card of someone else). Unlink: `Buyer` grants `delete:own:Authenticator:nfcCode` (`DELETE .../nfc`; fixed in `BE-rbac-empty-attributes`). 403 `No saved nfc` when none. | Admin | "Unlink card" only (S9): members may unlink their own card (N3). Linking needs the card's UID, which a browser cannot read reliably; it stays at the till. | `entity/authenticator/nfc-authenticator.ts`; `controller/user-controller.ts:183-196`, `:625-648`; `controller/request/validators/update-nfc-request-spec.ts`; `service/authentication-service.ts:288-308` |
| Local password (`LocalAuthenticator`) | `LOCAL_USER` via `Local User`: `PUT /users/:id/authenticator/local` `{ password }`, checked with `validator.isStrongPassword`. No current password asked. | Admin, on `LocalUserTypes` | The "Password" row in My settings opens "Change password" for local accounts with the grant (S5). It asks no current password until `BE-credential-guards` adds the check (N4). Members get no Password row (S6). | `rbac/default-roles.ts:106-116`; `controller/user-controller.ts:213-221`, `:733-756`; `controller/request/validators/update-local-request-spec.ts` |
| API key (`KeyAuthenticator`) | No (`update:*:Authenticator:key` is admin only). | Admin | Not shown | `controller/user-controller.ts:199-212`; `rbac/default-roles.ts:216` |
| EAN code (`EanAuthenticator`) | No endpoint sets it. | Nobody via the API | Not shown | `entity/authenticator/ean-authenticator.ts:27-39` |
| GEWIS account (`LDAPAuthenticator`, GEWIS Web) | No; managed by GEWIS. | GEWIS | Nothing; members know they sign in with GEWIS | `gewis/gewis.ts:60-80`; `service/sync/user/ldap-sync-service.ts:62-104` |
| Which of the above exist | `GET /users/:id/authenticators` returns `{ pin, nfc, local, key, ldap }` (`BE-authenticator-status`, shipped in PR #374). | Admin | Wallet currently uses blind actions with result messages; follow-up can read `GET /users/:id/authenticators`. | `rbac/default-roles.ts:77-79`; `controller/user-controller.ts:185-192`, `:583-617` |

### 3d. Consent, preferences and settings

| Setting | Self today | Wallet | Evidence |
|---|---|---|---|
| `extensiveDataProcessing` | `MEMBER`, `LOCAL_USER` via `AuthorizedBuyer`: `PATCH /users/:id { extensiveDataProcessing }`. Also set at every ToS acceptance. Turning it off deletes the Wrapped of every year, by PATCH and by ToS acceptance alike (`BE-05`, fixed in #330). It also gates Wrapped and per-person container summaries. ToS 5 promises members can change it later. | The "Data use" row in My settings: its value says whether Wrapped and statistics are on; it opens the switch with the ToS gate's wording (S8). Types without the grant get a "Privacy" row with copy only. | `rbac/default-roles.ts:163-166`; `controller/user-controller.ts:1064`; `service/user-service.ts:642-644`, `:701-707`; `service/wrapped-service.ts:130`; `service/transaction-summary-service.ts:105` |
| Notification preferences (`UserNotificationPreference`, per type and channel) | Everyone with the `User` role: `GET /user-notification-preferences?userId=<own>`, `PATCH /user-notification-preferences/:id { enabled }`. Only `EMAIL` exists. Rows are created **only** by the 01:00 job (and `maintenance.ts:106` in development), with `enabled: false`. | One "Email receipts" answer built from the two optional types (S7, S16); mandatory types listed as text | `controller/user-notification-preference-controller.ts:63-81`, `:214-254`; `service/user-notification-preference-service.ts:209-238`; `cron.ts:118` |
| `language` (`UserSetting`) | `PATCH /users/:id/settings { language }` (`nl-NL`, `en-US`). Stored only; mails are always English. | Not used until `BE-mail-language` (D4) | `entity/user-setting.ts:50-58`; `mailer/mailer.ts:84-93`; `notifications/channels/mail-channel.ts:85-87` |
| `betaEnabled` (`UserSetting`) | Same endpoint | "App version" row, only in the trial build | `apps/wallet/src/components/BetaPreferenceButton.tsx` |
| `dashboardTheme` (`UserSetting`) | Same endpoint | Not used: it names an organ for the legacy dashboard, not one of the eight wallet themes | `entity/user-setting.ts:45-48` |
| Colour theme, light/dark | Device only (`localStorage`) | "Colour theme" row on this page (S15); light/dark stays in the top bar | `packages/ui/src/themes/theme.ts` |

### 3e. Notifications

`Notifier.notify` always mails mandatory types and adds channels from enabled preference rows (`notifications/notifier.ts:86-100`). Optional types: `TransactionNotificationSelf`, `TransactionNotificationChargedByOther` (a purchase the member made, or one someone else put on their account, `subscriber/transaction-subscriber.ts:136-156`), and `HelloWorld` (test controller only). Everything else is mandatory (`notifications/notification-registry.ts:42-148`).

| What members get | Can turn off | Wallet copy |
|---|---|---|
| Receipt for your own purchase | Yes (off by default) | Part of the "Email receipts" answer: on in "Only for my own purchases" and "Always" |
| Receipt when someone else puts a purchase on your account | Yes (off by default) | Part of the "Email receipts" answer: on in "Only when someone else charges me" and "Always" |
| Debt notice when you go below €0.00, debt reminders, fines, upcoming fines, inactivity costs, membership or account expiry, welcome and password mails, account type changes | No | Under the receipts answers: "We always email you about debt, fines, inactivity costs, account expiry and sign-in changes." |

Missing, and expected by members (backend cards, not this slice): a low-balance warning, a top-up confirmation mail, mails in the member's language (`BE-mail-language`), and the PIN-changed mail that is defined but never sent (`BE-pin-change-mail`).

### 3f. Account lifecycle

| Need | Backend today | Wallet |
|---|---|---|
| Data export (GDPR art. 15/20) | `GET /users/:id/export` returns `UserDataExportResponse` (all profile, authenticator status without secrets, roles, organs, settings, preferences, ToS history, balance, purchases, transfers, deposits, payout/payment requests, Wrapped, notification log, minimal cashier/sales records, and redacted audit log). Gated on `get:own:UserDataExport:*` (in `User` role) and `DataExportUserTypes` (`MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`); other types return 400. | Self-service "Download my data" button in the Data use / Privacy row for `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN` with `get:own:UserDataExport:*`, saving `sudosos-personal-data-YYYY-MM-DD.json` (`S18`). Other types (`INVOICE`, `ORGAN`) keep the email copy pointing to `{privacyEmail}`. |
| Close or delete my account | Admin only. `DELETE /users/:id` refuses yourself and any non-zero balance; ToS 3.8 promises removal after a year at €0.00, which no job implements. | Copy: bring the balance to €0.00 first, then email the GDPR address (N5) |
| Sign out everywhere | No revocation; tokens live until `exp`, sliding refresh keeps active ones alive (`specs/wallet/session.md` 1d.4). | Not offered; `BE-session-revocation` |

## 4. Differences per user type

Your details and Paying at the till are cards. Everything else is a row in the My settings card, so the gating of Sign-in, Emails, Privacy and Appearance moved from a card to a row.

| Section | `MEMBER` (GEWIS) | `LOCAL_USER` | `LOCAL_ADMIN` | `INVOICE` | `ORGAN` |
|---|---|---|---|---|---|
| Your details (card) | Name and email, read-only, "from GEWIS" | Name and email; "Valid until" line; email editable (S12, after `BE-local-email-change`) | As `LOCAL_USER`, but email read-only in the wallet (D2) | Read-only | Read-only |
| Paying at the till (card) | Member number `{memberId}`, PIN, unlink card | Number `E{id}`, PIN, unlink card | Number `E{id}`, PIN, unlink card (through `Super admin`) | Number `E{id}`, PIN, unlink card | Hidden (no `Buyer`; organs never buy) |
| Email receipts (row) | Four answers + always-sent line | Same | Same | Same | Same |
| Data use (row) | Consent switch, "Download my data" JSON export, closure copy, ToS line | Same | Same (through `Super admin`) | "Privacy" row, email copy only (no ToS, no `AuthorizedBuyer`, not in `DataExportUserTypes`) | "Privacy" row, email copy only |
| Password (row) | Hidden (members know they sign in with GEWIS) | Change password | Change password | Hidden | Hidden |
| Colour theme (row) | Shown only when at least one active organ in `organBranding` unlocks a non-default theme | Same | Same | Same | Same |
| App version (row) | Trial build only | Same | Same | Same | Same |

For a `MEMBER` the PIN is the main action; everything in Your details is read-only. `LOCAL_USER` is the group with the most to manage. Members with an assigned `Super admin` or other GEWIS role look exactly like `MEMBER`. `LOCAL_USER` is rare (externals); `INVOICE` and `ORGAN` accounts have no local login since PR #364 (`specs/wallet/session.md` 1a).

## 5. Layout and copy

### 5a. Layout and what each card answers

Members open this page now and then: at the till, trying to remember their number, or at a laptop, wondering whether they get a receipt when a bartender charges their account. Each card has one purpose, and the answer it exists for is visible before any click. Review question for every card: "What can the member learn before they click?"

**Page.** The heading "Profile" is the strongest heading on the page, with no subtext under it (`docs/design/DESIGN.md`). The cards show what kind of account this is: the number format, the valid-until line and which settings rows appear. If `active: false`, the inactive notice sits directly under the heading (copy below).

- **Laptop (from `md`, 768 px):** the content is centred, up to 56 rem (`max-w-4xl`). Your details and Paying at the till sit side by side at equal height; My settings spans the full width underneath. An organ has no till card, so Your details spans the width.
- **Phone:** the three cards stack in this order: Your details, Paying at the till, My settings.

Every card title uses `CardTitle` defaults. Inside a card, the information the person came for gets the most emphasis. Filled (primary) buttons are only for deliberate actions such as changing a PIN. Touch targets stay at least 44 px. No icons beyond chevrons and what was already there.

**Card "Your details": whose account is this?**

- Two ordinary lines of text, not a label/value list: the name, slightly emphasised, then the email as body text. A missing email reads "No email address on file. …" in its place.
- Local accounts get a third line: "Valid until January 26, 2027". An expired account cannot pay, so the date belongs up front.
- A quiet "View account details" button (a disclosure with `aria-expanded` and a chevron) expands in place. Behind it: the nickname (when set), "Balance below €0.00" with its "only the administration" help, the age check with its source help, for local accounts how to extend the account, and the source note naming whom to contact for corrections (the GEWIS secretary for members, the financial contact for everyone else).
- The till number is not here. It is shown once, in the till card. A member never sees `E{id}` anywhere.

**Card "Paying at the till": what do I type at the till?**

- The number is the easiest value on the page to spot: large, semibold, tabular figures. `{memberId}` for members, `E{id}` for everyone else. Its accessible label is "Member number" for members and "Number" for others.
- One short instruction under the number: "Type this number and your PIN." for members, "Press E first, then type {id} and your PIN." for E-numbers, with the real id.
- The actions sit together: "Unlink card" (outline, quieter, with its confirmation) and "Change PIN" (primary). When the card is wide enough, they sit to the right of the number and instruction, aligned to the instruction; otherwise they fill the row under it. A button never floats alone in an empty row. The success status ("Your PIN has changed. …", "Card unlinked.", "No card is linked to your account.") stays in the card under the actions until the next PIN or card action.
- "Change PIN" opens a centred dialog on laptop and a bottom sheet on phone (`DialogContent layout="sheet"`). Focus returns to the button when it closes.

**Card "My settings": what did I choose?**

Each setting is one row: a familiar name on the left and a plain-language answer on the right, so the person reads each current choice before deciding to change it. On laptop names and values line up in two columns; on phone the value sits under the name.

- The whole row is the control: a button with `aria-expanded` and a chevron. The row text lines up with the card title; the hover and focus highlight is padded around the text with a negative margin, so the text does not shift.
- Collapsed rows have a fixed height (64 px on phone, 56 px on laptop). A value that does not fit ends in an ellipsis, because the row opens the full text.
- **Laptop:** a row expands in place under its value, so the person watches the summary change as they choose. One row is open at a time.
- **Phone:** a row opens its controls in a bottom sheet titled with the setting name; the summary updates behind it. Closing the sheet returns focus to the row.

Rows, in order, each shown only when its gating in section 4 says so:

1. **Email receipts.** The value is one of four answers built from the two preference rows (own purchase, charged by someone else): "Never", "Only when someone else charges me", "Only for my own purchases", "Always". Expanded, it is a radio group with those answers and the always-sent line under it. Choosing an answer sends `PATCH` only for the preference rows that change. While saving, the group is busy and ignores another choice. If a `PATCH` fails, the summary and the radio show what the server actually saved, with the save-failure copy under the group: one choice can change two rows, so a partial save shows the in-between answer, not the chosen one and not the old one. Without a row for a type, the answers that need that type are left out (D3); without the update grant, the radio group is disabled. While the preferences load, the value is a placeholder; if they fail, the value is "Could not load" with "Try again", at the same row height.
2. **Data use.** For types with the consent grant, the value is "Wrapped and statistics on" or "... off". Expanded: the consent switch (with its confirm on turning off), a divider, then a "Your data" block with the self-service "Download my data" button (for `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN` with `get:own:UserDataExport:*`, saving `sudosos-personal-data-YYYY-MM-DD.json` with inline pending, downloaded status, and error states) and the account closure copy with a "Request a payout" link to `/payouts` for accounts that may open that page (`canOpenPayouts`), then a muted footer: the terms line, then the links "Read the terms" and "Privacy statement" side by side. A failed terms read stays inside this row. Types without the consent switch get a row named "Privacy" instead, valued "Download your data or close your account" when export is allowed or "Request your data or close your account" otherwise, which opens the matching "Your data" block and the terms line when it applies.
3. **Password**, for local accounts with the grant only. The value is "For signing in with your email". The row opens the "Change password" dialog (centred on laptop, sheet on phone) instead of expanding; focus returns to the row. "Your password has changed." shows under the row afterwards.
4. **Colour theme**, shown only when the user belongs to at least one active organ with a known non-default theme in `AuthenticationResponse.organBranding` (PR #357). The value is the current theme name (or a placeholder while `GET /users/:id/settings` loads, or "Could not load" with "Try again" on failure). Expanded: only the unlocked swatches (`SudoSOS red` plus the user's active themed organs, ordered `fraternity` before `committee`, then ascending `organId`; `beta-blue` is not offered unless an organ is assigned it). Picks save to `PATCH /users/:id/settings` (`themeChoice`: `auto`, `default`, or `organ`), update optimistically, roll back with the save-failure copy on error, and sync automatically across Wallet and Backoffice. Under the swatches: a muted note when automatic, or "Use automatic ({theme})" when overridden. Signing out resets the active theme to `sudosos-red`, and leaving a chosen organ falls back to `auto`.
5. **App version**, only in the trial build. The value is "Beta enabled" or "Beta disabled". Expanded: one sentence saying what the setting does (what turning it off or on changes), then the "Disable beta" or "Enable beta" button under it.

**Loading, failure and size.** Every card keeps its size from loading to loaded at phone and laptop widths, for each account kind, including the side-by-side pair. Static text (titles, row names, the "View account details" button, the member's till instruction) is real while loading; only values that come from the profile are placeholders, and one "Loading profile" status is announced. When the profile itself fails, Your details shows "Your profile could not be loaded." with "Try again", the till card and the type-dependent rows are hidden, and the Privacy, Colour theme and App version rows stay.

Change PIN, change password and change email open a dialog (`layout="sheet"` below `sm`), so the form never pushes the page. Switches and radio groups save on change, show progress inline, and roll back with an inline error on failure.

### 5b. Proposed EN copy

`{financialEmail}` is the value the footer already uses (`import.meta.env.WALLET_FINANCIAL_RESPONSIBLE`, built from `FINANCIAL_RESPONSIBLE` or `VITE_APP_TREASURER_EMAIL`, `apps/wallet/vite.config.ts:9-16`, fallback in `layouts/WalletFooter.tsx:25`). Stage B moves that resolution into one helper shared by footer and profile. `{secretaryEmail}` (the GEWIS secretary, N2) and `{privacyEmail}` (the GDPR address, N5) are new build variables resolved the same way: `VITE_APP_SECRETARY_EMAIL` and `VITE_APP_PRIVACY_EMAIL`, set in the deployment's env file like `VITE_APP_TREASURER_EMAIL`. A build without one fails, as for the treasurer address. The values are `secretary@gewis.nl` and `privacy@gewis.nl`.

| Where | Copy |
|---|---|
| Details lead lines | The full name, then the email address, each as one line. No labels. |
| Valid until (lead line, local) | "Valid until {date}". Dates use the wallet's long format: "January 26, 2027" in English, "26 januari 2027" in Dutch, in Amsterdam time. |
| Disclosure | "View account details" |
| Source note, `MEMBER` | "Your name, email and age check come from the GEWIS member administration. To change them, contact the GEWIS secretary at {secretaryEmail}. Changes show here after your next GEWIS sign-in, or within a day." |
| Source note, other types | "Only the SudoSOS administration can change these details. Email {financialEmail}." |
| Nickname (when set) | "Nickname" + value, read-only, help text: "Only the administration can change this." |
| Empty email | "No email address on file. You will not get receipts or reminders until one is added." in place of the email line |
| Extending a local account | "To extend your account, email {financialEmail}." Behind the disclosure, under the details. |
| Balance below €0.00 | "Allowed" / "Not allowed", help text: "Only the administration can change this." |
| Age check | "18 or older" / "Not confirmed", help text for `MEMBER`: "This comes from the GEWIS member administration." For every other type: "Only the administration can change this." |
| Inactive notice, `MEMBER` | "Your account is inactive. You can see your history and pay off a debt, but you cannot buy at the till or add money. If this is wrong, email {financialEmail}." (N9) |
| Inactive notice, local | "Your account is inactive since {expiryDate}. You can see your history and pay off a debt, but you cannot buy at the till or add money. To reactivate it, email {financialEmail}." Only when the expiry date has passed. |
| Inactive notice, other non-members | Every other type (invoice, organ), and a local account whose expiry date has not passed: "Your account is inactive. You can see your history and pay off a debt, but you cannot buy at the till or add money. To reactivate it, email {financialEmail}." |
| Till number label | Accessible only: "Member number" (`MEMBER`) / "Number" (others) |
| Till instruction | `MEMBER`: "Type this number and your PIN." Others: "Press E first, then type {id} and your PIN." (N7) |
| Change PIN dialog | Title "Change PIN". Fields "New PIN", "Repeat new PIN" (`inputmode="numeric"`, `autocomplete="new-password"`). Errors: "Use exactly 4 digits." / "The PINs do not match." Button "Change PIN". Success: the dialog closes, focus returns to "Change PIN", and a status in the till card says "Your PIN has changed. Use it at the till from now on." The status stays until the next PIN or card action. There is no toast: `@sudosos/ui` has none and the wallet bans timers. |
| Unlink card | Button "Unlink card". Confirm: "Unlink your NFC card? You can no longer pay by tapping it until you link a card again at the till." Buttons "Unlink" / "Cancel". Success: "Card unlinked." When none: "No card is linked to your account." |
| Settings card | Title "My settings" |
| Email receipts row | Name "Email receipts". Values and radio answers: "Never" (both off), "Only when someone else charges me" (charged by someone else on), "Only for my own purchases" (own on), "Always" (both on). Under the answers: "We always email you about debt, fines, inactivity costs, account expiry and sign-in changes." No not-ready state: the backend creates missing rows on the first read (`BE-notification-preference-rows`, fixed in #331). |
| Email receipts load failure | Value "Could not load" with the button "Try again", in the row. |
| Data use row | Name "Data use". Value "Wrapped and statistics on" / "Wrapped and statistics off". |
| Privacy row (no consent switch) | Name "Privacy". Value "Download your data or close your account" (when `showDataExport`) or "Request your data or close your account" (otherwise). |
| Password row | Name "Password". Value "For signing in with your email". |
| Colour theme row | Name "Colour theme". Hidden when no organ theme is unlocked. Value: the active theme's name, such as "GEPWNAGE yellow" or "Grolsch green" ("Could not load" + "Try again" on settings load failure). Under the unlocked swatches: "Picked automatically from your organs." when automatic, or button "Use automatic ({theme})" when overridden. |
| App version row | Name "App version". Value "Beta enabled" / "Beta disabled". Expanded: "You are using the beta version of SudoSOS. Turning it off takes you back to the current version." / "The beta version of SudoSOS has the newest features and can still have rough edges. You can switch back at any time.", then button "Disable beta" / "Enable beta". |
| Change password dialog | Title "Change password". Fields "New password", "Repeat new password". Rule line under "New password": "At least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol."; a weak password shows it as the error and keeps what was typed. Mismatch: "The passwords do not match." Button "Change password". Success: the dialog closes, focus returns to the Password row, and a status under the row says "Your password has changed." For now there is no "Current password" field; it returns, with "Your current password is not correct.", when the backend checks it (`BE-credential-guards`, N4). |
| Change email dialog (S12) | Title "Change email". Field "New email". Help: "You sign in with this address and we send your receipts and reminders to it." Success: "Your email has changed. Sign in with {email} from now on." |
| Consent switch | Label (same string as the ToS gate): "Allow SudoSOS to use my purchase history for statistics, such as SudoSOS Wrapped and organ rankings." Confirm on turning off: "Stop using your purchase history? Your SudoSOS Wrapped will be deleted. You can turn this on again later." Buttons "Stop" / "Keep". |
| ToS line | "Terms of Service: version {version}, accepted on {date}." Links "Read the terms" and "Privacy statement" under it. Muted and smaller than the copy above, at the bottom of the Data use row. |
| ToS load failure | "The terms could not be loaded." Button "Try again", which reloads only the terms. Same place as the ToS line; the "Read the terms" link stays. |
| Export and closure | Small title "Your data". When `showDataExport`: "Download a copy of the personal data SudoSOS holds about you as a JSON file.", outline button "Download my data" (status "Your data has been downloaded.", error "Your data could not be downloaded. Check your connection and try again."), then "Want to close your account? Email {privacyEmail}. An account can only be closed when its balance is €0.00." Otherwise: "Want a copy of your data, or close your account? Email {privacyEmail}. An account can only be closed when its balance is €0.00." After either sentence about €0.00 comes the link "Request a payout" ("Uitbetaling aanvragen") to `/payouts`, only when the session may open that page (`canOpenPayouts` in `apps/wallet/src/layouts/route-access.pure.ts`). Footer link "Privacy statement" (to `https://gewis.nl/association/regulations/privacy-statement`), always shown, also for accounts without terms. |
| Load failure | "Your profile could not be loaded." Button "Try again". |
| Save failure (any) | "That did not save. Check your connection and try again." The form keeps what was typed. |

NL for the new copy: "Je gegevens", "Accountgegevens bekijken", "Geldig tot {date}", "Betalen aan de kassa", "Lidnummer" / "Nummer", "Typ dit nummer en je pincode.", "Druk eerst op E, typ dan {id} en je pincode.", "Pincode wijzigen", "Pas ontkoppelen", "Mijn instellingen", "Bonnen per e-mail" with "Nooit", "Alleen als iemand voor mij afrekent", "Alleen voor mijn eigen aankopen", "Altijd", "Gegevensgebruik" with "Wrapped en statistieken aan" / "... uit", "Privacy" with "Gegevens downloaden of account sluiten" / "Gegevens opvragen of account sluiten", "Mijn gegevens downloaden", "Je gegevens zijn gedownload.", "Wachtwoord" with "Voor inloggen met je e-mailadres", "Kleurthema", "App-versie" with "Bèta ingeschakeld" / "Bèta uitgeschakeld".

## 6. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/wallet/profile.spec.ts`, named `<ID>: <title>`. Fixtures go in `backend/cli/scenario/wallet-profile.ts` (section 7). Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC (`rbac/role-manager.ts:81`). A `MEMBER` signs in with `arrange-user --test-login`, since the verify backend has no GEWIS Web. The tests run at 1280 px unless a step says otherwise.

| Scenario | Story | What the member sees | Backend proof |
|---|---|---|---|
| **S1: A GEWIS member sees their details and learns where to change them** | Member Anna Jansen (`arrange-user --type MEMBER --test-login`, then `profile-member --member-id 7001`) opens `/profile`, then opens "View account details". | Before any click: her name and email as plain lines, nothing under the "Profile" title, and 7001 as the large "Member number" in Paying at the till with "Type this number and your PIN." Behind the disclosure: the GEWIS source note with the secretary's address. No control edits name or email. Her SudoSOS user id appears nowhere on the page, so she cannot mistake it for her number. | Reads only: `GET /users/:id`, `/tos`, preferences. |
| **S2: A local account holder sees which details only the administration can change** | A local account whose validity ends in 40 days (`profile-local --expires-in-days 40`) opens `/profile`, then opens "View account details". | "Valid until <date>" before any click, and `E{id}` as the large number with "Press E first, then type {id} and your PIN." Behind the disclosure: "To extend your account, email …" with a mail link to the financial contact, "Balance below €0.00: Not allowed" and the administration source note. | Reads only. |
| **S3: A member changes their PIN and the new one works** | Member with PIN 2468, on a 390 px phone, opens "Change PIN", enters 1357 twice, saves. | The form is a bottom sheet. The sheet closes; a status says the PIN changed; focus returns to "Change PIN". | `PUT /users/:id/authenticator/pin` 204. `inspect-credentials --pin 1357` matches, `--pin 2468` does not. |
| **S4: A PIN that is not four digits is refused before it is sent** | Member enters `12a4`, then `123`, then 1357 and 1358. | "Use exactly 4 digits." twice, then "The PINs do not match." Nothing is saved. Exists because the backend accepts `-123` and `0x1F`. | No `PUT` request was made; `inspect-credentials --pin 2468` still matches. |
| **S5: A local account holder changes their password and signs in with it** | `LOCAL_USER` Lotte opens the Password row ("For signing in with your email"), which opens "Change password". She tries `password`, which is too weak, then `Str0ng!Pass` twice. Then she signs out and in again. There is no current-password step until `BE-credential-guards` adds the check. | The dialog has no "Current password" field. The weak one shows the rule line as the error and stays in the field. The second try saves: the dialog closes, "Your password has changed." shows under the row and focus returns to the Password row. Her old password is refused; the new one lands her on `/`. | First attempt sends no `PUT`; second `PUT .../authenticator/local` 204; `inspect-credentials --password Str0ng!Pass` matches; `POST /authentication/local` 403 with the old password, 200 with the new. |
| **S6: A GEWIS member sees no sign-in section** | Member opens `/profile`. She knows she signs in with GEWIS, so the page does not repeat it. | No Password row and no password field. In the Data use row, the terms line sits below the export and closure copy. | Reads only. |
| **S7: A member turns on receipts by email and sees what is always sent** | Member with preference rows (`profile-preferences`) opens Email receipts, which reads "Never", and picks "Only for my own purchases". Reloads. | The row reads "Only for my own purchases" at once and after the reload. The always-sent line is under the answers; there is no answer for debt or fines. | One `PATCH /user-notification-preferences/:id` 200, for the own-purchase row only; `inspect-preferences` shows `TransactionNotificationSelf` enabled, `ChargedByOther` disabled. Relies on `BE-notification-preference-schema` (fixed in #331). |
| **S8: Withdrawing consent asks first, and giving it again does not** | Member Anna gave consent when she accepted the terms. The Data use row reads "Wrapped and statistics on". She opens it, turns the switch off and presses "Keep", turns it off again and presses "Stop", then turns it on again. | "Keep" leaves the switch on and focus on it. "Stop" turns it off and the row reads "Wrapped and statistics off". Turning it on asks nothing. The switch stays on after a reload. The Wrapped deletion is proven by `S8` of `wallet/wrapped`. | "Keep" sends no `PATCH`. "Stop" sends `PATCH /users/:id { extensiveDataProcessing: false }` 200, then `GET /authentication/refreshToken`; `inspect-user` shows `extensiveDataProcessing: false` and the stored token's claim is `false`. Turning on sends `true` and `inspect-user` shows `true`. |
| **S9: A member unlinks a lost card** | Member with card `04A1B2C3` (`profile-nfc`) unlinks it, then tries again. | "Card unlinked." Second time: "No card is linked to your account." | `DELETE .../authenticator/nfc` 204, then 403 `No saved nfc`; `inspect-credentials` shows no card. Relies on the `delete:own:Authenticator:nfcCode` grant from `BE-rbac-empty-attributes` (N3). |
| **S10: An inactive member can still read and use their profile** | Alumnus (`arrange-user --type MEMBER --test-login --inactive`) opens `/profile` and changes their PIN. | The inactive notice under the heading; all three cards are there and work. | PIN `PUT` 204 despite `active: false`. |
| **S11: An invoice account sees only what applies to it** | `INVOICE` account with an admin-set password (`arrange-user --type INVOICE --test-login`) opens `/profile` and opens the Privacy row. | Details read-only, "Paying at the till" with `E{id}`, a "Privacy" row instead of Data use, with no consent switch, no terms line and no "Request a payout" link, and no Password row. | Reads only. Proves `can()` gating: `INVOICE` has `Buyer` but not `AuthorizedBuyer` or `Local User`. |
| **S12: A local account holder changes their email and signs in with it** | `LOCAL_USER` changes email to `new@sudosos.test`, signs out and in with it. | Success copy names the new address; sign-in works with it. A malformed or taken address is refused with the backend's message. | `PATCH /users/:id { email }` 200; then 400 for both bad cases. Requires `BE-local-email-change`. |
| **S13: The profile shows placeholders while it loads and does not move** | Member opens `/profile` while `GET /users/:id` is held. | Card titles, row names and the till instruction are real; values that come from the profile are placeholders; one "Loading profile" status. When the data arrives no card moves. Reduced motion stops the pulse. | Reads only. The test holds the request and releases it. |
| **S14: A failed save keeps what the member typed** | The PIN `PUT` fails once with a 500 (route intercept). | The dialog stays open with both fields filled and the save-failure copy; a second try succeeds. | One failed, one 204. |
| **S15: Unlocked organ themes auto-apply by tier, persist via user settings, and sync across Wallet and Backoffice** | First, a member with no themed organs sees `sudosos-red` and no Colour theme row. Then a member in a committee (`BAC`, `grolsch-green`) and a fraternity (`GEPWNAGE`, `gepwnage-yellow`) signs in: fraternity wins automatically (`gepwnage-yellow`), only `SudoSOS red`, `GEPWNAGE yellow`, and `Grolsch green` appear in the picker. Picking `Grolsch green` recolours at once, persists across reload (including after clearing `localStorage.sudosos_theme`) and on `/backoffice`. Picking `SudoSOS red` saves `default`, clicking "Use automatic" returns to `gepwnage-yellow`, and signing out resets to `sudosos-red`. | No `/settings` request for a member with no themed organs; `PATCH /users/:id/settings` 200 with `{ themeChoice: { mode: 'organ', organId } }`, `{ mode: 'default' }`, and `{ mode: 'auto' }`; `GET /users/:id/settings` restores the saved choice. |
| **S16: A member reads when they get a receipt before opening anything** | Member whose own-purchase receipts are on (`profile-preferences`, then one `PATCH` with her token) opens `/profile` and opens nothing. Then she picks "Always". | The Email receipts row reads "Only for my own purchases" while it is collapsed. "Always" turns on only the missing type; the row reads "Always", also after a reload. Exists because the old switches made her open a card and decode two switches to learn the answer. | The pick sends one `PATCH`, for `ChargedByOther`; `inspect-preferences` shows both enabled. |
| **S17: A receipts choice that only partly saves shows what was saved** | Member with both receipts off picks "Always"; the `PATCH` for the charged-by-someone-else row fails with a 500 (route intercept). | The row and the radio group read "Only for my own purchases", the answer the server actually holds, with the save-failure copy. They read neither "Always" (what she chose) nor "Never" (what she had). | Two `PATCH` requests, one 200 and one 500; `inspect-preferences` shows `TransactionNotificationSelf` enabled and `ChargedByOther` disabled. |
| **S18: A member downloads a copy of their personal data** | Member Anna (with member number 7001 and a linked NFC card) opens "Data use", sees the "Request a payout" link beside the €0.00 rule, and presses "Download my data". First the export request fails once with a 500 (route intercept); then she presses it again and it succeeds. | On the failure, an alert says "Your data could not be downloaded. Check your connection and try again." and no file downloads. On the second try, a JSON file named `sudosos-personal-data-YYYY-MM-DD.json` downloads, the alert clears, and a status says "Your data has been downloaded." | First `GET /users/:id/export` 500, second 200; downloaded JSON parses cleanly and contains Anna's profile (`email`, `memberId: 7001`), `authenticators.nfc: true` (without any secret code or hash), `balance`, `termsOfService`, `transactions`, and `transfers`. |

Proof screenshots: S1 and S2 at 1280 px and 390 x 844, S1 in Dutch dark mode at 320 px with a long name, the PIN dialog as a sheet at 390 px, the consent confirm at 1280 px and as a sheet at 390 px, the receipts row open at 1280 px (`profile-s16-receipts-laptop.png`) and the receipts sheet at 390 px.

## 7. API & Data Contract

- **Reads (`packages/api/src/domains/profile.ts` and `domains/settings.ts`):** `useProfile(id)` on `getIndividualUserOptions`; `useTosStatus(id)` on `getUserTosOptions`; `useEmailPreferences(id, { enabled })` on `getAllUserNotificationPreferencesOptions({ query: { userId: id } })`, relying on the default page of 25 that holds all 18 types on the one `EMAIL` channel (`BE-notification-preference-pagination`), requested only when the Email receipts row shows (without `userId` the policy falls back to `all` and answers 403, `controller/user-notification-preference-controller.ts:214-229`), filtered client-side to the two optional types (never the `enabled`/`isMandatory` query filters, which parse `"false"` as `true`, `service/user-notification-preference-service.ts:84-85`); `useSessionTheme` + `useUserSettings(id, { enabled })` on `getUserSettingsOptions`, requested only for authenticated hydrated sessions with at least one unlocked non-default organ theme and `get:own:User:settings`. Default `staleTime`; no money here.
- **Writes and on-demand actions (shipped):** `useChangePin`, `useUnlinkCard`, `useChangePassword` (`PUT /users/:id/authenticator/local`) and `useSetConsent` (`PATCH /users/:id { extensiveDataProcessing }`) invalidate `getIndividualUserQueryKey`; `useSetEmailPreference` invalidates the preferences key; `useSaveThemeChoice` (`PATCH /users/:id/settings { themeChoice }`) updates `getUserSettingsQueryKey` optimistically and rolls back on failure; `useExportUserData` (`GET /users/:id/export`) runs as a non-cached mutation on click so personal data is fetched fresh on demand and never cached in query state. None retries. `isNoCardLinked(error)` tells the 403 `No saved nfc` apart from a missing grant. `useSetConsent` then calls `GET /authentication/refreshToken`, so the session claims (the ToS gate's consent default) match the database (`specs/wallet/session.md` 1d.1).
- **Writes (later, with S12):** `useChangeEmail`, invalidating `getIndividualUserQueryKey` and then refreshing the session claims (top-bar name) like `useSetConsent`.
- **Form schemas (zod):** PIN `/^\d{4}$/` plus confirm; password mirrors `validator.isStrongPassword` defaults, shared with `packages/auth/src/schemas.ts`; email `z.string().email().max(64)`.
- **Client state:** none beyond forms, the open settings row and the laptop/phone switch (`matchMedia('(min-width: 48rem)')` through `useSyncExternalStore`); active theme synced via `useSessionTheme` (`@sudosos/api`) + `useApplyTheme` (`@sudosos/ui`), with `localStorage.sudosos_theme` kept only as a cold-boot anti-flash cache.
- **`@sudosos/ui` primitives:** `Switch` with a pending state, `ThemeSwatchGroup` (supporting an unlocked `themes` subset, `disabled`, and `pending` states) for the colour themes, and `RadioGroup` (Radix, 44 px rows, pending state) for the receipts answers, each with Storybook and a11y tests.
- **Receipts answer (`features/profile/hooks/receipts.pure.ts`):** the four answers map to the two preference rows; a choice sends `PATCH` only for the rows whose value changes, and the shown answer is rebuilt from what each row saved, so a partial save shows the in-between answer. Unit-tested, including partial failure.
- **Scenario CLI (`backend/cli/scenario/wallet-profile.ts`, on `next`):** `profile-member --email --member-id [--nickname]`, `profile-local --email --expires-in-days`, `profile-nfc --email --code`, `profile-preferences --email [--with-hello-world]` (creates this user's rows through `UserNotificationPreferenceService`), `profile-organ-theme --organ-name --theme [--tier committee|fraternity]` (sets an organ's theme through `OrganSettingsStore`), `inspect-credentials --email [--pin] [--password]`, `inspect-preferences --email`. Every command refuses to run outside `NODE_ENV=test`. `wallet/wrapped` has its own commands for Wrapped (`backend/cli/scenario/wallet-wrapped.ts`).

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-rbac-empty-attributes` | Blocker | `RoleManager.can` returns `true` when asked for no attributes and no permission matches (`rbac/role-manager.ts:110-122`). `DELETE /users/:id/authenticator/nfc` asks exactly that (`controller/user-controller.ts:191-196`), so any signed-in user, a till included, can unlink anyone's card. The unit test calls the own case "authorized" (`backend/test/unit/controller/user-controller.ts:1890-1907`). | Fix on `develop`: require a matching permission; grant `delete:own:Authenticator:nfcCode` to `Buyer` (N3). Fixed on `develop` in GEWIS/sudosos#327. |
| `BE-05` | Blocker (fixed) | `PATCH /users/:id` called `User.update` directly, skipping the Wrapped deletion in `UserService.updateUser`. | Fixed in PR #330, synced to `next`. |
| `BE-credential-guards` | Hardening | PIN, NFC, password, email and consent writes accept lesser (till) tokens, because routes without `lesser: false` allow them (`middleware/restriction-middleware.ts:89`; `controller/user-controller.ts:174-241`). None asks for the current PIN or password. No token is revoked afterwards. | Per N4: `lesser: false` on password, email and consent; the local password change takes and checks the current password; PIN changes ask no current PIN. `lesser: false` on PIN too, because the till never changes a PIN. NFC link and unlink keep accepting lesser tokens: the till's "Manage NFC" dialog sends them with the signed-in customer's lesser token. The token part is fixed in #189 (default deny, NFC opts in for the own account); the current-password check remains. |
| `BE-pin-format` | Hardening | The PIN check is `length === 4 && Number.isInteger(Number(p))`, so `-123`, ` 123`, `1e10`-style and `0x1F` pass (`controller/request/validators/update-pin-request-spec.ts`). A keypad cannot type them. | Require `/^\d{4}$/`. |
| `BE-pin-change-mail` | Hardening | `ChangedPin` is registered as mandatory with a template, but nothing sends it (`notifications/notification-registry.ts:42-46`; no `NotificationTypes.ChangedPin` sender in `src/`). | Send it from the PIN endpoint. |
| `BE-authenticator-status` | Hardening (fixed) | `get:own:Authenticator:*` is granted (`rbac/default-roles.ts:77-79`), and previously no endpoint reported whether a PIN, card or password existed. | Fixed in PR #374: added `GET /users/:id/authenticators` returning `{ pin, nfc, local, key, ldap }`. |
| `BE-local-email-change` | Hardening | `PATCH /users/:id` does not validate `email` (the validator runs on create only, `controller/request/validators/user-request-spec.ts:63-67`), checks no uniqueness, and asks no confirmation, although local login and reset look users up by email (`controller/authentication-controller.ts:292-294`; `service/authentication-service.ts:192-194`). A typo locks a local user out; a copied address can break another user's local login (`BE-09`). | Validate format and length (column is 64, `entity/user/user.ts:184-188`), reject duplicates, ideally confirm by mail. |
| `BE-notification-preference-schema` | Hardening | Swagger requires `userNotificationPreferenceId` in the PATCH body, but the id comes from the path and the route has no body model (`controller/request/user-notification-preference-request.ts:30-37`; `controller/user-notification-preference-controller.ts:76-79`). Mandatory rows can be toggled without effect. `enabled` and `isMandatory` filters parse `"false"` as `true` (`service/user-notification-preference-service.ts:84-85`). | Fix the typedef and validate the body; reject toggling mandatory types; parse booleans; regenerate `@sudosos/api`. Fixed in #331. |
| `BE-notification-preference-rows` | Blocker for the Email receipts row | Rows exist only after the 01:00 job (`cron.ts:118`; `service/user-notification-preference-service.ts:209-238`), so a new account has nothing to switch, and a new notification type appears a day late. | Create rows on user creation, or upsert on PATCH by type. Fixed in #331: rows are created on the first read. |
| `BE-notification-preference-pagination` | Hardening | `GET /user-notification-preferences` reads `take` and `skip` through `parseRequestPagination` but the JSDoc lists neither, so the generated client cannot pass them (`controller/user-notification-preference-controller.ts:92-122`). The default page of 25 holds all 18 types on the one EMAIL channel. | Document `take` and `skip` in the JSDoc and regenerate `@sudosos/api`. |
| `BE-mail-language` | Hardening | Mails are always English: `EmailChannel.send` passes no language and `Mailer.send` defaults to `Language.ENGLISH` (`notifications/channels/mail-channel.ts:85-87`; `mailer/mailer.ts:84-93`), while the `language` setting is stored but unused (`entity/user-setting.ts:21-38`). | Use the setting; then the wallet's language switch saves it (D4). |
| `BE-gdpr-self-service` | Feature (N5) | Self-service data export (`GET /users/:id/export`) shipped in PR #412; account closure request remains email-only (`DELETE /users/:id` refuses yourself, and ToS 3.8's one-year removal has no job). | Account closure remains under GEWIS/sudosos#28; the wallet offers self-service JSON download and points to the GDPR address for closure. |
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
| `N8` | Roles and committees are in the session but not shown. | Leave them out; the backoffice shows them. | Agent call |
| `N10` | Who is the page for? | Mostly local accounts; members mostly set their PIN and read synced details (section 0). | Maintainer, 2026-12-17 |
| `N9` | Every GEWIS Web login sets `active: true` (`gewis/gewis.ts:100-102`), and the wallet offers no other member login, so a member rarely sees the inactive notice; local accounts do. | Keep the notice for both; S10 uses a test login to reach the state. | Agent call |

### Decisions taken without a question (review in the PR)

- **D1.** The page reads `GET /users/:id`, not JWT claims, and refreshes the session after writes that change claims.
- **D2.** The wallet never edits names, `canGoIntoDebt`, `ofAge`, type, expiry or roles, even for admins whose `can()` allows it. `LOCAL_ADMIN` email stays read-only here.
- **D3.** Only the two receipt types make up the Email receipts answer; unknown optional types (such as `HelloWorld`) stay hidden.
- **D4.** Language stays in the top bar and is not saved to the backend until `BE-mail-language` makes it matter.
- **D5.** The colour theme is unlocked from `AuthenticationResponse.organBranding` and synced to the backend via `themeChoice` (PR #357); `dashboardTheme` stays left to the legacy dashboard. `beta-blue` CSS tokens remain in `@sudosos/ui` for any organ assigned `theme: "beta-blue"`, but `beta-blue` is not offered as a hardcoded user swatch.
- **D6.** Wrapped and payouts are separate slices.

## 10. Proposed board cards (SudoSOS v2)

Not created; the maintainer creates them.

**Backend (`develop`)**

| Card | Scope | Depends on |
|---|---|---|
| Fix RBAC checks without attributes | `BE-rbac-empty-attributes`; `delete:own:Authenticator:nfcCode` grant for members (N3). Fixed on `develop` in GEWIS/sudosos#327. | none |
| Delete Wrapped when consent is withdrawn by PATCH | `BE-05`, shipped in #330 | none |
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
| Choose email receipts | S7, S16, S17 | preference API card |
| Give or withdraw data-processing consent | S8. The Wrapped deletion is checked in `wallet/wrapped` | profile card |
| Unlink an NFC card | S9 | RBAC card; sign-in methods card (to hide the button when no card) |
| Change email for local accounts | S12 | email validation card |
| Pick a colour theme | S15 | profile card |
