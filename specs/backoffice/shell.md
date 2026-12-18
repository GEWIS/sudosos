# Slice Spec: `backoffice/shell`

- **App:** `backoffice` | **Domain:** all six (the shell hosts every domain) | **Wave:** `3`, prerequisite micro-slice | **Status:** `Draft` (Stage A)
- **Baseline:** `next` (`a1bd5616`). Backend citations below are relative to `backend/src/` unless noted.
- **Backend controllers:** `gewis/controller/gewis-authentication-controller.ts` (`/authentication/gewisweb`, `/authentication/GEWIS/LDAP`), `controller/authentication-controller.ts` (`POST /authentication/local` only), `controller/authentication-secure-controller.ts` (`/authentication/refreshToken` only), `controller/root-controller.ts` (`/ping` only). Read-only context: `rbac/role-manager.ts`, `rbac/default-roles.ts`, `middleware/{token,restriction,policy}-middleware.ts`, `controller/rbac-controller.ts`, `controller/server-settings-controller.ts`, `service/sync/user/ldap-sync-service.ts`, `service/ad-service.ts`, `cron.ts`.
- **Domain docs:** `backend/docs/content/general/3-system-architecture.md:159-171` (Sessions, terms of service and maintenance), `4-external-integrations.md:30-39` (LDAP/AD roles), module JSDoc in `entity/organ/organ-membership.ts:25-47` (organ members get `Seller`), `authentication/json-web-token.ts:46-98` (JWT claims).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor pass with `docs/nuance-auditor-prompt.md` on 2026-12-18 that re-read the cited lines. Its findings are folded into sections 2 to 9.
- **Depends on:** the exact client `can()` (separate PR: `packages/api/src/rbac.ts` still treats a missing or `*` relation, a `*` action or resource and an omitted attribute as matches, while `RoleManager.can` matches exactly and only adds `all`, `rbac/role-manager.ts:99-128`). The same PR widens `RbacAction` beyond get/create/update/delete to the actions back-office policies check, such as `notify` (`controller/debtor-controller.ts:102`, `:109`; `controller/inactive-administrative-cost-controller.ts:104`), `cancel` (`controller/terminal-payment-controller.ts:77`), `authenticate` (`controller/authentication-secure-controller.ts:96`), `override` and `acceptToS`, and drops `*` from `RbacAction` and `RbacRelation`. The shell also depends on one origin for wallet and back office in `pnpm dev:wallet` + `pnpm dev:backoffice` and in `pnpm verify` (section 10).
- **Consumers:** every other back-office slice mounts into this shell, starting with `backoffice/access-control` (`specs/backoffice/access-control.md`).

> Quarantine: written from backend code, backend docs, `docs/`, `specs/` and the v2 code under `apps/`, `packages/` and `e2e/` only. Nothing under legacy `frontend/` was opened.

## 0. Intent, name and approach

The shell is the frame around every back-office page. It answers three questions before a slice adds anything: can I get in, what may I do here, and where is it.

Three groups reach it:

- **GEWIS admins**, such as the board, the treasurer and the SudoSOS maintainers. They are GEWIS members (`MEMBER`) without a local password. Their admin roles are custom roles that the LDAP sync assigns from AD groups: every 15 minutes it matches each AD group's `cn` to a `Role.name` and overwrites that role's assignments (`cron.ts:167-170`; `service/sync/user/ldap-sync-service.ts:163-186`; `service/ad-service.ts:169-177`; `rbac/role-manager.ts:170-191`). They sign in with GEWIS Web, or with their GEWIS account name and password (LDAP) when GEWIS Web is unavailable or SudoSOS is in maintenance. LDAP sign-in always yields a `MEMBER` (`gewis/gewis.ts:55-81`), and with default roles no member holds `override:all:Maintenance` (`rbac/default-roles.ts:206-213`), so during maintenance a GEWIS admin gets in only if their custom role grants the override (N2).
- **Committee members.** Every member of an organ gets the `Seller` role at sign-in (`rbac/role-manager.ts:155-160`), which grants `organ`-scoped product, container and payout-request writes plus broad reads (`rbac/default-roles.ts:263-304`). Whether they belong here is N1.
- **Local admins** (`LOCAL_ADMIN`, role `Super admin`, `rbac/default-roles.ts:206-262`): the dev seed `admin@sudosos.nl` and any break-glass account. Whether they get a sign-in form here is N2.

**Name.** The slice is `backoffice/shell`, as in `docs/frontend-architecture.md` section 4, Wave 3. The layout, route trees, guard and nav registry live in the app shell (`apps/backoffice/src/route-trees.tsx`, `src/layouts/`), because they collect every feature through `import.meta.glob`. The sign-in page and the overview are a feature (`src/features/shell/`), which already exists as the Wave 0 placeholder.

**Approach. Capability first, never identity.** A section shows only when the session's hydrated permissions pass the predicate that its slice registers, evaluated with the exact `can()` from `@sudosos/api`. The shell never decides access from role names, user type, organ membership, `overrideMaintenance`, or a successful read. `GET /rbac/roles` answers 200 to anyone signed in (`controller/rbac-controller.ts:66-70`, `:77-80`), so a 200 never means admin. The backend still checks every request (`middleware/policy-middleware.ts:67`); the shell only keeps people away from pages that would refuse them.

**Keycloak.** `docs/admin-access-keycloak.md` is out of scope. The shell does not block it: the guard depends only on session status and permissions, never on how someone signed in, and the sign-in methods sit together in one view. A Keycloak button, and later a separate admin origin, change the sign-in view, "Go to Wallet" and the sign-out copy, not the contract in section 3.

## 1. User Stories (Parity Checklist)

