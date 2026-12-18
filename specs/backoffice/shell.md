# Slice Spec: `backoffice/shell`

- **App:** `backoffice` | **Domain:** Operations (shared frame for all six domains) | **Wave:** `3` (prerequisite micro-slice) | **Status:** `Approved` (Stage A questions answered 2026-12-18)
- **Baseline:** `next` (`d3616ac1`). Backend citations below are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/root-controller.ts` (`/ping`), `controller/authentication-controller.ts` (`POST /local`), `gewis/controller/gewis-authentication-controller.ts` (`GET /gewisweb`, `POST /GEWIS/LDAP`), `controller/authentication-secure-controller.ts` (`GET /refreshToken`). Read-only context: `rbac/default-roles.ts`, `rbac/role-manager.ts`, `service/authentication-service.ts`.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (Accounts and user types, RBAC), `specs/wallet/session.md` (session lifecycle, maintenance, GEWIS Web; this slice reuses all of it), `docs/admin-access-keycloak.md` (later change to admin sign-in).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`) on 2026-12-18 against `next@d3616ac1`. Its findings were re-checked and folded into sections 0, 2, 5, 6, 7 and 8.

> Quarantine: written from backend code, backend docs and `specs/` only. Nothing under legacy `frontend/` was opened.

## 0. Intent and approach

The backoffice is where committees, the treasurer and the SudoSOS admins do their work. This slice builds the frame every backoffice slice plugs into: sign-in, access, the section navigation, the landing page and the link back to the wallet. It ships no section of its own.

**What exists today.** `apps/backoffice` renders one placeholder card at `/backoffice/` (`apps/backoffice/src/features/shell/views/BackofficeHomeView.tsx`). It restores no session, has no route groups and no guards, and does not load the `@sudosos/auth` translations. Everything the shell needs for sessions already exists in `@sudosos/api` and `@sudosos/auth` from `wallet/session`: `restoreSession`, `useSession().can()`, `useLocalLogin`, `useGewisLdapLogin`, `useMaintenance`, `useLogout`, `LocalLoginForm`, `GewisLdapLoginForm`, `GewiswebSignInButton`, `MaintenanceNotice`.

**Who gets in.** Access is decided per section, not per account. Each section declares the permission its own endpoints check, and a user can use the backoffice when at least one section is visible to them. A coarser rule does not work, because every member already holds permissions outside the `own` scope:

- The default `User` role grants `authenticate:organ:User:pointOfSale` to every account type except tills and integrations (`rbac/default-roles.ts:60-72`).
- `AuthorizedBuyer` grants `create:all:Transaction` and `create:all:StripeDeposit` to every `MEMBER` and `LOCAL_USER` (`rbac/default-roles.ts:152-166`).

So "has some `organ` or `all` permission" would let every member in. A fixed list of admin permissions would have to be kept up to date by hand, and every new user-level permission would slip through it.

**Committees.** Any member of an `ORGAN` account gets the `Seller` role on every sign-in (`rbac/role-manager.ts:148-161`). That role grants organ-scoped product, container, balance, transaction, transfer and payout permissions, plus `get:all` on `User`, `Product`, `Container` and `PointOfSale` (`rbac/default-roles.ts:264-305`). Committee members are therefore backoffice users. They see the sections their permissions allow (N1). Two limits the sections must know about:

- Organ write permissions on products and containers only work when the organ has `productSelfService`, which is off by default (`controller/product-controller.ts:432`, `:452`; `controller/container-controller.ts:358`, `:378`). A section can pass `can()` and still get a 403.
- Members of a deleted organ keep `Seller`: `getUserOrgans` filters on type only (`rbac/role-manager.ts:135-139`), and the LDAP sync soft-deletes an organ but keeps its memberships (`service/sync/user/ldap-sync-service.ts:113-131`) (`BE-seller-deleted-organ`).

## 1. User Stories (Parity Checklist)

