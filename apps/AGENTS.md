# SudoSOS Frontend (`apps/` & `packages/`)

Clean-room React 19 frontend split by SudoSOS auth/RBAC scope. Read [docs/frontend-architecture.md](../docs/frontend-architecture.md) for the full transformation plan.

## Quarantine & nuance rules

- **Never read, copy, or import from `frontend/`.** Author specs and code from `backend/docs/content/general/`, entity/service JSDoc & validators, `docs/backend-nuance-audit.md`, and `specs/`.
- **Keep `backend/src/` off `next` and never mask Tier 1 backend defects in UI:** Log every discovered backend bug, wrong Swagger type, or missing server-side check in [specs/BACKEND_ISSUES.md](../specs/BACKEND_ISSUES.md) and as an `App: backend` Draft card on [SudoSOS v2](https://github.com/orgs/GEWIS/projects/14). Fix Tier 1 blockers in a separate PR targeting `develop` (then merge `develop -> next` and run `pnpm generate:api`) instead of adding casts or workaround slop in `apps/` or `packages/`. Only Scenario CLI helpers belong directly on `next`: add a slice's fixtures as `backend/cli/scenario/<app>-<slice>.ts` exporting `register(program)`.
- **Two-agent Stage A:** Before opening any Stage A spec PR, run a fresh read-only Nuance Auditor on the draft spec with the prompt in [docs/nuance-auditor-prompt.md](../docs/nuance-auditor-prompt.md). The [`nuance-audit` skill](../.agents/skills/nuance-audit/SKILL.md) has the steps.
- **Permission rows are field allowlists:** `permission.attributes` is a JSON field array or `["*"]` and `can()` checks one field at a time (`packages/api/src/rbac.ts`); actions include non-CRUD verbs (`acceptToS`, `authenticate`, `override`, `notify`, `approve`) and the `SudoSOS - *` roles are DB-only rows, some with zero permissions. See [docs/backend-nuance-audit.md §4](../docs/backend-nuance-audit.md#4-production-role--permission-shape).
- **No backwards compatibility until `next` merges into `develop`:** Until [that merge](../docs/frontend-architecture.md#6-trunk-sync--cutover) the new apps have no users, so nobody has old links, bookmarks or stored data from an earlier version of them. When you rename a search param, route, storage key or component prop, replace it everywhere and delete the old one. Do not add redirects, aliases, fallbacks, migrations or tests for the old form, and do not describe in a PR or spec what happens to it. Bridges from the legacy dashboard, such as `/admin` to `/backoffice`, are not covered by this rule.

## Repo map

- `apps/wallet` (`@sudosos/wallet`, `/`): `own`-scoped user self-service (port 5273).
- `apps/pos` (`@sudosos/pos`, `pos.sudosos.gewis.nl`): `POINT_OF_SALE` kiosk till (port 5274).
- `apps/backoffice` (`@sudosos/backoffice`, `/backoffice`): `organ` + `all`-scoped management (port 5275).
- `packages/api` (`@sudosos/api`): single HTTP client, session/RBAC (`useSession`, `can`), TanStack Query domain hooks (`staleTime: 0` on money/POS).
- `packages/auth` (`@sudosos/auth`): GEWISWeb/local login, password reset, ToS, QR confirm.
- `packages/ledger` (`@sudosos/ledger`): account history logic and detail views shared by wallet and backoffice.
- `packages/ui` (`@sudosos/ui`): Tailwind v4 semantic tokens (8 GEWIS themes), `shadcn/ui` + Radix + TanStack Table primitives, Storybook + Vitest + a11y.
- `packages/i18n` (`@sudosos/i18n`): shared EN/NL `i18next` setup and locale parity checks.
- `packages/eslint-config` (`@sudosos/eslint-config`): deslop ESLint rules enforced identically locally and in CI.

## Till and point of sale

Use these words in UI text, specs and docs:

- **Till** (NL "kassa"): a screen or device that runs the POS app. You pair a till, and people pay at a till.
- **Point of sale, or POS** (NL "POS"): what a till is paired with. It has the containers and products, the owner, the cashier roles and the mode. Several tills can run one point of sale.

The till and wallet apps say "POS". The backoffice writes out "point of sale" in English.

## Commands (local = CI)

```bash
pnpm check                       # typecheck + lint + unit/hook/Storybook tests + coverage/
pnpm check:changed               # pnpm check, only when your changes need it and they have not passed yet
                                 #   run it before ending an agent turn; Claude Code runs it as a Stop hook
pnpm verify                      # isolated per-worker backends + built apps + Playwright E2E + proof (--shard=n/6)
pnpm verify doctor               # launch + ping/auth/app health check
pnpm scenario --help             # composable service-layer state arrangement
pnpm --filter @sudosos/ui storybook
```

## Engineering defaults

- Golden reference slice: `apps/wallet/src/features/session/` and `packages/api/src/domains/auth.ts`.
- Read the [design charter](../docs/design/DESIGN.md) for app density, shared UI conventions and visual review. Keep screen-specific decisions in the slice spec.
- Feature layout: `src/features/<slice>/{routes.tsx, locales/{en,nl}.json, hooks/{use*.ts,*.pure.ts}, components/, views/}`.
- Forms: `react-hook-form` + `@hookform/resolvers/zod` + `zod`.
- Client state: TanStack Router search params for table filters/pagination; small Context hooks for session/POS cart/terminal FSM. No store libraries.
- Storybook: mandatory for `@sudosos/ui` primitives and complex stateful widgets, not thin CRUD views. Every view that loads data has a story for each state (loading, empty, failed, loaded) and a test that loading and loaded have the same size, so the swap doesn't move the page ([design charter](../docs/design/DESIGN.md#make-state-changes-clear)).

## Ledger entry details

Each entry kind's detail lives in `packages/ledger/src/components/detail/`, in the folder of its kind group: `purchases/`, `payments/` or `charges/`. A group owns its folder, including its locale files, stories and gallery; the shell, frame and shared parts sit beside them. See [Entry detail frame](../specs/wallet/activity.md#entry-detail-frame) before changing any of them.

## No code comments

`sudosos/no-comments` rejects every comment in `apps/`, `packages/` and `e2e/`, and it cannot be disabled. Only tool directives pass: `eslint-disable` with a reason, `@ts-expect-error` with a reason, `@vitest-environment` and triple-slash references. Plain JS files may also keep JSDoc type tags.

- Let names, types and test titles explain the code. Rename instead of commenting, for example `amountCents`.
- Put a reason the code cannot show in [docs/frontend-decisions.md](../docs/frontend-decisions.md), under its area and naming the file. Change that entry when you change the code.
- Put the reason for a change in its commit message.
- Never work around a backend defect with an explaining comment. Log it in [specs/BACKEND_ISSUES.md](../specs/BACKEND_ISSUES.md) with the affected frontend file, so review sees it.

## Writing acceptance scenarios

A maintainer should understand a scenario without opening the test or the Scenario CLI.

- **Give every scenario a plain title** that says what it proves, as a short sentence: `S5c: a top-up is still confirmed after newer credits push it off the list`. Use the same title in the spec, as the Playwright test name, and next to the ID wherever you mention it (PRs, commits, chat). Never cite a bare `S5c`.
- **Tell it as a short story:** who the user is, what state they start in, what they do, what they see. Use full sentences and the domain terms from `backend/docs/content/general/`.
- **Write money in euros** (`€20`, `€-8.33`), never in cents (`2000`). Keep cents, CLI flags and API details in the backend-proof column.
- **Say why it exists** in one clause when the risk isn't obvious, for example "the deposit is no longer among the newest entries, so the wallet must look it up by id".
- **Explain a test-only trick** where it appears, for example "the credits are made a second later because timestamps have one-second precision".

## Rule Ledger

Promote any repeated `prose` rule into architecture, types, or `@sudosos/eslint-config` in the same PR and prove it fails on a scratch break. Delete rows once impossible.

| Rule | Enforced by | Target |
|---|---|---|
| Never import from `frontend/` or legacy Vue/OpenVue packages | ESLint (`@sudosos/eslint-config`) | Done |
| No Pinia / Redux / Zustand store libraries | ESLint (`@sudosos/eslint-config`) | Done |
| No direct HTTP (`fetch`/`axios`) or raw `useQuery`/`useMutation` in `apps/` | ESLint (`@sudosos/eslint-config`) | Done |
| No raw `radix-ui` / `@radix-ui/*` imports outside `packages/ui` | ESLint (`@sudosos/eslint-config`) | Done |
| No CSS/SCSS imports in `features/` and no raw hex colors in `apps/` | ESLint (`@sudosos/eslint-config`) | Done |
| No raw `useEffect`, `location.reload`, `setTimeout`, or `setInterval` in `apps/` and `packages/auth` | ESLint (`@sudosos/eslint-config`) | Done |
| No cross-feature imports (`features/A` -> `features/B`) or app-shell -> `features/*` static imports | ESLint (`@sudosos/eslint-config`) | Done |
| No module-level mutable `let`/`var` stores in `apps/` and `packages/auth` | ESLint (`@sudosos/eslint-config`) | Done |
| Hook files in `hooks/` must be `use*.ts` or `*.pure.ts` | ESLint (`@sudosos/eslint-config`) | Done |
| No `@ts-ignore`, no `as any`, every `eslint-disable` requires a description | ESLint (`@sudosos/eslint-config`) | Done |
| No code comments; only tool directives, and the rule cannot be disabled | ESLint (`@sudosos/eslint-config`) | Done |
| Every wallet and backoffice page uses `PageShell` (pinned nav/footer, scrollable `<main>`) | ESLint (`@sudosos/eslint-config`) | Done |
| Never read legacy `frontend/` when writing specs or feature code | prose | Process / human review |
| No compatibility code for earlier versions of the new apps until `next` merges into `develop` | prose | Process / human review |
| Acceptance scenarios have a plain title and use euros, not cents | prose | Process / human review |
| Data views have a story per state and loading keeps the loaded size | prose | Storybook test per view |
| Money and POS queries in `packages/api` must use `staleTime: 0` | prose | Unit test in `packages/api` |
| Every mutation in `packages/api` invalidates all affected domain keys | prose | Domain contract test |