- [ ] A GEWIS admin signs in with GEWIS and lands on an overview of the sections their roles allow (`S1`).
- [ ] Someone without any back-office permission is told so and can go to the wallet (`S2`).
- [ ] A committee member is not shown admin sections because of their committee (`S3`).
- [ ] Opening a section by its address without the permission shows a clear refusal, not a broken page (`S4`).
- [ ] A role granted while signed in shows after the next page load, and a permission removed from a role disappears after the next refused request (`S5`, `S6`). A role unassigned while signed in keeps working until the next full load or sign-in, because the backend trusts the role names in the token (`BE-12`, N4).
- [ ] A signed-out visitor is sent to the back-office sign-in and returns to the page they asked for (`S7`).
- [ ] A member who has not accepted the terms accepts them in the wallet and comes back (`S8`).
- [ ] During maintenance an administrator can still sign in and sees that SudoSOS is in maintenance; everyone else sees only the maintenance notice (`S9`, `S10`).
- [ ] An inactive account with admin roles still reaches the back office (`S11`).
- [ ] Signing out ends the session in the wallet too, "Go to Wallet" keeps it, and a deleted account is signed out (`S12`, `S13`, `S14`).
- [ ] The shell keeps its shape while permissions load and works on a narrow screen (`S15`, `S16`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Two trees under the `/backoffice` basepath. **Guest:** `/backoffice/login`, mounted before any guard; it calls only the pre-auth sign-in routes and `/ping`. **Back office:** every other route, inside the shell layout, full token with accepted (or not required) terms. The sign-in controllers mount before `TokenMiddleware`; everything a slice calls mounts after it. | `index.ts:231`, `:259`, `:172`, `:183`, `:186-187`, `:288-294`; `gewis/controller/gewis-authentication-controller.ts:84-101`; `controller/authentication-controller.ts:111-117` |
| **RBAC permissions** | The shell itself asks for no permission: `/refreshToken` and the sign-in routes have `policy: true`. Visibility comes from each slice's registered predicate (section 3). Permissions are not in the JWT; they arrive as `rolesWithPermissions` in every `AuthenticationResponse`, including the dynamically added `Seller`. Every policy passes the role **names** stored in the token to `RoleManager.can`, which looks up those roles' permissions live: removing a permission from a role takes effect on the next request, but removing a user from a role does not reach a token that already names it (`BE-12`). `overrideMaintenance` is `override:all:Maintenance:*`, which only `Super admin` holds by default, but any custom role may grant it. | `controller/authentication-secure-controller.ts:87-92`; `service/authentication-service.ts:221-229`, `:564-571`; `rbac/role-manager.ts:105-110`, `:148-163`; `controller/rbac-controller.ts:72`; `rbac/default-roles.ts:210-213` |
| **Allowed `UserType`s** | No type list. Anyone whose hydrated permissions pass at least one registered predicate sees the sections; anyone else sees the no-access page. In practice: `MEMBER` with assigned roles, `LOCAL_ADMIN`, and organ members through `Seller` (N1). `POINT_OF_SALE` and `INTEGRATION` have no `User` role; a lesser token (`posId` set) is refused by every endpoint without `lesser: true`, so the shell never sends one and shows the no-access page. | `rbac/default-roles.ts:60-61`, `:206-208`; `rbac/role-manager.ts:155-160`; `middleware/restriction-middleware.ts:98-105` |
| **`active: false` behavior** | Allowed (N5). `TokenMiddleware` checks only `deleted`. An existing LDAP binding signs in without re-activating; GEWIS Web sign-in re-activates. The daily expiry job deactivates expired `LOCAL_USER` and `LOCAL_ADMIN` accounts, but local sign-in checks neither `active` nor `expiryDate` (`BE-local-expiry-not-enforced`). | `middleware/token-middleware.ts:119-130`; `service/authentication-service.ts:321-338`, `:400-408`; `gewis/gewis.ts:102`; `service/user-expiry-service.ts:44-71`; `entity/user/user.ts:97-99` |
| **`acceptedToS: NOT_ACCEPTED`** | Every slice endpoint answers 403 until the terms are accepted, including the maintenance toggle. The shell sends pre-ToS sessions to the wallet's `/tos?next=/backoffice/...` by document navigation (N3). LDAP and GEWIS Web create first-time members with `tosRequired` and no acceptance, so a new admin's first back-office visit goes through `/tos`. `/terms-of-service/latest` is pre-auth and answers 503 to everyone in maintenance, override tokens included, so nobody can accept terms during maintenance (`BE-maintenance-tos-lockout`). | `middleware/restriction-middleware.ts:82`, `:114-119`; `controller/server-settings-controller.ts:70-76`; `service/authentication-service.ts:237-250`; `entity/user/user.ts:104-106`; `controller/root-controller.ts:70-75` |
| **`deleted: true` behavior** | Cannot sign in: LDAP and GEWIS sign-in refuse deleted users. An existing token of a since-deleted user gets `403 Invalid token supplied.` on every call, which signs the shell out (S14). | `service/authentication-service.ts:407`; `gewis/gewis.ts:66-68`; `middleware/token-middleware.ts:119-130` |
| **Maintenance mode (`503`)** | `/ping`, `POST /authentication/local` and `POST /authentication/GEWIS/LDAP` stay available. GEWIS Web sign-in and `/refreshToken` answer 503 unless the token has `overrideMaintenance`; pre-auth routes have no token, so GEWIS Web answers 503 to everyone. `@sudosos/api` `enterSession` discards a new token without the override during maintenance. Override sessions see a maintenance banner above the page (S9); other sessions keep their token and see only the notice (S10). The maintenance toggle itself is available during maintenance, but needs only `update:all:Maintenance` plus accepted terms (`BE-maintenance-override-split`, `BE-maintenance-tos-lockout`). A sign-in during maintenance that the client then discards still has backend side effects: `lastSeen` is saved, and LDAP sign-in creates or binds the account (`BE-ldap-maintenance-side-effects`). | `middleware/restriction-middleware.ts:81-85`; `controller/root-controller.ts:57-62`; `controller/authentication-controller.ts:116`; `gewis/controller/gewis-authentication-controller.ts:84-101`; `controller/authentication-secure-controller.ts:87-92`; `controller/server-settings-controller.ts:70-76`; `service/authentication-service.ts:555-562`; `gewis/gewis.ts:55-81`; `packages/api/src/session.tsx` (`enterSession`) |
| **Client-enforced-only rules** | (1) Which sections show and which addresses render is cosmetic; the backend checks every request. (2) Predicates run only on hydrated permissions, never on the empty list a JWT-only session starts with. (3) A route that declares no predicate renders the forbidden state (fail closed). (4) No entry may be visible from the grants of the default roles alone (`User`, `Local User`, `Buyer`, `Invoice`, `AuthorizedBuyer`, `Point of Sale`, `Seller`). Those include grants that sound administrative but every member holds, such as `AuthorizedBuyer`'s `create:all:Transaction` and `create:all:StripeDeposit`, `User`'s `get:all:VatGroup`, and `Seller`'s `get:all:User`, `get:all:Product`, `get:all:Container` and `get:all:PointOfSale`. The one exception is `Seller`'s grants on the `organ` relation, which exist for committee self-service (N1); its `all` reads do not count. A unit test runs every registered predicate against each default role's permissions (for `Seller`, without its `organ` grants) and fails when one passes. (5) The organ relation on products and containers also needs `productSelfService`, which the authentication response does not carry (`BE-session-organ-self-service`). (6) `RoleManager.can()` returns `true` in development and every token gets `overrideMaintenance`, so all proof runs under `pnpm verify` (`NODE_ENV=test`). | `middleware/policy-middleware.ts:67`; `packages/api/src/session-state.ts:82-92`; `rbac/default-roles.ts:60-205`, `:263-304`; `controller/product-controller.ts:428-436`, `:446-453`; `rbac/role-manager.ts:82`; `service/authentication-service.ts:570` |

## 3. The shell contract for slices

Every back-office slice uses this contract and nothing else from the shell. It works through `import.meta.glob`: the app shell never imports a feature, and a feature imports only types and helpers from the app shell (`src/route-trees.tsx`, `src/layouts/`), never from another feature. Both rules are `sudosos/no-cross-feature-imports` (`packages/eslint-config/src/plugin.js:101-113`); the wallet features already import from its app shell the same way (`apps/wallet/src/features/session/routes.tsx:11-13`).

### 3a. Types, in `apps/backoffice/src/route-trees.tsx`

```ts
export const BACKOFFICE_DOMAINS = [
  'people-access', 'catalog-tills', 'money-in', 'money-out', 'ledger-accounting', 'operations',
] as const;
export type BackofficeDomain = (typeof BACKOFFICE_DOMAINS)[number];

export type Can = SessionContextValue['can'];
export type Capability = (can: Can) => boolean;

export const grant =
  (action: RbacAction, relation: RbacRelation, resource: string, attribute: string): Capability =>
  (can) => can(action, relation, resource, attribute);
export const anyOf =
  (...capabilities: readonly Capability[]): Capability =>
  (can) => capabilities.some((capability) => capability(can));
export const allOf =
  (...capabilities: readonly Capability[]): Capability =>
  (can) => capabilities.every((capability) => capability(can));

export interface NavEntry {
  id: string;
  domain: BackofficeDomain;
  labelKey: string;
  descriptionKey: string;
  to: string;
  order: number;
  requires: Capability;
}

export interface FeatureRoutes {
  readonly guest?: readonly AnyRoute[];
  readonly backoffice?: readonly AnyRoute[];
  readonly nav?: readonly NavEntry[];
}

export interface FeatureRouteModule {
  registerRoutes: (trees: BackofficeRouteTrees) => FeatureRoutes;
}

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    requires?: Capability;
  }
}
```

| Field | Rule |
|---|---|
| `id` | Unique in the app; the slice name without the app, such as `access-control`. A unit test fails on duplicates. |
| `domain` | One of the six groups. Groups always appear in the order above; a group with no visible entry is hidden. |
| `labelKey`, `descriptionKey` | Full i18n keys from the slice's own `locales/{en,nl}.json`, which `collectFeatureLocales` prefixes with the folder name: `access-control.nav.label`. The label is the sidebar item; the description is one line on the overview. |
| `to` | The route path below the `/backoffice` basepath, such as `/access-control`. The item is active when the current path equals `to` or starts with `to/`. |
| `order` | Ascending within the group; ties sort by `id`. Leave gaps of 10. |
| `requires` | Built from `grant`, `anyOf` and `allOf`. Every `grant` names the exact action, relation, resource and attribute the slice's endpoints check, so the client answer matches `RoleManager.can`. Never `*` for action, relation or resource; after the exact-`can()` PR the types no longer allow it. A predicate must not pass on default-role grants alone (section 2, rule 4). |

`can()` takes one attribute; `grant(..., '*')` asks for a permission whose attributes include `*`, which is what most admin endpoints check (`controller/rbac-controller.ts:72`, `:83`, `:88`).

### 3b. Registering a section

A slice's `routes.tsx` returns its routes under `trees.backoffice` and its nav entries. Every route it adds sets `staticData.requires`, normally the same capability as its entry. Example for `backoffice/access-control`, visible to anyone who may change roles, permissions or role assignments (`controller/rbac-controller.ts:72`, `:83`, `:88`, `:102`, `:109`; `controller/user-controller.ts:284`, `:292`):

```ts
const manageAccess = anyOf(
  grant('create', 'all', 'Role', '*'),
  grant('update', 'all', 'Role', '*'),
  grant('delete', 'all', 'Role', '*'),
  grant('create', 'all', 'Permission', '*'),
  grant('delete', 'all', 'Permission', '*'),
  grant('create', 'all', 'Roles', '*'),
  grant('delete', 'all', 'Roles', '*'),
);

export function registerRoutes(trees: BackofficeRouteTrees): FeatureRoutes {
  const page = createRoute({
    getParentRoute: () => trees.backoffice,
    path: '/access-control',
    staticData: { requires: manageAccess },
    component: lazyRouteComponent(() => import('./views/AccessControlView'), 'AccessControlView'),
  });
  return {
    backoffice: [page],
    nav: [{
      id: 'access-control',
      domain: 'people-access',
      labelKey: 'access-control.nav.label',
      descriptionKey: 'access-control.nav.description',
      to: '/access-control',
      order: 20,
      requires: manageAccess,
    }],
  };
}
```

`router.tsx` collects `registerRoutes` from `./features/*/routes.tsx` with `import.meta.glob` and hands the merged `nav` list to the layout through the router context.

**Migration in Stage B.** Today `apps/backoffice/src/router.tsx` passes the root route to `registerRoutes` and expects an array back, exports one router without context, and there is no `route-trees.tsx` or `src/layouts/` yet (`apps/backoffice/src/router.tsx:9-38`). Stage B adds both, gives the router a context (`session`, `queryClient`, `nav`) like the wallet's (`apps/wallet/src/route-trees.tsx:18-22`), and moves `features/shell/routes.tsx` to the new `FeatureRoutes` shape: `/login` under `guest`, the overview under `backoffice`.

### 3c. How a route guards itself

1. **Session status, before load.** `trees.backoffice` has a `beforeLoad` that reads the stored token (`readStoredSession()`, as the wallet's guard does, `apps/wallet/src/layouts/guards.ts:9-12`). Signed out: redirect to `/backoffice/login?next=<path and query>`. Pre-ToS: document navigation to `/tos?next=/backoffice<path and query>` (N3). Lesser token: `readStoredSession()` does not expose `posId`, so the guard decodes it with `decodeSudososToken`, as the wallet's `isWalletSession` does (`apps/wallet/src/layouts/route-access.pure.ts:93-99`), and shows the no-access page. It must not rely on the backend: `/refreshToken` accepts lesser tokens and returns the full user's permissions (`controller/authentication-secure-controller.ts:87-92`).
2. **Capability, at render.** Permissions exist only in the hydrated session, not in the stored token (`packages/api/src/session-state.ts:82-92`), so the capability check runs in the layout, not in `beforeLoad`. The layout decides in this order:
   1. Maintenance that blocks the session (`useMaintenance().blocksSession`): the maintenance notice. This comes first, because a session without the override never hydrates during maintenance (`packages/api/src/session-state.ts:126-134`; `packages/api/src/restore-session.ts:60-61`), and a skeleton would spin forever.
   2. Not hydrated: the shell skeleton, or the load-failure state when hydration failed.
   3. The deepest matched route's `staticData.requires` (`useMatches()`): missing, or `requires(can)` false, renders the forbidden state in the page area; otherwise `<Outlet />`.

   The predicate that hides the nav entry is the one that refuses the address, so the two never disagree. On a normal load the session is already hydrated at first render, because `main.tsx` awaits `restoreSession()` (section 7); the skeleton shows only when that boot refresh failed for a transient reason and `SessionProvider` hydrates afterwards, or after another tab switched account.
3. **Fail closed.** A unit test walks the assembled route tree and fails when a route under `trees.backoffice` has no `staticData.requires`. The overview uses the shell's own `signedIn` capability (`() => true`). Lint cannot stop a slice from using it, so a unit test fails when any route other than the overview carries `signedIn`.

### 3d. How a page sits in the layout

- The page component renders inside `<main>`, under the topbar and next to the sidebar. It starts with its own `PageHeader` (`@sudosos/ui`), with no subtext under the title (`docs/design/DESIGN.md`, Group by task). The shell renders no page title for it.
- The page may use the full content width (up to `max-w-7xl`); the shell sets the padding. Tables keep filters and paging in TanStack Router search params.
- The shell sets the document title to "{entry label} · SudoSOS back office" from the active entry. Pages below an entry keep its title unless they set their own.
- The maintenance banner, the forbidden, not-found and load-failure states, the account menu and "Go to Wallet" belong to the shell. A page never renders them.
- A page never calls `useSession().can` to decide whether it may render at all; the layout already did. It uses `can()` for controls inside the page.

## 4. Routes and states

| Situation | Where | What the person sees |
|---|---|---|
| Signed out, any back-office address | `beforeLoad` | `/backoffice/login?next=<path>` |
| Signed in, terms not accepted | `beforeLoad` | Document navigation to `/tos?next=/backoffice/...`; the wallet sends them back after accepting (N3) |
| Maintenance, no override (checked before loading) | Layout | Maintenance notice only; account menu with "Go to Wallet" and "Sign out" stays; token kept |
| Signed in, permissions loading (boot refresh failed transiently, or another tab switched account) | Layout | Shell skeleton: topbar, sidebar group placeholders, page placeholder; one "Loading the back office" status |
| Permissions could not load (network, 5xx other than maintenance) | Layout | "Your permissions could not be loaded." with "Try again" |
| Maintenance, override | Layout | Maintenance banner above the page; everything else as usual |
| No entry visible, or lesser token | `/` | No-access page with "Go to Wallet" |
| At least one entry visible | `/` | Overview |
| Route predicate fails, or missing | Page area | Forbidden state; sidebar stays |
| Unknown address under `/backoffice` | Page area | Not-found state |
| `403 Invalid token supplied.` or expired token | Session | Signed out; `/backoffice/login?next=<path>` |
| `403 You have insufficient permissions…` | Session | One `/refreshToken`, then the nav and guard re-evaluate (N4). Only a removed permission or deleted role causes this for a signed-in admin; a removed assignment does not (`BE-12`). |

Sign-in, in `features/shell/views/LoginView.tsx`, reusing `@sudosos/auth`:

- **GEWIS Web** (`GewiswebSignInButton` with `next`). The backend knows one GEWIS Web app: a public token and a secret, no callback (`config.ts:332-333`); GEWIS Web returns the token "to the callback registered for the app" (`backend/docs/content/general/4-external-integrations.md:26`). **Assumption for the maintainer (N6):** that callback is the wallet's `/auth/gewisweb/callback` (or `/login?token=`, both handled by `apps/wallet/src/features/session/routes.tsx:35-43`, `:60-66`), and one app serves wallet and back office. The button stores the nonce and `next=/backoffice/...` in `sessionStorage`, which is per origin and per tab, so the wallet can read it only when both apps share an origin (section 10). The wallet then signs in and continues to `next` by document navigation (`apps/wallet/src/features/session/routes.tsx:24-32`, `:60-95`; `apps/wallet/src/layouts/route-access.pure.ts:12`, `:29-32`; `apps/wallet/src/layouts/guards.ts:5-7`); `next` goes through `safeNext`, so this is no open redirect. With one origin and that callback, no wallet change is needed. The button is hidden when `/ping` reports maintenance, not only when `GET /authentication/gewisweb` is empty: that answer is cached with `staleTime: Infinity` (`packages/api/src/domains/auth.ts:102-108`), so a token cached before maintenance would keep the button on screen.
- **GEWIS account** (`GewisLdapLoginForm`), behind the disclosure "Use your GEWIS account name and password". Open by default during maintenance.
- **Local account** (`LocalLoginForm`), behind the disclosure "Sign in with a local account" (N2). No password reset link: reset requests mail only `LOCAL_USER` (`controller/authentication-controller.ts:388-395`).
- After any sign-in: `next` when it is a back-office path, else `/backoffice/`. `sanitizeNextPath` checks only the origin and returns the raw path (`packages/auth/src/auth-redirect.ts:4-22`), so `backofficeNext` normalises the path first and then matches whole segments, like `isOtherAppPath` (`apps/wallet/src/layouts/route-access.pure.ts:29-32`): `/backoffice` and `/backoffice/...` pass; `/backoffice-x` and `/backoffice/../balance` do not. Pre-ToS sessions go to `/tos?next=...` as in the guard.

## 5. Layout and copy

### 5a. Layout

The back office is for keyboard use and comparing records (`docs/design/DESIGN.md`, Choose density by context), so the shell uses the width and keeps navigation in one place.

- **Topbar** (`Topbar`): the wordmark with the label "SudoSOS" and the GEWIS crest, linking to the overview; on the right `AppMenu` with language, light/dark and the account menu. The account button reads the person's name and is announced as "Signed in as {name}". Account menu items: "Go to Wallet", "Sign out".
- **Sidebar** (`Sidebar`, `SidebarGroup`, `SidebarItem`), from `md` (768 px): "Overview" first, then the visible groups in domain order, each titled with the domain name and listing its visible entries by `order`. The active item has `aria-current="page"`. The sidebar footer holds "Go to Wallet". The sidebar scrolls on its own; the page does not move it.
- **Below `md`:** the sidebar folds into a "Sections" button in the topbar that opens the same list in a sheet (`DialogContent layout="sheet"`). Choosing an item closes the sheet; focus returns to the button.
- **Page area:** `<main>`, padded, up to `max-w-7xl`. The maintenance banner (an `Alert`, warning) sits at the top of `<main>`, above the page.
- **Overview** (`/`): `PageHeader` "Overview", nothing under it. One card per visible group (`CardTitle` = the domain name), each listing its entries as links with their one-line description. Two columns from `md`, three from `xl`. No figures in this slice (D8).
- **No-access page** (`/` with no visible entry): the heading "No access to the back office", then the body copy and a primary "Go to Wallet" button. No sidebar groups, only "Overview".
- **Forbidden, not found, load failure:** in the page area, as an `EmptyState` with one action; the sidebar stays.
- **Loading:** the skeleton has the size of the loaded shell (topbar, sidebar width, overview cards), static text stays real, and nothing moves when permissions arrive (`docs/design/DESIGN.md`, Make state changes clear).

### 5b. Proposed EN copy

| Where | Copy |
|---|---|
| Wordmark label | "SudoSOS" (the crest follows); accessible name of the link "SudoSOS back office, overview" |
| Domain names | "People & Access", "Catalog & Tills", "Money In", "Money Out", "Ledger & Accounting", "Operations" |
| Sidebar | "Overview"; footer link "Go to Wallet" |
| Sections button (narrow) | "Sections"; sheet title "Sections" |
| Account button | The person's name; accessible "Signed in as {name}" |
| Account menu | "Go to Wallet", "Sign out" |
| Document title | "{entry label} · SudoSOS back office"; on the overview "Overview · SudoSOS back office" |
| Loading status | "Loading the back office" (screen readers only) |
| Overview title | "Overview" |
| No-access title | "No access to the back office" |
| No-access body | "Your account has no back-office permissions. Committee and board permissions come from your GEWIS groups. If you think you should have access, ask the board." Button "Go to Wallet". |
| Forbidden | Title "You cannot open this page". Body "Your permissions do not include this page." Button "Go to overview". |
| Not found | Title "This page does not exist". Button "Go to overview". |
| Permissions load failure | Title "Your permissions could not be loaded". Body "Check your connection and try again." Button "Try again". |
| Maintenance banner (override) | Title "SudoSOS is in maintenance". Body "Members cannot use SudoSOS until maintenance is turned off. You can keep working because your role may override maintenance." |
| Maintenance notice (no override) | The shared `MaintenanceNotice` from `@sudosos/auth`: "SudoSOS is in maintenance" / "SudoSOS is unavailable for now. Only administrators can sign in until maintenance is over." |
| Sign-in page title | "Sign in to the back office" |
| GEWIS Web button | "Sign in with GEWIS" (shared `auth` string) |
| GEWIS account disclosure | "Use your GEWIS account name and password"; the form uses the shared `ldap.*` strings |
| Local account disclosure (N2) | "Sign in with a local account"; the form uses the shared `local.*` strings |
| Sign-in during maintenance | The shared maintenance notice above the forms; a session without override gets the shared "SudoSOS is in maintenance. Your account cannot sign in until maintenance is over." |
| After signing out | Status on the sign-in page: "You are signed out of the back office and the wallet." |

NL for the new copy: "Mensen & toegang", "Assortiment & kassa's", "Geld in", "Geld uit", "Grootboek & boekhouding", "Beheer", "Overzicht", "Naar Wallet", "Uitloggen", "Secties", "Geen toegang tot de back office", "Je kunt deze pagina niet openen", "Deze pagina bestaat niet", "Naar overzicht", "Je rechten konden niet worden geladen", "Opnieuw proberen", "Inloggen bij de back office", "Gebruik je GEWIS-accountnaam en wachtwoord", "Inloggen met een lokaal account", "Je bent uitgelogd bij de back office en de wallet."

## 6. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/backoffice/shell.spec.ts`, named `<ID>: <title>`. Fixtures go in `backend/cli/scenario/backoffice-shell.ts` (section 7). Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC (`rbac/role-manager.ts:82`). A `MEMBER` that needs a password-based sign-in uses `arrange-user --test-login`, since the verify backend has no LDAP server (`service/authentication-service.ts:352-357`). GEWIS Web runs against the test-only app in `scripts/verify.mjs` (`GEWISWEB_PUBLIC_TOKEN`, `GEWISWEB_JWT_SECRET`): the test intercepts the redirect to GEWIS Web and opens the wallet callback with a token it signs itself, as in `wallet/session` S10. Unless a story says GEWIS, people sign in on `/backoffice/login` with the local account form and their test password (N2); if N2 is refused, they sign in on the wallet's `/login?next=/backoffice/` instead, which needs the one-origin card. S1, S8, S12 and S13 cross between wallet and back office, so they need both apps on one origin (section 10). S1, S4, S5, S6 and S11 need a visible entry; they use the access-control entry ("Roles and permissions") and land with the first `backoffice/access-control` Stage B PR. Until then the registry logic is proven by the unit tests in section 7.

| Scenario | Story | What the person sees | Backend proof |
|---|---|---|---|
| **S1: A GEWIS admin signs in with GEWIS and lands on the overview** | Treasurer Bram is a GEWIS member (`arrange-user --type MEMBER --test-login`, `profile-member --member-id 7101`) whose AD group gave him the custom role "Access managers" (`backoffice-role --name "Access managers" --grant create:all:Role:* --assign bram@...`). He opens `/backoffice/login`, presses "Sign in with GEWIS" and comes back through the wallet's callback. The test signs the GEWIS Web token with member number 7101 and Bram's own email, first name, last name and `is_18_plus`, because GEWIS Web sign-in overwrites those fields from the token and re-activates the account (`gewis/gewis.ts:100-103`; `gewis/helpers/gewis-helper.ts:31-37`); the random member of `wallet/session` S10 would create a new member without the role. | He lands on `/backoffice/` with the "Overview" heading, a People & Access card and sidebar group holding "Roles and permissions", and no other group. The account button reads "Signed in as Bram …". | `POST /authentication/gewisweb` 200 with the nonce the back office stored; the stored `jwt_token` decodes `roles` containing "Access managers". No `GET /rbac/roles` until he opens the entry. |
| **S2: Someone without back-office permissions is told so and can go to the wallet** | Member Anna has only the default roles (`arrange-user --type MEMBER --test-login`). She signs in on `/backoffice/login` with her account. | The no-access page with "No access to the back office" and "Go to Wallet"; the sidebar shows only "Overview". No forbidden flash while permissions load. | Only `/ping`, `GET /authentication/gewisweb` (the sign-in page asks for the GEWIS Web app, which verify configures) and the sign-in call; no slice endpoint is requested. |
| **S3: A committee member is not shown admin sections** | Kees is a member of the organ "BAC" (`backoffice-organ --name BAC --member kees@...`) and has no assigned roles, so his only extra role is `Seller`. He signs in and then opens `/backoffice/access-control` directly. Exists because `Seller` grants broad reads such as `get:all:User`, which must not count as admin. | The no-access page, then the forbidden state at the address. Once organ slices register entries he sees exactly those (N1). | The sign-in response lists `Seller` in `rolesWithPermissions`; no `GET /rbac/roles`. |
| **S4: Opening a section without the permission shows a refusal, not the page** | Anna (S2) types `/backoffice/access-control`; Bram (S1) types `/backoffice/does-not-exist`. | Anna: the sidebar stays and the page area says "You cannot open this page" with "Go to overview". Bram: "This page does not exist". | Anna's browser sends no request to `/rbac/*`. |
| **S5: A role granted while signed in shows after the next page load** | Anna is signed in on the no-access page. The test assigns her "Access managers" (`backoffice-role --name "Access managers" --assign anna@...`), as the 15-minute AD fetch would. She reloads. Exists because the sliding refresh never re-reads roles (`BE-12`). | Before the reload nothing changes. After it, the overview shows "Roles and permissions". | Exactly one `GET /authentication/refreshToken` on load, before any other call; its `rolesWithPermissions` includes the new role. |
| **S6: A permission removed from a role disappears after the next refused request** | Bram has "Roles and permissions" open. The test removes the permission from his role (`backoffice-role --name "Access managers" --revoke create:all:Role:*`, which calls `DELETE /rbac/roles/:id/permissions/Role/create/all` through `RBACService`). He presses a control on the page that calls an endpoint the role no longer passes (N4). Exists because removing Bram from the role instead would refuse nothing: his token still names "Access managers" and the backend looks up that role's permissions by name, so an unassignment shows only after a full load or sign-in (`BE-12`). | The page's request fails; the sidebar loses "Roles and permissions" and the page area shows the forbidden state, with no sign-out. | The slice call answers `403 You have insufficient permissions for the requested action.`; exactly one `GET /authentication/refreshToken` follows; "Access managers" is still in it, without the `Role` permission. |
| **S7: A signed-out visitor is sent to sign-in and returns to the page they asked for** | Nobody is signed in. Bram opens `/backoffice/access-control?tab=roles`, then signs in with the local account form and his test password. | He is sent to `/backoffice/login?next=%2Fbackoffice%2Faccess-control%3Ftab%3Droles` and, after signing in, lands on that address with the query intact. A `next` outside the back office (`next=/balance`, `next=//evil.example`, `next=/backoffice-x`, `next=/backoffice/../balance`) lands on the overview instead. | One sign-in call; no slice request before it. |
| **S8: A member who has not accepted the terms accepts them in the wallet and comes back** | Bram has the "Access managers" role but has not accepted the terms (`arrange-user ... --skip-tos`). He signs in on `/backoffice/login`. | He is taken to the wallet's terms page with `next=/backoffice/`, accepts, and lands back on the back-office overview with "Roles and permissions", without signing in again (N3). | `POST /users/acceptTos` 204, then two `GET /authentication/refreshToken`: one in the wallet after accepting, one when the back office boots. The stored token decodes `acceptedToS: ACCEPTED`. No back-office slice request while the token was `NOT_ACCEPTED`. |
| **S9: During maintenance an administrator whose role may override it signs in and sees the banner** | Member Mila is a SudoSOS maintainer whose custom role "Maintainers" grants the override (`arrange-user --type MEMBER --test-login`; `backoffice-role --name Maintainers --grant override:all:Maintenance:* --grant update:all:Maintenance:* --grant create:all:Role:* --assign mila@...`). Maintenance is on (`set-maintenance --on`). She opens `/backoffice/login`, signs in with the local account form, then reloads. Exists because with default roles no GEWIS admin holds the override (N2); the GEWIS account form itself cannot be proven, since verify has no LDAP server. | No "Sign in with GEWIS" button; the maintenance notice and the open GEWIS account form. After signing in, and again after the reload: the overview with "Roles and permissions" and the "SudoSOS is in maintenance" banner. | The sign-in response token has `overrideMaintenance: true`; after the reload `GET /authentication/refreshToken` answers 200 during maintenance. Teardown `set-maintenance --off`. |
| **S10: During maintenance an account without the override keeps its session but sees only the notice** | Bram ("Access managers", no `override:all:Maintenance`) is signed in. Maintenance goes on; he reloads. Then he signs out and signs in again with the local account form. | After the reload: only the maintenance notice, with his account menu, "Go to Wallet" and "Sign out" still there; no overview. Signing in again shows "SudoSOS is in maintenance. Your account cannot sign in until maintenance is over." and stores no token. | His token stays in storage after the reload; `GET /authentication/refreshToken` answers 503. The second sign-in answers 200 but `jwt_token` stays empty. |
| **S11: An inactive account with admin roles still reaches the back office** | Alumna Fleur has "Access managers" and `active: false` (`arrange-user --type MEMBER --test-login --inactive`). She signs in with the local account form, then reloads. | The overview with "Roles and permissions", as for an active admin, before and after the reload; no notice (N5). | `user.active` is still `false` afterwards; the refresh after the reload returns her roles. |
| **S12: Signing out of the back office also signs out of the wallet** | Bram has the back office in one tab and the wallet in another. He chooses "Sign out" in the back office. | The back office shows the sign-in page with "You are signed out of the back office and the wallet." The wallet tab goes to `/login`. | No backend request on sign-out; `jwt_token` is gone; session queries are cleared in both tabs. The old token stays valid until it expires (`BE-session-revocation`). |
| **S13: "Go to Wallet" keeps you signed in** | Bram chooses "Go to Wallet" in the sidebar. | The wallet opens at `/` as Bram without asking him to sign in. | Same `jwt_token`; the wallet's boot refresh answers 200. |
| **S14: A deleted account is signed out of the back office** | Bram is signed in on the overview. The test deletes him (`delete-user`). He opens "Roles and permissions". | He lands on `/backoffice/login?next=%2Fbackoffice%2Faccess-control` with no stored token. | The first call answers `403 Invalid token supplied.`. |
| **S15: The shell keeps its shape while permissions load** | Bram reloads the overview. The test makes the boot refresh fail once with a network error, so the page renders from the stored token without permissions, and then holds the second refresh that `SessionProvider` sends to load them, and releases it. On a normal load there is no skeleton, because `main.tsx` waits for the boot refresh before the first render. | Topbar, sidebar and overview placeholders, one "Loading the back office" status, and no forbidden or no-access flash. When the refresh arrives, nothing outside the sidebar list and the cards moves. Reduced motion stops the pulse. | Two `GET /authentication/refreshToken` (the failed boot one and the held one); no slice request before the second answers. |
| **S16: On a narrow screen the sections fold into a menu** | Bram opens the overview at 390 px and chooses "Roles and permissions" from "Sections". | No sidebar; a "Sections" button opens a sheet with the same groups; choosing an item closes it and opens the page; focus returns to "Sections" when the sheet is closed without choosing. | Reads only. |

Proof screenshots: the overview at 1280 px for S1, in light and Dutch dark mode; the no-access page (S2); the forbidden state (S4); the sign-in page in and out of maintenance (S9); the maintenance banner (S9); the skeleton (S15); the sections sheet at 390 px (S16).

## 7. API & Data Contract

- **Generated operations (existing):** `ping`, `getGewisWebPublic`, `gewisWebAuthentication` (in the wallet callback), `gewisLdapAuthentication`, `localAuthentication`, `refreshToken`. The shell adds no endpoint.
- **Domain wrappers (existing, `packages/api/src/domains/auth.ts`):** `useMaintenance`, `useGewiswebPublicToken`, `useGewisLdapLogin`, `useLocalLogin`, `useLogout`. Sign-in goes through `enterSession`, which discards a non-override token during maintenance.
- **Session (`@sudosos/api`):** the back office uses the shared `jwt_token`. `main.tsx` awaits `restoreSession()` before the first render and passes `onSessionChange` that calls `router.invalidate()`, like the wallet (`apps/wallet/src/main.tsx:32-66`). Guards read `readStoredSession()`; the layout reads `useSession()` (`hydrated`, `can`, `status`, `overrideMaintenance`).
- **New in `@sudosos/api` (N4):** an `onPermissionDenied` event in `auth-events.ts`, raised by the client's error interceptor on `403` with the text `You have insufficient permissions for the requested action.` (`middleware/policy-middleware.ts:67`; text match until `BE-11`). `SessionProvider` answers it with one de-duplicated `GET /authentication/refreshToken` for the current token and applies the result with `setSession`. Unit test: two denials in a row cause one refresh; a denial after sign-out causes none.
- **Pure logic (`apps/backoffice/src/layouts/nav.pure.ts`):** `visibleNav(entries, can)` groups entries by domain in fixed order, sorts by `order` then `id`, drops entries whose `requires` fails and empty groups; `activeEntry(entries, pathname)`; `routeCapability(matches)`; `assertUniqueIds(entries)`; `backofficeNext(raw)` passes `raw` through `sanitizeNextPath`, normalises it with `new URL(raw, origin)`, and returns pathname, query and hash when the pathname is `/backoffice` or starts with `/backoffice/`, else `/backoffice/`; `isLesserToken(token)` decodes `posId`. Unit tests cover each, plus the fail-closed walk of the route tree (section 3c).
- **Guard (`apps/backoffice/src/layouts/route-access.pure.ts`):** `routeRedirect(tree, status, location)` as in the wallet, with the pre-ToS target `/tos?next=/backoffice...` and document navigation for any path outside `/backoffice`.
- **Sign-in view logic (`features/shell/hooks/login.pure.ts`):** which methods show, from `/ping` and the GEWIS Web app: GEWIS Web only when ping says no maintenance and the app is configured. A unit test covers a GEWIS Web app cached before maintenance began, which `staleTime: Infinity` keeps in the cache.
- **Default-role test:** the permissions of every default role, as a checked-in fixture in `apps/backoffice/src/layouts/` in the `RoleWithPermissionsResponse` shape, run through `flattenPermissions` against every registered predicate; none may pass (`Seller` without its `organ` grants). The fixture cannot drift: a step in `e2e/specs/backoffice/shell.spec.ts` compares it with the system-default roles that `GET /rbac/roles` returns under verify (the endpoint is open to anyone signed in, `controller/rbac-controller.ts:66-70`).
- **Client state:** the session context, the router context with the nav list, the open sections sheet. No store libraries, no raw `useEffect`.
- **`@sudosos/ui`:** existing `Topbar`, `BrandLockup`, `Sidebar`, `SidebarGroup`, `SidebarItem`, `AppMenu`, `PageHeader`, `EmptyState`, `Alert`, `Card`, `Skeleton`, `Dialog` (sheet), `Collapse`. No new primitive. A `BackofficeShell` story set (loading, no access, overview, forbidden, maintenance banner, narrow) lives with the layout.
- **Scenario CLI (`backend/cli/scenario/backoffice-shell.ts`, on `next`):** `backoffice-role --name <name> [--grant <action:relation:Resource:attributes>]... [--revoke <action:relation:Resource:attributes>]... [--assign <email>]...` (creates the role when missing with `RBACService.createRole` and `addPermissions`; `--revoke` removes a permission as `DELETE /rbac/roles/:id/permissions/:entity/:action/:relation` does, `controller/rbac-controller.ts:107-110`; assigns through `RoleManager.setRoleUsers` with the full new member list, as the LDAP sync does), `backoffice-organ --name <name> --member <email>...` (creates an `ORGAN` user and sets its members with `AuthenticationService.setMemberAuthenticator`, `service/authentication-service.ts:432`). Reuses `arrange-user`, `profile-member`, `set-maintenance` and `delete-user`. Every command refuses to run outside `NODE_ENV=test`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-12` | Hardening (existing); go-live question in N4 | The sliding refresh re-signs the old payload, role names included (`authentication/token-handler.ts:109-117`; `middleware/token-middleware.ts:133-141`), and every policy checks the token's role names (`controller/rbac-controller.ts:72`; `rbac/role-manager.ts:105-110`). So removing someone from a role, by hand or by the 15-minute AD fetch, is never enforced for a session that keeps making requests: a token lives 3600 s and renews at half-life (`server-settings/setting-defaults.ts:32`; `index.ts:186`), so an active tab keeps the role indefinitely. Removing a permission from the role, or deleting the role, takes effect at once. New roles likewise reach a session only through sign-in or `GET /authentication/refreshToken`. | Re-derive roles on refresh. Until then the shell refreshes on every full load and after a refusal (N4), which shows removed permissions but not removed assignments. |
| `BE-maintenance-override-split` | Hardening | `update:all:Maintenance` and `override:all:Maintenance` are separate grants (`controller/server-settings-controller.ts:70-76`; `service/authentication-service.ts:570`). A custom role with only the first can turn maintenance on; then every call with its token except the toggle answers 503 (`middleware/restriction-middleware.ts:81-85`), including `/refreshToken`, so the back office cannot even load its permissions. The toggle also needs accepted terms (`middleware/restriction-middleware.ts:114-119`), see `BE-maintenance-tos-lockout`. | Grant `overrideMaintenance` to anyone who may update maintenance, or refuse such a role in `RBACService`. The shell does not special-case it (D6). |
| `BE-maintenance-tos-lockout` | Hardening | The maintenance toggle keeps the default `acceptedTOS` restriction (`controller/server-settings-controller.ts:70-76`; `middleware/restriction-middleware.ts:114-119`), but `/terms-of-service/latest` is mounted before `TokenMiddleware` and answers 503 to everyone during maintenance, override tokens included (`controller/root-controller.ts:70-75`; `middleware/restriction-middleware.ts:81-85`; `index.ts:231`). If a new terms version ships while maintenance is on, every admin is pre-ToS, nobody can read the terms to accept them, and nobody can turn maintenance off through the UI (N3). | Let the toggle skip the terms check (`acceptedTOS: false`), or serve the latest terms during maintenance. |
| `BE-session-organ-self-service` | Hardening | `AuthenticationResponse.organs` are `UserResponse`s without `productSelfService` (`service/authentication-service.ts:221-229`; `service/user-service.ts:128-148`), but the backend gives an organ member the `organ` relation on products and containers only when that flag is on (`controller/product-controller.ts:428-436`, `:446-453`; `controller/container-controller.ts:358`, `:378`). The JWT does carry it, because it stores the organs as full `User` entities (`service/authentication-service.ts:566`, `:571`; `authentication/token-handler.ts:82-83`; `entity/user/user.ts:256`), but that copy is stale until refresh and not a contract. A client cannot tell whether `Seller`'s `update:organ:Product` will work. | Add `productSelfService` to the organ entries of the authentication response; regenerate `@sudosos/api`. Needed before `backoffice/catalog` registers an organ entry. |
| `BE-deleted-organ-seller` | Hardening | `getUserOrgans` keeps organs that are deleted (`rbac/role-manager.ts:135-140`), and neither closing an account (`service/user-service.ts:422-441`) nor the LDAP sync's removal of an organ (`service/sync/user/ldap-sync-service.ts:112-130`) removes its memberships. Members of a deleted organ keep `Seller` and the `organ` relation on what it owned. | Filter deleted organs in `getUserOrgans`, or drop memberships when an organ is closed. Matters once organ entries exist (N1). |
| `BE-local-expiry-not-enforced` | Hardening | The daily job deactivates expired `LOCAL_USER` and `LOCAL_ADMIN` accounts (`service/user-expiry-service.ts:44-71`), but local sign-in checks neither `active` nor `expiryDate` (`controller/authentication-controller.ts:293`; `service/authentication-service.ts:321-338`). An expired `LOCAL_ADMIN` keeps signing in with `Super admin` (N5). | Refuse local sign-in after `expiryDate`, or drop admin roles for expired local accounts. |
| `BE-ldap-maintenance-side-effects` | Hardening (low) | During maintenance, LDAP sign-in still creates or binds the account, and every sign-in saves `lastSeen`, even when the client discards the token because it lacks the override (`gewis/gewis.ts:55-81`; `service/authentication-service.ts:555-562`; `packages/api/src/session.tsx` `enterSession`). | Refuse sign-in without the override during maintenance before any write, or document it. |
| `BE-11` | Hardening (existing) | Policy refusals are plain text (`middleware/policy-middleware.ts:67`), so N4 matches the message. | Structured error codes. |
| `BE-session-revocation` | Hardening (existing) | Sign-out only clears `jwt_token`; the token stays valid until it expires (`middleware/token-middleware.ts:119-130`). | As logged. S12 proves the client side only. |

## 9. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Every organ member gets `Seller` (`rbac/role-manager.ts:155-160`), which grants `organ` writes on products, containers and payout requests, and reads on all users, products, containers and points of sale (`rbac/default-roles.ts:263-304`). Product and container writes also need the organ's `productSelfService`, which the response lacks (`BE-session-organ-self-service`), and members of deleted organs keep `Seller` (`BE-deleted-organ-seller`). Other default roles hand every member grants that sound administrative, such as `AuthorizedBuyer`'s `create:all:Transaction` (`rbac/default-roles.ts:152-166`). Do committee members with only `Seller` use the back office, and may any entry show from grants every member holds? | Committee members: yes, they see exactly the entries whose predicates their `Seller` `organ` grants pass, once organ slices register them; until then the no-access page (S3). Grants every member or committee member holds (`all` reads, `AuthorizedBuyer`, `User`) never make an entry visible: no, enforced by the default-role unit test (section 2, rule 4). Fix `BE-session-organ-self-service` and `BE-deleted-organ-seller` before the first organ entry ships. | Yes, as proposed (maintainer, 2026-12-18) |
| `N2` | `POST /authentication/local` works during maintenance (`controller/authentication-controller.ts:111-117`). `LOCAL_ADMIN` accounts exist (`rbac/default-roles.ts:206-208`), including the dev seed, and `pnpm verify` has no LDAP server (`service/authentication-service.ts:352-357`). LDAP sign-in always yields a `MEMBER` (`gewis/gewis.ts:55-81`), and by default only `Super admin` holds `override:all:Maintenance` (`rbac/default-roles.ts:206-213`). So with default roles **no GEWIS admin can use the back office during maintenance**; only a local admin can. | Offer the local account form on `/backoffice/login` behind "Sign in with a local account", in and out of maintenance, without a reset link, for break-glass admins, the dev seed and the scenarios. And give the board's AD-mapped role (and the SudoSOS maintainers' role) `override:all:Maintenance` together with `update:all:Maintenance`, so GEWIS admins can sign in with their GEWIS account during maintenance (S9). If neither, nobody but a local admin gets in. | Yes, as proposed (maintainer, 2026-12-18) |
| `N3` | Pre-ToS tokens get 403 everywhere except accept, status and refresh (`middleware/restriction-middleware.ts:114-119`), and first-time LDAP or GEWIS members start without an acceptance (`service/authentication-service.ts:237-250`). The wallet already owns `/tos` and honours `next=/backoffice/...` (`apps/wallet/src/layouts/route-access.pure.ts:12`, `:42-46`). During maintenance the terms cannot load, for override tokens too, and the maintenance toggle needs accepted terms (`BE-maintenance-tos-lockout`). | Send pre-ToS sessions to the wallet's `/tos?next=/backoffice/...`; no second terms gate. A pre-ToS admin during maintenance sees the wallet's maintenance notice and must accept once maintenance is off, as `wallet/session` N3 decided. That fails when the pre-ToS admin is the one who must turn maintenance off, for example when a new terms version ships during maintenance; so fix `BE-maintenance-tos-lockout` before maintenance sign-in ships, or accept that maintenance is then turned off outside the UI. | Yes, as proposed (maintainer, 2026-12-18) |
| `N4` | Roles change in the background: the LDAP fetch overwrites assignments every 15 minutes (`cron.ts:167-170`; `rbac/role-manager.ts:170-191`), and `backoffice/access-control` edits them. Policies trust the role names in the token, and the sliding refresh keeps them (`BE-12`), so an unassignment is never enforced for an active tab; a removed permission or deleted role is. | In the client, refresh the session on every full load (as the wallet does) and once after a request answers `403 You have insufficient permissions…`, then re-evaluate the nav and the guard (S5, S6). No polling. Must `BE-12` be fixed before the back office goes live, so that taking an admin out of a role actually ends their access? Proposed: yes, because the client cannot revoke what the backend keeps accepting. | Yes, as proposed (maintainer, 2026-12-18) |
| `N5` | `active: false` is never checked for admin access (`middleware/token-middleware.ts:119-130`): an alumnus still in an AD role group keeps the role, and an expired `LOCAL_ADMIN` is deactivated but can still sign in (`service/user-expiry-service.ts:44-71`; `BE-local-expiry-not-enforced`). | Allow inactive members; the role assignment decides, not `active`. Show no notice. Expired local admins should not keep `Super admin`: fix `BE-local-expiry-not-enforced`. If the board wants inactive members out too, that is a backend rule (token minting or `getRoles`), not a client block. | Yes, as proposed (maintainer, 2026-12-18) |
| `N6` | The backend knows one GEWIS Web app, a public token and a secret, and no callback (`config.ts:332-333`); GEWIS Web returns the token "to the callback registered for the app" (`backend/docs/content/general/4-external-integrations.md:26`). The repo cannot show which callback the production app has. The wallet handles both `/auth/gewisweb/callback#token=` and `/login?token=` (`apps/wallet/src/features/session/routes.tsx:35-43`, `:60-66`), and the nonce the sign-in stores lives in `sessionStorage`, per origin and per tab. | Assume the production GEWIS Web app is registered with one of those wallet callbacks, and that one app serves wallet and back office: the back-office button then sends people through the wallet's callback, which continues to `/backoffice/...` after one origin is in place (section 4). Please confirm which callback is registered and that one app serves both. | Yes, as proposed (maintainer, 2026-12-18) |

### Decisions taken without a question (review in the PR)

- **D1.** Predicates run only on hydrated permissions; until then the shell shows its skeleton, after checking maintenance first. A JWT-only session has an empty permission list and would otherwise flash "no access".
- **D2.** Role names, user type, organ membership, `overrideMaintenance` and a 200 from any read never decide access. In particular `GET /rbac/roles` is never used as a probe.
- **D3.** Fail closed: a back-office route without `staticData.requires` renders the forbidden state, and a unit test fails on it. The overview's `signedIn` capability is shell-only.
- **D4.** One sign-out for both apps: they share `jwt_token`, and the copy says so. A separate admin origin (`docs/admin-access-keycloak.md`, section 2) would split it later.
- **D5.** GEWIS Web sign-in returns through the wallet's callback and continues to `/backoffice/...`; no second GEWIS Web app. This rests on the N6 assumption.
- **D6.** Sessions without the override see only the maintenance notice, even when they hold `update:all:Maintenance`; no special path to the toggle (`BE-maintenance-override-split`).
- **D7.** "Go to Wallet" is a plain document link to `/`, shown to everyone in the back office, in the sidebar footer and the account menu. A wallet link back to the back office is a wallet card (section 11).
- **D8.** The overview lists sections only, with no figures. A slice that wants a figure there proposes it in its own spec.
- **D9.** `next` on `/backoffice/login` accepts only back-office paths, matched on whole segments after normalising (`/backoffice-x` and `/backoffice/../balance` are refused).
- **D10.** A lesser token gets the no-access page; the shell never sends it to an endpoint.

## 10. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-18) and its findings are folded in.
- [x] All `N*` questions answered (maintainer, 2026-12-18); merged on `next` with this spec.
- [ ] `pnpm dev:wallet` with `pnpm dev:backoffice` (ports 5273 and 5275 today) and `pnpm verify` (separate ports, `scripts/verify.mjs:138-140`) serve the wallet and the back office on one origin: the wallet's server proxies `/backoffice` to the back-office server, or one static server serves both. The root `pnpm dev` starts only the backend and the legacy dashboard. S1, S8, S12 and S13 need this.
- [ ] The exact client `can()` has merged, with `RbacAction` widened to the backend's actions and without `*`; `nav.pure.ts` tests include a `*` relation, action and resource grant that must not match.
- [ ] Playwright specs in `e2e/specs/backoffice/shell.spec.ts` with ARIA handles, S1-S16 (S1, S4, S5, S6, S9 and S11 with the first access-control entry), plus the default-role fixture check.
- [ ] Unit tests for `nav.pure.ts`, `route-access.pure.ts` (including `posId`), `login.pure.ts`, the fail-closed and `signedIn` route walks, the default-role predicate test and the `onPermissionDenied` refresh.
- [ ] Shell stories per state with the loading/loaded size test.
- [ ] `pnpm check` passes, including EN/NL parity.
- [ ] `pnpm verify backoffice/shell` passes with proof in `e2e/proof/shell/`.
- [ ] New `BE-*` rows are in `specs/BACKEND_ISSUES.md` with their Draft cards.

## 11. Proposed board cards (SudoSOS v2)

Not created; the maintainer creates them.

**Backend (`develop`)**

| Card | Scope | Depends on |
|---|---|---|
| Put organ self-service in the session | `BE-session-organ-self-service`; regenerate the client | none |
| Let maintenance editors pass maintenance | `BE-maintenance-override-split`, `BE-maintenance-tos-lockout` (N3) | none |
| Re-derive roles on refresh | `BE-12` (N4 go-live question) | none |
| Drop deleted organs from `Seller` | `BE-deleted-organ-seller` (N1) | none |
| Stop expired local admins from signing in | `BE-local-expiry-not-enforced` (N5) | none |
| Keep maintenance sign-ins without override side-effect free | `BE-ldap-maintenance-side-effects` | none |

**Frontend (`next`)**

| Card | Scope | Depends on |
|---|---|---|
| Match backend RBAC exactly in `can()` | The separate exact-match PR for `packages/api/src/rbac.ts` | none |
| Serve wallet and back office on one origin | Dev and verify proxy for `/backoffice`; doctor check | none |
| Back-office shell, guard and nav contract | Section 3 and 4, layout, overview, no-access, forbidden, not found, skeleton, "Go to Wallet", sign-out; S2, S4 (not-found half), S12-S16; Scenario CLI | `can()` card; one-origin card for S12, S13 |
| Back-office sign-in | `/backoffice/login` with GEWIS Web (N6), GEWIS account and local account (N2); pre-ToS hand-off (N3); maintenance; S7, S8, S10 | shell card |
| Refresh permissions after a refusal | `onPermissionDenied` in `@sudosos/api` (N4); S5, S6 | shell card; first access-control entry |
| Prove the nav with the first section | S1, S3, S4 (forbidden half), S9, S11 against the access-control entry | `backoffice/access-control` routes |

**Wallet (`next`)**

| Card | Scope | Depends on |
|---|---|---|
| Link from the wallet to the back office | Show "Go to back office" to people with at least one back-office entry; needs the entry predicates in a shared package so the wallet can evaluate them without importing the back office | shell card |
