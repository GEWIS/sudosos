# SudoSOS Frontend Architecture & Transformation Plan

Rebuild the SudoSOS frontend from scratch into three focused **React 19** apps (`apps/wallet`, `apps/pos`, `apps/backoffice`) backed by shared `@sudosos/*` workspace packages. Every slice is designed from the backend domain model (`backend/docs/content/general/` and OpenAPI), never cloned from legacy `frontend/` views.

This plan supersedes in-place frontend refactor Stops 7, 8, 11, and 12 from `ai-native-sudosos.md`. Legacy `frontend/` is strictly quarantined and frozen to bugfixes only until each new app replaces it.

## 1. Core Principles & Architecture Decisions

| Area | Decision | Why |
|---|---|---|
| Nomenclature & RBAC alignment | Three apps mapped 1-to-1 to SudoSOS's three auth/RBAC scopes: **`wallet`** (`own` scope), **`pos`** (`POINT_OF_SALE` till token), and **`backoffice`** (`organ` + `all` scope). | Drops the overloaded legacy "dashboard" term and stops mislabeling committees and treasurers as "admins". Folder and package names tell humans and agents what belongs where. |
| Legacy quarantine | **Hard wall around `frontend/`.** Feature agents never read or import from `frontend/`. Specs and slices come from `backend/docs/`, OpenAPI, and product intent. | Agents copy whatever code they open. Keeping `frontend/` out of agent context stops legacy IA sprawl, stale-store workarounds, and CSS debt from bleeding into the new codebase. |
| Trunk & ownership | Long-lived `next` trunk branch with additive top-level `apps/`, `packages/`, `specs/`, and `e2e/` directories; sync `develop -> next` via regular merge commits (never rebase `next`). Feature PRs rebase onto `next`. | New apps own canonical names from commit 1 (`@sudosos/*`, `apps/*`, `packages/*`), zero collisions with legacy names (`sudosos-dashboard`, `@sudosos/point-of-sale`, `@sudosos/sudosos-frontend-common`), conflict-free syncs from `develop`, and zero renames when `frontend/` is deleted. |
| Framework & ecosystem | **React 19 + TypeScript + Vite**, native **TanStack Query / Table / Router**, **`react-hook-form` + `zod`**. | Peak AI-agent fluency across the entire stack, first-class TanStack types (no Vue-port reactivity footguns), and zero dependency on legacy Vue/OpenVue/Pinia patterns. |
| Auth & public-surface topology | No separate `auth` app. Shared `@sudosos/auth` package; `wallet` (`/`) and `backoffice` (`/backoffice`) share one origin (`sudosos.gewis.nl`), while `pos` stays origin-isolated (`pos.sudosos.gewis.nl`). Inside `apps/wallet`, structurally split routes into explicit layout trees: **`public`** (zero JWT, zero ToS: `/pay/:id`, `/login`, `/passwordreset`, `/terms`, `/auth/gewisweb/callback`), **`pre-tos`** (`/tos`, forbidden from firing dashboard queries and mandatory `GET /v1/authentication/refresh-token` after accept), and **`authenticated`** (allows `active: false` alumni/inactive users for balance, exact-debt payoff, and payout requests). During maintenance (`maintenanceMode: true`), `apps/wallet` disables login and shows a maintenance screen to everyone except an already-signed-in `overrideMaintenance: true` session; `apps/backoffice` owns `/backoffice/login` (GEWISWeb SSO, plus GEWIS LDAP as the maintenance sign-in) and provides a "Go to Wallet" nav link using the shared-origin `jwt_token`. | Backend uses `localStorage` Bearer JWTs, one GEWISWeb callback URL, one `FRONTEND_URL` for `/auth/qr/confirm`, unauthenticated `/v1/public/payment-requests/:id` + `/v1/stripe/public` for accounts that do not log in (alumni #139, `INVOICE` #197), strict pre-ToS 403 gating (`docs/backend-nuance-audit.md`), and maintenance-exempt admin login only on `/authentication/local` + `/authentication/GEWIS/LDAP`. |
| API client & codegen | Generate `@sudosos/api` directly from `backend/out/swagger.json` using **`@hey-api/openapi-ts`** (`@hey-api/client-fetch` + `@tanstack/react-query` + `zod`, zero Java). Leave `@gewis/sudosos-client` untouched for legacy `frontend/` and npm. | Removes Java from frontend development, drops Axios, auto-generates typed `queryOptions`/`mutationOptions`/`queryKey` factories and Zod schemas, and leaves only thin hand-written invalidation and `staleTime: 0` domain wrappers. |
| Server & client state | **No Redux / Zustand / Pinia server caches.** TanStack Query (`@tanstack/react-query`) owns all server state via domain hooks in `@sudosos/api` (`staleTime: 0` on money/POS queries). Small React Context hooks own client state (session, POS till token, POS cart, terminal payment FSM). TanStack Router search params own filters and pagination. | Eliminates hand-written stale caches at the architecture level; makes backoffice tables shareable and refresh-safe via typed URL search params. |
| Clean-room UI kit | Build `@sudosos/ui` on **Tailwind v4 semantic CSS tokens** (porting all 8 GEWIS color themes cleanly) + **`shadcn/ui` (Radix UI + Tailwind v4)** + **`@tanstack/react-table`**. Scope Storybook + `@storybook/addon-vitest` + `addon-a11y` to `packages/ui` and complex stateful widgets. | Completely severs legacy PrimeVue/OpenVue/Sass debt without hand-rolling 25 accessible primitives from scratch, while keeping CI fast. |
| Verification | Human-approved user stories in `specs/` drive Playwright E2E specs asserted against **real backend state and balance invariants** via Scenario CLI (Stop 16). Keep optional legacy smoke cross-checks only on the 5 core money flows. | Verifies real product behavior without coupling specs to legacy UI flows or maintaining 33 legacy Playwright adapters. |
| Coordination | Repo-tracked slice specs (`specs/<app>/<slice>.md`) paired with one GitHub Project v2 board using **Draft items** (zero repo issues created per slice). | Keeps `GEWIS/sudosos/issues` clean for real bugs/requests while giving humans a visual claim board and agents local deterministic specs. |

## 2. Workspace Layout

Everything new is additive alongside `backend/` and `packages/sudosos-client/`, with zero imports crossing into `frontend/`:

```text
backend/                           # Source of truth: API, RBAC, domain docs, Scenario CLI
frontend/                          # QUARANTINED legacy apps (bugfixes only; no agent reads)
apps/
  AGENTS.md                        # Slim React/frontend rules + Rule Ledger (<80 lines)
  wallet/                          # @sudosos/wallet (port 5273): own-scoped user app (/)
  pos/                             # @sudosos/pos (port 5274): kiosk till app (pos.sudosos.gewis.nl)
  backoffice/                      # @sudosos/backoffice (port 5275): organ/all app (/backoffice)
packages/
  sudosos-client/                  # @gewis/sudosos-client (untouched for legacy & npm)
  api/                             # @sudosos/api: HTTP client, useSession, RBAC can(),
                                   #   TanStack Query client & typed domain hooks
  auth/                            # @sudosos/auth: GEWISWeb/local login, reset, ToS, QR confirm
  ledger/                          # @sudosos/ledger: account history logic and components, shared by wallet and backoffice
  ui/                              # @sudosos/ui: Tailwind v4 (8 GEWIS themes), shadcn/ui,
                                   #   TanStack Table, Storybook + Vitest + a11y
  i18n/                            # @sudosos/i18n: shared i18next EN/NL setup + parity check
  eslint-config/                   # @sudosos/eslint-config: deslop boundary & guardrail rules
specs/
  SLICE_TEMPLATE.md                # Standard template for every slice spec
  wallet/                          # Approved user stories (7 files)
  pos/                             # Approved user stories (3 files)
  backoffice/                      # Approved user stories (16 files, incl. operations/)
e2e/
  drivers/                         # Semantic Playwright drivers for apps/{wallet,pos,backoffice}
  fixtures/                        # Scenario CLI bridge + backend/balance invariant assertions
  specs/                           # Behavioral Playwright specs (1-to-1 with specs/)
  smoke-oracle/                    # Optional legacy smoke cross-check (5 core money flows only)
```

### Feature layout (zero shared-file conflicts)

Inside every app (`apps/{wallet,pos,backoffice}/src/features/<slice>/`):

```text
features/<slice>/
  routes.tsx                       # Auto-registered via import.meta.glob
  locales/
    en.json                        # Auto-merged via import.meta.glob
    nl.json
  hooks/
    use*.ts                        # Focused React hooks (no raw useEffect)
    *.pure.ts                      # Pure domain math/state transitions (unit-tested)
  components/
    *.tsx
    *.stories.tsx                  # Only for complex stateful widgets (primitives live in packages/ui)
  views/
    *View.tsx
```

Auto-registering `routes.tsx` and `locales/{en,nl}.json` via Vite `import.meta.glob` eliminates shared-file merge conflicts across parallel contributors. Each backend domain lives in its own `packages/api/src/domains/<domain>.ts` owning query keys, query hooks, and mutation invalidation.

## 3. Deslop Guardrails (Built In From Commit 1)

Following `deslop-repo`, enforce rules as high on the ladder as possible before opening the board. Because `apps/` and `packages/` start clean, there are zero baselines or ratchets.

### Level 1: Architecture
- **Quarantine wall:** `apps/` and `packages/` have zero runtime or build dependency on `frontend/`.
- **No store libraries:** no Pinia, Redux, or Zustand anywhere in `apps/` or `packages/`.
- **One API layer:** `@sudosos/api` owns the HTTP client, token refresh (`Set-Authorization`), typed error normalization, and all TanStack Query hooks (with `staleTime: 0` on financial/POS queries).
- **One UI kit:** `@sudosos/ui` exports strictly typed, accessible `shadcn/ui` + Radix + TanStack Table primitives styled solely with Tailwind v4 theme tokens.
- **One motion language:** overlays in `@sudosos/ui` open on a critically damped spring (`ease-spring`, no overshoot) from their trigger and close along the same path in 150 ms (`ease-exit`); selects close at once so a quick reopen never loses a key. Reduced motion swaps all of it for a 120 ms fade. Tokens and keyframes live in `packages/ui/src/themes/tokens.css`.
- **One form stack:** `react-hook-form` + `@hookform/resolvers/zod` + `zod` everywhere.
- **Explicit client-state hooks:**
  - `useSession()` (`@sudosos/api`): JWT, decoded user/organs, `can(action, relation, resource, attr)`, login/logout.
  - `usePosSession()` (`@sudosos/pos`): till `POINT_OF_SALE` JWT (`pos_jwt_token`), switch/clear till.
  - `useCart()` (`@sudosos/pos`): pure cart line items, buyer ID, locked-in operator (`cart.pure.ts` for amounts and totals); buyer profile and balance come from TanStack Query.
  - `useTerminalPayment()` (`@sudosos/pos`): explicit finite state machine (idle, created, processing, succeeded, failed, cancelled).
  - Table filters, sorting, and pagination live in TanStack Router typed URL search params.

### Level 2: Static Analysis & Custom ESLint Rules
Every package and app enables `strict: true` and `noUncheckedIndexedAccess: true`. `@sudosos/eslint-config` enforces 12 rules with fix-directing messages:

1. **Quarantine boundary:** forbid any import resolving into `frontend/`, `vue`, `openvue`, `@openvue/*`, `@sudosos/sudosos-frontend-common`, or `@sudosos/themes`.
2. **No ad-hoc state stores:** forbid importing `pinia`, `redux`, `@reduxjs/toolkit`, or `zustand`.
3. **No direct API / query plumbing in apps:** forbid `axios`, `@gewis/sudosos-client`, raw `fetch(`, and raw `useQuery`/`useMutation` from `@tanstack/react-query` inside `apps/**` and `packages/auth/**` (message points to `@sudosos/api` domain hooks).
4. **No raw Radix imports in apps:** forbid `radix-ui` / `@radix-ui/*` inside `apps/**` and `packages/auth/**` (message points to `@sudosos/ui`).
5. **One styling system:** forbid raw hex color strings (`#rrggbb`) in `apps/**` TSX and forbid `.css`/`.scss`/`.sass` imports inside `apps/**/src/features/**` (message points to Tailwind v4 semantic tokens in `@sudosos/ui`).
6. **Ban raw `useEffect`, reloads, and raw timers in apps:** forbid `useEffect`, `location.reload`, `window.location.reload`, `setTimeout`, and `setInterval` in `apps/**` and `packages/auth/**` (message points to render-time derivation, TanStack Query callbacks, or vetted helpers in `@sudosos/api` / `@sudosos/ui`).
7. **Feature isolation:** forbid cross-feature imports (`features/A` importing `features/B`) and static imports from app shells into `features/*`.
8. **No module-level mutable state:** forbid top-level mutable `let`/`var` stores in `apps/**` and `packages/auth/**`.
9. **Hook hygiene:** files in `hooks/` must follow `use*.ts` or `*.pure.ts` naming.
10. **Suppression gate:** `@eslint-community/eslint-comments/require-description` required; forbid `@ts-ignore` and `as any` (`@typescript-eslint/no-explicit-any`).
11. **No code comments:** `sudosos/no-comments` rejects every comment in `apps/`, `packages/`, and `e2e/` (only tool directives pass, and disabling the rule is forbidden).
12. **One page shell:** `sudosos/no-raw-page-main` forbids raw `<main>` elements in `apps/wallet` and `apps/backoffice` so every page goes through `PageShell` (`@sudosos/ui`), keeping the header and footer pinned while only `<main>` scrolls.

Every lint rule is proven to fail against a deliberate scratch break in `packages/eslint-config/src/rules.test.ts`.

### Identical Local & CI Command

```bash
pnpm check
```

Runs in order across all new workspaces (`packages/{api,auth,ledger,ui,i18n,eslint-config}`, `apps/{wallet,pos,backoffice}`, and `e2e/`): `check:scripts` + `check:ledger` + `tsc --noEmit` + ESLint (all 11 deslop rules) -> Vitest unit/hook/i18n/Storybook a11y tests (`pnpm test:apps`).

The tests run once from the root `vitest.config.mts` (`pnpm test:apps`), which writes one coverage report to `coverage/`. On PRs to `next`, Apps CI posts that coverage per package and per changed file, against the latest `next` run. `check-and-verify` fails when a package's line or branch coverage drops more than 0.5 points against that run (`scripts/coverage-ratchet.mjs`). Add the `allow-coverage-drop` label when a drop is intended, for example when deleting tested code.

### Level 3: Verification (User Stories + Backend-Asserted Playwright + Storybook)
- **Storybook in `packages/ui` (+ complex widgets):** Every `@sudosos/ui` primitive ships stories across light/dark and GEWIS themes, verified via `@storybook/addon-vitest` and `@storybook/addon-a11y`. Complex stateful widgets (POS keypad, fine-round stepper) add focused stories; thin CRUD views rely on Playwright.
- **Behavioral Playwright specs (`e2e/`):**
  - Specs in `e2e/specs/<app>/<slice>.spec.ts` encode approved user stories from `specs/<app>/<slice>.md`.
  - Scenario CLI (Stop 16, core commands built in Wave 0) arranges real backend state through backend services before each test.
  - Drivers interact solely via ARIA roles, accessible names, or `data-testid` handles, asserting **both** visible UI updates (zero reloads) and real backend API/DB state plus the balance invariant.
  - One command runs a slice and saves traces and screenshots to `e2e/proof/<slice>/`:

```bash
pnpm verify <app>/<slice>
```

  - `pnpm verify` compiles the backend once, seeds a template SQLite database, and boots an isolated compiled backend, persistent Scenario HTTP server, and built app preview servers per Playwright worker, so it runs next to a `pnpm dev:*` server. CI splits specs across six machines (`pnpm verify --shard=<n>/6`, two isolated workers each), runs static checks and three sharded Vitest jobs in parallel, merges coverage, and passes `check-and-verify` only when every job passes.

- **Optional 5-flow legacy smoke oracle (`e2e/smoke-oracle/`):** Only the 5 core money flows (POS purchase, Stripe top-up, invoice creation, fine round, payout request) carry an optional sanity check against frozen `frontend/`.

### Level 4: Slim `apps/AGENTS.md`
Keep `apps/AGENTS.md` under 80 lines: quarantine rule ("never read `frontend/`"), folder map, `pnpm check` and `pnpm verify` commands, golden slice pointer, and a live Rule Ledger. Any repeated agent mistake graduates to Level 1 or Level 2 in the same PR.

## 4. Domain-Driven Slice Map (Wave 0 + 26 Slices)

Derived directly from the 37 backend controllers (`backend/src/controller/*`) and domain docs (`backend/docs/content/general/1-core-concepts.md`, `2-key-workflows.md`). Backend-only controllers (`root`, `test`, `stripe-webhook`, `base`) have no UI slice.

### Wave 0: Foundations (1-2 maintainers, sequential)
1. **`w0-workspace`:** Wire `apps/*` and `packages/*` in `pnpm-workspace.yaml`, strict TS base config, `pnpm check`, CI workflow on `next`, and slim `apps/AGENTS.md` with the `frontend/` quarantine rule.
2. **`w0-packages`:** Scaffold `@sudosos/eslint-config` (prove all 9 lint rules fail on scratch breaks), `@sudosos/i18n`, `@sudosos/api`, `@sudosos/ui` (Tailwind v4 + 8 GEWIS themes + starter `shadcn/ui` / `@tanstack/react-table` primitives + Storybook/Vitest/a11y), and `@sudosos/auth`, plus the 3 app shells (`wallet`, `pos`, `backoffice`).
3. **`w0-harness`:** Build core Scenario CLI commands in `backend/cli/` (Stop 16: arrange users, balances, POS, containers/products, payment requests, invoices, fines via backend services) + `e2e/` Playwright runner (`pnpm verify`) with backend assertion fixtures and proof output.
4. **`w0-golden-slice`:** Deliver `wallet/balance-and-topup` end-to-end (approved spec, API hooks, pure logic, hooks, Playwright spec + proof) as the spotless reference every contributor and agent copies.

### Wave 1: `apps/wallet` (`public` + `pre-tos` + `own` scopes, port 5273, 7 slices)
First cutover target. Covers everything a member or external account holder does for themselves, with zero backoffice or POS weight.

| Slice | Domain & user jobs | Backend controllers |
|---|---|---|
| `wallet/session` | **Golden reference slice.** Unified public login/reset/ToS routes (`/login`, `/passwordreset`, `/terms`, `/auth/gewisweb/callback`), isolated pre-ToS gate (`/tos` + mandatory `/refreshToken`), POS QR confirm (`/auth/qr/confirm`) via `@sudosos/auth`, and maintenance gate (`/v1/ping`: disables wallet login during maintenance; allows already-signed-in `overrideMaintenance` sessions through with a banner). | `root`, `authentication`, `gewis-authentication`, `authentication-secure`, `terms-of-service`, `authentication-qr` |
| `wallet/public-pay` | **Unauthenticated share-link checkout (`/pay/:id`)** mounted outside `wallet` auth and ToS guards, targeting alumni (`active: false`), `INVOICE`, and external payers via trimmed `PublicPaymentRequestResponse` + unauthenticated `/v1/stripe/public`. | `payment-request-public`, `stripe-webhook` (`/stripe/public`) |
| `wallet/balance-and-topup` | Current balance, Stripe top-up (allowing `active: false` accounts), view/create/cancel own `PaymentRequest` links, recent activity preview. | `balance`, `stripe`, `payment-request` (`own`) |
| `wallet/activity` | Full personal ledger (own purchases & transfers, URL search-param pagination/filters, entry detail) on the shared `@sudosos/ledger` package. | `user` (`/financialmutations`), `transaction` (`own`), `transfer` (`own`) |
| `wallet/payouts` | Request or cancel own balance payout to a bank account. | `payout-request` (`own`) |
| `wallet/profile` | Profile info, PIN, password & email changes, card unlink, email preferences, data-processing consent, colour theme. See [specs/wallet/profile.md](../specs/wallet/profile.md). | `user` (`own`), `user-notification-preference` |
| `wallet/wrapped` | SudoSOS Wrapped: a yearly look back told as a deck of cards, compared with the year before, with a picture to share. Shown only while `wrappedEnabled` is on. See [specs/wallet/wrapped.md](../specs/wallet/wrapped.md). | `user` (`/wrapped`), `server-settings` |

### Wave 2: `apps/pos` (`POINT_OF_SALE` scope, port 5274, 3 slices)

| Slice | Domain & user jobs | Backend controllers |
|---|---|---|
| `pos/till-pairing` | Pair a kiosk to a POS from a signed-in phone and keep it paired (`usePosSession`). See [specs/pos/till-pairing.md](../specs/pos/till-pairing.md). | `authentication`, `point-of-sale` |
| `pos/operator-unlock` | Unlock till via PIN keypad or NFC card, rotating active banners on the full-size locked till, switch or unpair the till, link a card, deactivated/ToS feedback, maintenance/offline overlays. See [specs/pos/operator-unlock.md](../specs/pos/operator-unlock.md). | `authentication`, `server-settings`, `banner`, `root` |
| `pos/checkout` | Products, order and checkout for self-service and staffed tills, ranked buyer picker, cashier picker, live sales history over WebSockets, "-18" mark, debt checks, sounds and product flight (PR 1 shipped; self-service charging others and guest card payments follow in PR 2 and PR 3). See [specs/pos/checkout.md](../specs/pos/checkout.md). | `point-of-sale`, `container`, `product`, `user`, `balance`, `transaction`, `terminal-payment`, `banner` |

### Wave 3: `apps/backoffice` (`organ` + `all` scope at `/backoffice`, port 5275, 17 slices: shell + 16 domain slices)
Prerequisite micro-slice: `backoffice/shell` (RBAC-filtered navigation grouped by the 6 domains below, landing summary, `/backoffice/login` mounting `@sudosos/auth` with GEWISWeb SSO + GEWIS LDAP, where LDAP is the maintenance sign-in because admins are members and have no local password, and a "Go to Wallet" nav link using the shared-origin `jwt_token`). Once `backoffice/shell` merges, all 16 domain slices run cleanly in parallel.

Later, outside these waves: putting all admin access behind Keycloak, see [admin-access-keycloak.md](./admin-access-keycloak.md).

| Domain | Slice | User jobs | Backend controllers |
|---|---|---|---|
| People & Access | `backoffice/users` | User & organ directory, create/edit/deactivate accounts, inspect balance/ledger, waive fines. | `user`, `balance`, `debtor` (waive) |
| People & Access | `backoffice/access-control` | Manage roles, permission matrix (`action:relation:resource:attr`; `attributes` is a field allowlist, actions include non-CRUD verbs, and `SudoSOS - *` roles are DB-only — see [backend-nuance-audit §4](./backend-nuance-audit.md#4-production-role--permission-shape)), and role assignments. | `rbac` |
| People & Access | `backoffice/api-keys` | System-wide API keys with a name, scopes, last use and optional expiry date: create, change, roll and revoke. See [specs/backoffice/api-keys.md](../specs/backoffice/api-keys.md). | `api-key` (new, `BE-api-keys`) |
| Catalog & Points of Sale | `backoffice/catalog` | Products & immutable revisions, product categories, VAT groups, product images, containers & container owners (sellers). | `product`, `product-category`, `container`, `simple-file`, `vat-group` (read) |
| Catalog & Points of Sale | `backoffice/points-of-sale` | POS CRUD, immutable revisions, container assignment, auth mode, container sales summaries. | `point-of-sale`, `transaction-summary` |
| Money In | `backoffice/invoices` | Eligible transaction discovery, create/edit/cancel invoices, `InvoiceUser` billing defaults (inline + `Invoicing` tab on user detail), backend PDF download (`pdf-compiler` in `backend/` is the sole PDF solution; no external `pdf-gen` service and no duplicated frontend print templates). | `invoice` |
| Money In | `backoffice/payment-requests` | Create fixed-amount Stripe payment links for any user, track derived status, cancel, out-of-band `mark-fulfilled`. | `payment-request` |
| Money In | `backoffice/debt-and-fines` | Three screens. Debt & fines: active debtors, fine round stepper (two-date `A`/`F`/`W` eligibility, handout + notify), fine history and reports. Write-offs: inactive debtors and past write-offs. Administrative costs: yearly stepper, handed out costs and reports. | `debtor`, `write-off`, `inactive-administrative-cost` |
| Money Out | `backoffice/member-payouts` | Review, approve, process, and cancel member `PayoutRequest`s, backend PDF download (`pdf-compiler` in `backend/` is the sole PDF solution; no external `pdf-gen` service). | `payout-request` |
| Money Out | `backoffice/seller-settlements` | Seller directory and date-range `SellerPayout` settlement with per-revision VAT breakdown (`own`/`organ` for committees + `all` for treasurers). | `seller-payout`, `user` (sellers) |
| Ledger & Accounting | `backoffice/transactions-transfers` | Transaction search, detail, buyer/amount edits (loading historical POS revision), categorized transfers & aggregates. | `transaction`, `transfer` |
| Ledger & Accounting | `backoffice/financial-reporting` | Financial overview: SudoSOS balance and its change per transfer category, to compare with the BAC books; VAT group management. | `balance`, `transfer` (read), `vat-group` |
| Operations | `backoffice/audit-log` | Audit log viewer: who changed what, and what it was before. | `audit` |
| Operations | `backoffice/operations/banners` | Banners CRUD + images. | `banner`, `simple-file` |
| Operations | `backoffice/operations/server-settings` | Maintenance & Wrapped toggles, service message for the wallet, and the categories tills open on. | `server-settings` |
| Operations | `backoffice/operations/user-sync` | User sync preview. | `sync` |

## 5. Multi-Contributor & Multi-Agent Flow

### Coordination board (zero issue spam)
Do **not** create 26+ GitHub Issues in `GEWIS/sudosos`. Instead:
- Maintain one **GitHub Project v2** ("SudoSOS v2", Project #14) populated with **Draft items** (one card per Wave 0 step, slice, and backend work item). Draft items never appear in `GEWIS/sudosos/issues`.
- Fields: `Status`, `Wave` (0/1/2/3), `App` (`foundation`/`wallet`/`pos`/`backoffice`/`backend`), `Domain`, `Kind` (`Slice`/`Story`/`Backend work`/`Foundation`), `Spec Path`.
- Columns: `Backlog` -> `Spec in Review` -> `Ready` -> `In Progress` -> `In Review` -> `Verified`.
- The board is the only status source; there is no checked-in copy. Read it with `gh project item-list 14 --owner GEWIS` and move cards with `gh project item-edit`.

### Two-stage PR flow per slice

#### Stage A: Two-Agent Domain Spec PR (~5 min human review)
1. Contributor claims a `Backlog` Draft card and moves it to `Spec in Review`.
2. **Pass 1 (Spec Author):** Agent reads four backend sources (never `frontend/`): `backend/docs/content/general/`, entity/service module JSDoc & validators, `git log`/linked issues, and `docs/backend-nuance-audit.md` + `backend/src/index.ts` + `default-roles.ts` + the live `role`/`permission` tables (GEWIS-managed roles are DB-only, see [backend-nuance-audit §4](./backend-nuance-audit.md#4-production-role--permission-shape)). It drafts `specs/<app>/<slice>.md` using `specs/SLICE_TEMPLATE.md`, including the mandatory **Auth Surface & Account-State Eligibility** table.
3. **Pass 2 (Fresh-Context Nuance Auditor subagent):** Spawn a separate read-only subagent with zero prior chat history using `docs/nuance-auditor-prompt.md` to attack the draft across all 6 backend layers (`index.ts`, policies/relations, async validators, RBAC defaults, services/entities, subscribers/client-only rules). Fold every `file:line` finding into the spec and surface 3-5 pointed **Maintainer Nuance Questions**.
4. Contributor opens a small docs PR against `next`. A maintainer answers the 3-5 nuance questions and merges (backporting any issue-only or code-only nuance into `backend/docs/content/general/`).
5. Card moves to `Ready`.

#### Stage B: Slice Implementation PR (independent, agent-driven)
1. Contributor claims a `Ready` Draft card, assigns themselves, and moves it to `In Progress`.
2. Branch off `next` (for example `feat/backoffice-payment-requests`).
3. Agent reads `apps/AGENTS.md`, `specs/<app>/<slice>.md`, and the Golden Slice (`apps/wallet/src/features/session/`). It **never** opens `frontend/`.
4. **Shared UI primitives first (when needed):** land missing generic primitives in `@sudosos/ui` in a small prep PR with Storybook + a11y tests so parallel slices reuse them immediately.
5. **Build the slice TDD-first:**
   - Write `e2e/specs/<app>/<slice>.spec.ts` + any missing Scenario CLI helper from the approved user stories.
   - Add domain query/mutation hooks in `packages/api/src/domains/<domain>.ts`.
   - Implement pure logic (`*.pure.ts`) + hooks (`use*.ts`) + Vitest unit tests.
   - Implement views + components + auto-registered `routes.tsx` + colocated `locales/{en,nl}.json` + `e2e/drivers/`.
6. **Prove it locally:** run `pnpm check` and `pnpm verify <app>/<slice>`.
7. **Open PR against `next`** (linking the Draft card; the agent writes the PR description, since the AI Contribution Policy does not apply to `next`). Attach proof artifacts (Playwright report + screenshots). Move card to `In Review`.
8. **Proof-first review:** maintainer judges user-story coverage, Playwright proof, and API/RBAC correctness rather than style nitpicks (already enforced by `pnpm check`). Merge -> move card to `Verified`.
   - `next` only takes PRs, and Apps CI's `check-and-verify` must pass first. `gh pr merge --squash --auto` merges as soon as it does.

## 6. Trunk Sync & Cutover

- **Syncing `develop -> next`:** Merge `develop` into `next` weekly (or immediately after backend OpenAPI changes) and verify `pnpm check`. Never rebase `next`.
- **Cutover milestones:**
  1. **Milestone 1 (`wallet` live):** Merge `next` into `develop`, route `/` -> `apps/wallet` on test, verify, then cut over user traffic.
  2. **Milestone 2 (`pos` live):** Cut over `apps/pos` after kiosk hardware testing (NFC/EAN scanners, terminal payment, offline/reconnect overlays).
  3. **Milestone 3 (`backoffice` live & legacy deleted):** Route `/backoffice` -> `apps/backoffice`, verify, then delete `frontend/` and `e2e/smoke-oracle/` in one clean commit with zero package or app renames.