- [ ] An admin signs in on `/backoffice/login` and lands on the backoffice home (`S1`).
- [ ] A signed-out visitor who follows a backoffice link signs in and comes back to that link (`S2`).
- [ ] A member without backoffice permissions sees that they have no access and can go to the wallet (`S3`, lands with the first section, D1).
- [ ] A committee member sees only the sections their organ permissions allow (`S4`, lands with the first section, D1).
- [ ] During maintenance, admins who may bypass it can still sign in; everyone else sees the maintenance notice (`S5`).
- [ ] A user who has not accepted the terms of service accepts them in the wallet and comes back to the backoffice (`S6`).
- [ ] Signing out in the backoffice signs the wallet out too, and the other way round, in every open tab (`S7`).
- [ ] "Go to Wallet" opens the wallet signed in as the same user (`S8`).
- [ ] A GEWIS member signs in with GEWIS Web from the backoffice and comes back to the backoffice (`S9`).
- [ ] When the session cannot be checked, the backoffice says so and offers a retry; it never claims the user has no access (`S10`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | **Public:** `/backoffice/login` uses only pre-auth routes: `GET /ping`, `GET /authentication/gewisweb`, `POST /authentication/local`, `POST /authentication/GEWIS/LDAP`. **Signed in:** everything else. The shell itself only calls `GET /authentication/refreshToken`: once at boot (`restoreSession`), and again from `SessionProvider` when that boot refresh failed (up to three attempts, then on focus and reconnect). Each section loads its own data. | `index.ts:231` (`/ping`, before auth), `:165-184` (auth mounts, set up at `:259`), `:186-187` (`TokenMiddleware`), `:289` (`AuthenticationSecureController`); `packages/api/src/restore-session.ts:46-50`; `packages/api/src/session.tsx:246-273`; `packages/api/src/query-client.ts:5-10` |
| **RBAC permissions** | The shell checks no permission itself. Each section declares the check its endpoints use, for example `get:all:Balance` (D9). `overrideMaintenance` is `override:all:Maintenance:*`, which only `Super admin` (`LOCAL_ADMIN`) holds by default. | `rbac/default-roles.ts:207-212`; `service/authentication-service.ts:564-571` |
| **Allowed `UserType`s** | Any signed-in account except `POINT_OF_SALE` and `INTEGRATION`, and never a token with a `posId` (a till's lesser token) (D8). Whether the account sees anything depends on its sections. In practice: `LOCAL_ADMIN`, `MEMBER`s with LDAP-synced roles, and committee members. Local sign-in has no type filter and an admin can set a local password on any type, so `ORGAN`, `INVOICE`, `VOUCHER`, `POINT_OF_SALE` and `INTEGRATION` sessions can exist; these types get terms status `NOT_REQUIRED`. An `ORGAN` account signed in as itself gets no `Seller` role. | `entity/user/user.ts:83-92`; `controller/authentication-controller.ts:292-312`; `controller/user-controller.ts:220-227`, `:753-761`; `service/user-service.ts:376`; `middleware/restriction-middleware.ts:36-41` |
| **`active: false` behavior** | Allowed. Sign-in, refresh and the token middleware never check `active`. Roles follow the account type, so an expired `LOCAL_ADMIN` (only set to `active: false`) keeps `Super admin` and `overrideMaintenance` (N5). | `middleware/token-middleware.ts` (checks `deleted` only); `service/user-expiry-service.ts:45-66`; `rbac/role-manager.ts:147-152`; `specs/wallet/session.md` 1a |
| **`acceptedToS: NOT_ACCEPTED`** | Sent to the wallet's `/tos?next=/backoffice/...` with a full page load. Accepting and the mandatory `/refreshToken` happen there (`wallet/session` S3), then the wallet returns to `next` with a full page load. The terms check also applies to override tokens, and status is checked against the current version (N4). | `middleware/restriction-middleware.ts:114-119`; `service/terms-of-service-service.ts:76-83`; `apps/wallet/src/layouts/route-access.pure.ts:12`, `:29-32`, `:42-46` |
| **`deleted: true` behavior** | Sign-in fails with the same message as a wrong password. A stored token of a since-deleted user is rejected (`403 Invalid token supplied.`) at boot and the session is cleared. | `controller/authentication-controller.ts:292-301`; `middleware/token-middleware.ts` |
| **Maintenance mode (`503`)** | `GET /ping`, `POST /authentication/local` and `POST /authentication/GEWIS/LDAP` stay available to everyone. GEWIS Web (`GET`/`POST /gewisweb`) answers `503` for everyone, admins included, because it runs before the token middleware. Sessions without `overrideMaintenance` see only `MaintenanceNotice` and keep their token. Sessions with it see a maintenance banner and the normal backoffice. A non-override sign-in completed during maintenance is discarded by `@sudosos/api` (`MaintenanceModeError`). By default only `LOCAL_ADMIN` holds the override; a `MEMBER` admin signing in with LDAP is turned away unless an LDAP-synced role carries it (N6). The permission check runs before the maintenance check, so a user without the permission gets 403, not 503: the shell detects maintenance from `/ping` only. | `controller/root-controller.ts:57-61`; `controller/authentication-controller.ts:111-116`; `gewis/controller/gewis-authentication-controller.ts:84-100`; `rbac/default-roles.ts:207-212`; `controller/base-controller.ts:84-88`; `packages/api/src/session.tsx:150-153` |
| **Client-enforced-only rules** | (1) A section is shown and opened only when its own check passes, including the attribute the endpoint asks for (D9). (2) Permissions come from the hydrated session, never from the JWT, which holds role names only (D6). (3) Till and integration sessions are refused (D8). (4) `next` stays inside `/backoffice` (D7). | `service/authentication-service.ts:218-229`; `packages/api/src/rbac.ts:17-18`; `specs/wallet/session.md` 1d.2 |

### 2a. Endpoints

| Endpoint (`/v1`) | JWT | Maintenance | Backoffice use | Evidence |
|---|---|---|---|---|
| `GET /ping` | None | Allowed | Maintenance probe on the login page, after sign-in and after any `503`. | `controller/root-controller.ts:57-61` |
| `GET /authentication/gewisweb` | None | 503 for all | Public token for the GEWIS Web button. Empty body hides the button. | `gewis/controller/gewis-authentication-controller.ts:84-88` |
| `POST /authentication/local` | None | Allowed | Local accounts, including `LOCAL_ADMIN` (D2). | `controller/authentication-controller.ts:111-116` |
| `POST /authentication/GEWIS/LDAP` | None | Allowed | GEWIS account name and password; works during maintenance. A first sign-in creates a `MEMBER` with `NOT_ACCEPTED` terms; AD accounts without a member number are refused. An LDAP outage answers the same `403 Invalid credentials.` as a wrong password (`BE-ldap-outage`). Cannot run under `pnpm verify` (no LDAP server). | `gewis/controller/gewis-authentication-controller.ts:95-100`; `gewis/gewis.ts:55-82`; `service/authentication-service.ts:355-357` |
| `GET /authentication/refreshToken` | Any | 503 unless override | At boot and on hydration retries: rebuilds user, roles, organs, permissions, terms status and `overrideMaintenance` from the database, keeping the old token's `posId`. | `controller/authentication-secure-controller.ts:87-92`, `:161`; `service/authentication-service.ts:218-229`, `:564-571` |

### 2b. Route groups

| Group | Routes | Guard |
|---|---|---|
| **public** | `/backoffice/login` | A signed-in session is sent to `next`, or to the wallet's `/tos` first when the terms are not accepted. |
| **signed in** | `/backoffice/` (home), every section route, the not-found page | No token: `/backoffice/login?next=<path and query>`. Terms not accepted: `/tos?next=<path and query>` (full page load). Read from the stored token (D6). |
| **section** | Each section's routes, inside **signed in** | Shows the no-access view at the same address unless the section's check passes. Read from the hydrated session (D6). |

## 3. Layout and copy

- **Top bar.** Wordmark "SudoSOS Backoffice" linking to the home, a "Go to Wallet" link, and `AppMenu` (language, light/dark, "Signed in as <name>", Sign out). `Topbar`, `BrandLockup` and `AppMenu` come from `@sudosos/ui`.
- **Section navigation.** A left `Sidebar` from the `md` breakpoint, one `SidebarGroup` per domain in this order: People & Access, Catalog & Tills, Money In, Money Out, Ledger & Accounting, Operations. Domains with no visible section are left out. Below `md`, a "Sections" button in the top bar opens the same list in a dialog (N5).
- **Home.** `PageHeader` "Backoffice", then one card per visible domain listing its sections as links. With no section registered at all, the home shows "No sections yet" (D1).
- **No access.** "You have no access to the backoffice", "Your account can't open any backoffice section. Ask the board if you need access.", and a "Go to Wallet" button. A section the user cannot open shows "You have no access to this page" with a link to the home.
- **Access unknown.** "We couldn't check your access", with a Retry button. Shown while the session is not hydrated for a reason other than maintenance or a rejected token, after the boot refresh and the session's automatic retries failed.
- **Maintenance.** `MaintenanceNotice` as a banner above the content for override sessions; as the only content for other sessions.
- **Sign-in page.** Heading "Sign in to the backoffice". The GEWIS Web button first, then "Other ways to sign in": GEWIS account (LDAP) and local account forms (N3). During maintenance the GEWIS Web button is hidden and both forms stay.
- **Density.** Use the full width, as the design charter asks for the backoffice (`docs/design/DESIGN.md`, "Choose density by context"). Works down to 390 px (D12).
- **Dutch domain names (proposed):** Mensen & toegang, Assortiment & kassa's, Inkomsten, Uitgaven, Grootboek & boekhouding, Beheer.

## 4. Scope & Non-Goals

- **In scope:** the backoffice sign-in page; session restore, route groups and guards; section registry and access rule; top bar, section navigation, home, no-access, access-unknown, not-found and maintenance states; "Go to Wallet"; updating the Wave 0 smoke test; serving the backoffice on the wallet's origin under `pnpm verify` and `pnpm dev` (prep PR, D3).
- **Out of scope:**
  - Every section and its routes (the 12 Wave 3 slices).
  - A link from the wallet to the backoffice (D4).
  - Counts of open work on the home (D5).
  - Accepting the terms inside the backoffice; it happens in the wallet (S6).
  - Toggling maintenance mode (`backoffice/operations`).
  - Keycloak sign-in and a separate admin origin (`docs/admin-access-keycloak.md`).

## 5. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/backoffice/shell.spec.ts`, named `<ID>: <title>`. Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC and gives every token `overrideMaintenance` (`rbac/role-manager.ts:82`; `service/authentication-service.ts:570`). The wallet and the backoffice share one origin under `pnpm verify` (D3), so they share `jwt_token` and the GEWIS Web sign-in state.

| Scenario | Story | What the user sees | Backend proof |
|---|---|---|---|
| **S1: An admin signs in and lands on the backoffice home** | Admin Ada (`arrange-user --type LOCAL_ADMIN`, terms accepted) opens `/backoffice/`, is sent to sign in, and signs in with her local account. | `/backoffice/` with "Signed in as Ada …" in the account menu, the "Go to Wallet" link and, while no section exists, "No sections yet". | `POST /authentication/local` 200. The stored token decodes `overrideMaintenance: true`. No request other than `/ping`, `/authentication/gewisweb` and `/authentication/local`. |
| **S2: A signed-out visitor comes back to the link they followed** | Signed out, Ada opens `/backoffice/old/bookmark?from=mail` and signs in. | The address is `/backoffice/login?next=…` before sign-in and `/backoffice/old/bookmark?from=mail` after it, showing the backoffice's not-found page inside the signed-in frame. A `next` pointing outside `/backoffice` lands on the home instead. | Same as S1. |
| **S3: A member without backoffice permissions is told they have no access** | Member Bram (`arrange-user --type LOCAL_USER`) signs in on the backoffice. | The no-access view with "Go to Wallet". No section links. *Lands with the first section (D1); until then a unit test proves the rule.* | `GET /balances/all` with Bram's token answers 403 (example check of the first section). |
| **S4: A committee member sees only their organ's sections** | Member Cas belongs to an organ (`backoffice-organ --member cas@…`, new helper, section 6) and signs in. | Only sections whose checks pass for the `Seller` role. *Lands with the first organ-scoped section (D1).* | `inspect-user` lists the `Seller` role for Cas (new `roles` field, section 6). |
| **S5: During maintenance only admins who may bypass it get in** | Maintenance is on (`set-maintenance --on`). Bram is already signed in and reloads the backoffice. Then, signed out, the sign-in page is opened; Bram tries to sign in; Ada signs in. | Bram's reload shows only the maintenance notice; his token stays stored. The sign-in page shows the LDAP and local forms and no GEWIS Web button. Bram's sign-in shows "SudoSOS is in maintenance. Your account cannot sign in until maintenance is over." and stores nothing. Ada lands on the home with the maintenance banner. | `GET /ping` → `{ maintenanceMode: true }`. Bram's `POST /authentication/local` is 200, but `jwt_token` stays absent. Ada's token has `overrideMaintenance: true`. Teardown: `set-maintenance --off`. |
| **S6: A user who has not accepted the terms accepts them in the wallet and comes back** | Admin Dirk has not accepted the terms (`arrange-user --type LOCAL_ADMIN --skip-tos`). He signs in on the backoffice and accepts the terms. | After sign-in the address is the wallet's `/tos?next=%2Fbackoffice%2F`. After accepting, he is back on `/backoffice/`. | `POST /users/acceptTos` 204, then exactly one `GET /authentication/refreshToken` before the backoffice loads (each full page load also refreshes once at boot). The stored token decodes `acceptedToS: ACCEPTED`. |
| **S7: Signing out in one app signs out both, in every tab** | Ada has the backoffice open in tab A and the wallet in tab B. She signs out in tab A. She signs in again on the backoffice and signs out in the wallet. | Tab B shows the wallet's sign-in page after the first sign-out. Tab A shows the backoffice sign-in page after the second. | No backend request for signing out. `jwt_token` is absent after each. |
| **S8: "Go to Wallet" opens the wallet signed in** | Ada, signed in on the backoffice, clicks "Go to Wallet". | The wallet home with her balance and "Signed in as Ada …", with no sign-in step. | No new sign-in request; the wallet's boot refresh is 200 with the same token. |
| **S9: A GEWIS member signs in with GEWIS Web from the backoffice** | Eva, a GEWIS member new to SudoSOS, clicks "Sign in with GEWIS" on `/backoffice/login`. The test intercepts the GEWIS Web redirect, signs a GEWIS Web token with the page's nonce and a fresh member number, as in `wallet/session` S10, and opens the wallet's callback with it. A new member has not accepted the terms yet, so the story also crosses the wallet's terms page. | The wallet's `/tos?next=%2Fbackoffice%2F`, then after accepting `/backoffice/`, signed in as Eva. Never the wallet home. | `POST /authentication/gewisweb` 200. The stored token belongs to Eva. |
| **S10: A failed session check shows a retry, not "no access"** | Ada is signed in. On reload, every `GET /authentication/refreshToken` fails with a network error (route intercept) until she clicks Retry; after that it succeeds. | "We couldn't check your access" with Retry, never the no-access view. Retry shows the home. | Every refresh before Retry was aborted; the one after Retry is 200. |

Proof screenshots: S1 at 1280 px and at 390 x 844 with the Sections dialog open, S1 in Dutch dark mode, the no-access view, S5's maintenance states.

## 6. API & Data Contract

- **Generated operations:** none new. The shell uses `ping`, `getGewisWebPublic`, `localAuthentication`, `gewisLdapAuthentication` and `refreshToken` through the existing `@sudosos/api` domain hooks.
- **Domain wrappers:** none new. No backoffice data is loaded by the shell.
- **Form schemas:** `localLoginSchema` and `gewisLdapLoginSchema` from `@sudosos/auth`.
- **Client state:** session in `SessionProvider` (router context, as in the wallet); no other state.
- **`@sudosos/api` addition:** a way for Retry to run hydration again now, for example `useSession().retryHydration()` re-running the `['session', 'hydrate', token]` query (`packages/api/src/session.tsx:258-273`). Today it only re-runs on focus and reconnect.
- **Section registry (app shell, `apps/backoffice/src/sections.ts`):** every feature that adds a section exports it from `features/<slice>/section.ts`, collected with `import.meta.glob`, so parallel slices never edit a shared file:

  ```ts
  type BackofficeDomain = 'people' | 'catalog' | 'money-in' | 'money-out' | 'ledger' | 'operations';
  interface BackofficeSection {
    id: string;
    domain: BackofficeDomain;
    to: string;
    labelKey: string;
    icon: LucideIcon;
    isVisible: (session: Pick<SessionContextValue, 'can' | 'user'>) => boolean;
  }
  ```

  `visibleSections(sections, session)` (pure, unit-tested) drives the navigation, the home and the access rule. The signed-in layout matches the address to a registered section (`sectionAt`) and shows the no-access view there unless that section is visible, so a section needs no guard of its own. Sections load data in components, not route loaders, because loaders run before the layout decides.
- **New `@sudosos/ui` primitives:** none expected. `Topbar`, `BrandLockup`, `Sidebar`, `SidebarGroup`, `SidebarItem`, `AppMenu`, `Dialog`, `PageHeader`, `EmptyState` exist.
- **Scenario CLI:** the shell's stories use existing helpers (`arrange-user`, `set-maintenance`). S4 lands with the first organ-scoped section and brings, in `backend/cli/scenario/backoffice-shell.ts`:
  - `backoffice-organ --member <email> [--name]` creates an `ORGAN` account with `UserService.createUser` and sets its members with `AuthenticationService.setMemberAuthenticator` (`service/authentication-service.ts:432`), which replaces all memberships of that organ.
  - `inspect-user` gains a `roles` field from `RoleManager.getRoles`.

## 7. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-12` | Hardening (existing) | The sliding refresh re-signs the old roles, so a revoked admin role keeps working on the server until the next sign-in or explicit refresh (`authentication/token-handler.ts`, `middleware/token-middleware.ts`). The backoffice's boot refresh re-derives roles, so the menu is right after a reload, but requests from an open tab still use the old roles. | Tracked; no UI workaround. |
| `BE-seller-deleted-organ` | Hardening | Members of a deleted organ keep the `Seller` role: `getUserOrgans` filters on `type` only (`rbac/role-manager.ts:135-139`), and the LDAP sync soft-deletes organs but keeps memberships (`service/sync/user/ldap-sync-service.ts:113-131`). | Filter out deleted organs in `getUserOrgans`, or drop memberships when an organ is deleted. |
| `BE-seller-self-service` | Hardening | `Seller` grants organ create, update and delete on products and containers (`rbac/default-roles.ts:264-277`), but the controllers allow them only when the organ has `productSelfService`, off by default (`controller/product-controller.ts:432`, `:452`; `controller/container-controller.ts:358`, `:378`). The client cannot tell from permissions which committees may edit. | Grant the permissions only with `productSelfService`, or expose the flag on the organ. Decide in `backoffice/catalog`. |
| `BE-ldap-outage` | Hardening | An LDAP outage answers `403 Invalid credentials.`, the same as a wrong password (`service/authentication-service.ts:355-357`; `helpers/ad.ts:101-106`). | Answer 502 or 503 when the directory is unreachable, so the sign-in page can say so. |
| `BE-expired-admin` | Hardening | An expired `LOCAL_ADMIN` is only set to `active: false` (`service/user-expiry-service.ts:45-66`). Sign-in, refresh and the token middleware never check `active`, and roles follow the type (`rbac/role-manager.ts:147-152`), so the account keeps `Super admin` and `overrideMaintenance`. | Per N5. |
| `BE-local-password-any-type` | Hardening | Local sign-in has no type filter (`controller/authentication-controller.ts:292-312`), and `PUT /users/:id/authenticator/local` sets a password on any type (`controller/user-controller.ts:220-227`, `:753-761`), while reset is limited to `LocalUserTypes` (`entity/user/user.ts:97-99`). Tills and integrations can get a full token this way. The email lookup is not unique either (`BE-09`). | Limit local passwords and local sign-in to `LocalUserTypes` (and, if wanted, `INVOICE`). |
| `BE-tos-maintenance-lockout` | Hardening | `/terms-of-service/latest` runs before the token middleware and answers 503 to everyone during maintenance, while the terms check also blocks override tokens (`middleware/restriction-middleware.ts:114-119`) against the current version (`service/terms-of-service-service.ts:76-83`). A new terms version published during maintenance locks every admin out of every endpoint, the maintenance toggle included. | Per N4. |
| `BE-financial-overview-permission` | Hardening | `FinancialOverview` is granted to `Super admin` (`get/create/update/delete:all`) and `Seller` (`get:organ`) (`rbac/default-roles.ts:260`, `:301-303`), but no endpoint checks it (no use in `controller/` or `service/`). Granting it changes nothing a user can do. | Remove the permission, or make the balance and report endpoints check it. Decide in `backoffice/financial-reporting`; the shell does not use it. |

## 8. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Every organ member gets the `Seller` role, including `get:all` on `User`, `Product`, `Container` and `PointOfSale` and organ-scoped catalog, balance and payout permissions (`rbac/role-manager.ts:155-159`; `rbac/default-roles.ts:264-305`). A section whose only check is one of those `get:all` grants would show to every committee member. | Committee members use the backoffice. A section meant for treasurers or admins must check a permission `Seller` does not hold; each section spec says which. | Yes, as proposed (2026-12-18) |
| `N2` | GEWIS Web sends the token to the callback registered for the public token (`specs/wallet/session.md` N2), which is the wallet's `/auth/gewisweb/callback`. | Reuse the wallet's GEWIS Web app: the backoffice stores `{ nonce, next: '/backoffice/…' }` and the wallet's callback sends the user back with a full page load. No new GEWIS Web registration. | Yes, as proposed (2026-12-18) |
| `N3` | The architecture names LDAP as the maintenance sign-in. GEWIS Web can also be down on its own. An LDAP outage looks like a wrong password (`BE-ldap-outage`). | Show the LDAP and local forms always, under "Other ways to sign in", with GEWIS Web as the main button. The LDAP error copy says "Wrong account name or password, or the GEWIS directory is unreachable" until `BE-ldap-outage` is fixed. | Yes, as proposed (2026-12-18) |
| `N4` | During maintenance no admin can accept the terms: `/terms-of-service/latest` answers 503 to everyone, and the terms check also blocks override tokens. A new terms version published during maintenance locks every admin out, the maintenance toggle included (`BE-tos-maintenance-lockout`). | Fix on `develop`: mark `GET /terms-of-service/latest` `availableDuringMaintenance` (`acceptTos` and `/refreshToken` already work for override tokens). Until then the wallet shows its maintenance notice on `/tos`. | Yes: fix `BE-tos-maintenance-lockout` on `develop` (2026-12-18). Not a blocker for the shell. |
| `N5` | An expired `LOCAL_ADMIN` keeps `Super admin` and `overrideMaintenance`, because nothing checks `active` and roles follow the type (`BE-expired-admin`). | Fix on `develop`: refuse sign-in and refresh for inactive `LOCAL_ADMIN`s. The shell does not check `active` itself, so inactive members keep their wallet-style access. | Yes: fix `BE-expired-admin` on `develop` (2026-12-18). Not a blocker for the shell. |
| `N6` | Only `LOCAL_ADMIN` holds `override:all:Maintenance` by default (`rbac/default-roles.ts:207-212`). `docs/frontend-architecture.md` (Wave 3, `backoffice/shell`) says admins are members who sign in with LDAP during maintenance. Do the LDAP-synced admin roles in production carry the override? | If not, local `LOCAL_ADMIN` sign-in is the only way in during maintenance, and the architecture line changes to say so. | Unknown for production; the architecture now says only accounts allowed to bypass maintenance get in: `LOCAL_ADMIN` by default, LDAP members only if a role grants the override (2026-12-18). |

### Decisions taken without a question (review in the PR)

- **D1. Access means at least one visible section** (maintainer, 2026-12-18). While no section is registered, every signed-in session sees "No sections yet". S3 and S4 become Playwright tests in the first section's PR; until then `visibleSections` and the access rule are unit-tested with sample sections.
- **D2. Local sign-in on the backoffice** (maintainer, 2026-12-18). `LOCAL_ADMIN` accounts, the seeded admin included, have only a local password, and `pnpm verify` has no LDAP server.
- **D3. One origin for wallet and backoffice in `pnpm verify` and `pnpm dev`** (maintainer, 2026-12-18; the shared production address stays). `scripts/verify.mjs:140` serves the backoffice on its own port today, so `localStorage` and `sessionStorage` are not shared, and S6 to S9 cannot run. A prep PR serves the backoffice under the wallet's origin at `/backoffice`.
- **D4. No backoffice link in the wallet yet** (maintainer, 2026-12-18). It needs the section registry in a shared package; revisit once sections exist.
- **D5. The home lists sections only** (maintainer, 2026-12-18). A section can add a count of open work to its registry entry later.
- **D6. Two sources for guards.** Signed in or not, and the terms status, come from the stored token, as in the wallet (`specs/wallet/session.md` D6). Section visibility comes from the hydrated session in the router context, because permissions are not in the JWT. While the session is not hydrated, the shell shows "Access unknown" or the maintenance notice, never the no-access view. `onSessionChange` re-runs the guards after every login, refresh and logout.
- **D7. `next` stays inside the backoffice.** Values are full paths starting with `/backoffice`; anything else falls back to `/backoffice/`, after `sanitizeNextPath` from `@sudosos/auth`. Redirects to the wallet (`/tos`, GEWIS Web callback) are full page loads.
- **D8. Tills and integrations are refused.** A session whose user type is `POINT_OF_SALE` or `INTEGRATION`, or whose token has a `posId`, sees the no-access view with Sign out. The till app runs on its own origin (`docs/frontend-architecture.md`, section 1), so its tokens never reach this origin's `jwt_token`. A till or integration account can still sign in locally if an admin gave it a password (`BE-local-password-any-type`). This is a unit-tested guard, not a Playwright story. `ORGAN`, `INVOICE` and `VOUCHER` sessions are not refused; they get the normal rule and in practice see the no-access view.
- **D9. Sections declare their own check.** Each section's `isVisible` calls `can()` with the action, relation, resource and attribute its endpoints check, usually `'*'`. Without an attribute the client `can()` matches any grant, including attribute-limited ones such as `update:own:User:settings` (`packages/api/src/rbac.ts:17-18`). Never use `FinancialOverview` or another permission no endpoint checks. When the server adds a condition that permissions don't show, such as `productSelfService`, the section spec covers it. The shell owns the domain list and its order.
- **D10. The Wave 0 smoke test expects the backoffice sign-in page,** as the wallet's did after `wallet/session` (`e2e/specs/smoke/harness.spec.ts:62-64`).
- **D11. "Go to Wallet" is a plain link to `/`.** It keeps working if the backoffice later moves to its own origin (`docs/admin-access-keycloak.md`, step 2).
- **D12. Phones are supported down to 390 px.** Below `md` the section navigation opens in a dialog from a "Sections" button; tables scroll sideways inside their card. The backoffice is mostly used at a desk, but committee members check things on the go.

## 9. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-18); all `N*` questions answered (2026-12-18).
- [ ] Prep PR (D3) merged: wallet and backoffice on one origin in `pnpm verify` and `pnpm dev`; `pnpm verify doctor` and the wallet suites pass.
- [x] `e2e/specs/backoffice/shell.spec.ts` covers S1, S2 and S5 to S10 with ARIA handles; S3 and S4 are listed for the first section's PR.
- [x] Unit tests: route redirects, `next` handling, `visibleSections`, the access rule, the till and integration refusal, the access-unknown state.
- [x] Stories for the home (no sections yet, loaded), the section sidebar, and the no-access, access-unknown and checking views. The home loads no data, so it has no loading state to compare sizes with.
- [x] `pnpm check`, `pnpm build:apps` and `pnpm verify backoffice/shell` pass, with proof screenshots named `backoffice-shell-*.png`.
- [x] Reasons the code cannot show are in `docs/frontend-decisions.md` under a backoffice section.
