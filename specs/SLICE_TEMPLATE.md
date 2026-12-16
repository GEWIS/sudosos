# Slice Spec: `<app>/<slice>`

- **App:** `wallet` | `pos` | `backoffice`
- **Domain:** `<Wallet | POS | People & Access | Catalog & Tills | Money In | Money Out | Ledger & Accounting | Operations>`
- **Wave:** `0` | `1` | `2` | `3`
- **Status:** `Draft` | `Approved` | `Verified`
- **Backend controllers:** `backend/src/controller/...`
- **Domain docs:** `backend/docs/content/general/...`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` + fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`)

> **Quarantine rule:** Author and implement this slice strictly from four backend sources: (1) `backend/docs/content/general/`, (2) entity/service module JSDoc & validators, (3) `git log` / linked issues, and (4) `backend/src/index.ts` mount order + `default-roles.ts`. Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

Write 5 to 10 plain-English `"The user can ..."` bullets at the top of the spec so maintainers can verify product parity in 30 seconds. Link each bullet to its detailed scenario IDs (`S1`, `S2`, ...) in Section 4, and copy this same checklist into the slice's `SudoSOS v2` Draft card body.

- [ ] A `<role>` can `<core user capability>` (`S1`)
- [ ] A `<role>` can `<secondary capability>` (`S2`)
- [ ] An `<edge-case role, e.g. inactive alumni or unauthorized user>` `<expected boundary>` (`S3`)

## 2. Auth Surface & Account-State Eligibility

Every slice MUST fill this table before writing stories (prevents gating public/pre-ToS routes or locking out `active: false` / `INVOICE` accounts).

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | `Public (no JWT)` / `Pre-ToS JWT` / `Authenticated (own)` / `Authenticated (organ/all)` / `POS Till` | `backend/src/index.ts:...` |
| **RBAC permissions** | `<action>:<relation>:<Resource>:<attributes>` (and dynamic role/flag checks like `productSelfService`) | `backend/src/rbac/default-roles.ts:...` |
| **Allowed `UserType`s** | Explicit allow list (for example `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`, `ORGAN`, `VOUCHER`, `POINT_OF_SALE`) | `...` |
| **`active: false` behavior** | Allowed / blocked / partial (for example alumni can top up and pay links, cannot buy) | `...` |
| **`acceptedToS: NOT_ACCEPTED`** | Allowed / blocked / requires `/refreshToken` after accept | `...` |
| **`deleted: true` behavior** | Rejected (403/404) / visible in historical read only | `...` |
| **Maintenance mode (`503`)** | Exempt (`availableDuringMaintenance`) / `overrideMaintenance` only / blocked with maintenance notice | `...` |
| **Client-enforced-only rules** | Rules NOT checked by backend that the UI MUST enforce (for example `ofAge` alcohol check, `useAuthentication`, `cashierRoles`, `/open/banners` date filter) | `...` |

## 3. Scope & Non-Goals

- **In scope:** Concrete user workflows covered by this slice.
- **Out of scope:** Adjacent workflows owned by other slices or intentionally excluded.

## 4. Acceptance Scenarios

Write behavior from the user's perspective, independent of layout or DOM details. Every scenario (`S1`, `S2`, ...) maps 1-to-1 to a Playwright test in `e2e/specs/<app>/<slice>.spec.ts` and backs the Section 1 parity checklist. Follow [Writing acceptance scenarios](../apps/AGENTS.md#writing-acceptance-scenarios): a plain title that says what the scenario proves, full sentences, and money in euros.

### Story S1: `<plain sentence saying what this proves>`
- **Actor:** `<unauthenticated-payer | member | inactive-alumni | invoice-account | committee | treasurer | maintainer | pos-operator>`
- **Precondition (Scenario CLI):** Exact backend state arranged via backend services (for example `arrange-user --balance -1250`).
- **Action:** What the user does in domain terms.
- **Visible outcome:** What the user sees immediately (updated in place via TanStack Query, no page reload).
- **Backend side effect:** Exact API/DB state and balance invariant verified after the action.

### Story S2: `<eligibility, validation, or permission boundary>`
- **Actor:** `<role without permission, active:false user, pre-ToS user, or invalid input>`
- **Precondition (Scenario CLI):** ...
- **Action:** ...
- **Visible outcome:** ...
- **Backend side effect:** None / unchanged state.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

Surface 3 to 5 pointed product or edge-case questions uncovered by the fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`). Every row must be answered before Stage A merges.

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Example: `/pay/:id` targets unauthenticated `active: false` / `INVOICE` payers (`payment-request-service.ts:224`) | Mount outside `wallet` auth and ToS guards, load Stripe key from unauthenticated `/v1/stripe/public` | Pending |
| `N2` | Example: `POST /users/acceptTos` returns 204 with stale JWT (`token-handler.ts:100`) | Immediately call `GET /v1/authentication/refreshToken` before navigating | Pending |

## 6. API & Data Contract

- **Generated hooks (`packages/api/src/generated/`):** Operations from `@hey-api/openapi-ts`.
- **Domain wrappers (`packages/api/src/domains/<domain>.ts`):** `staleTime` (`0` for money/POS) and exact query keys invalidated on mutation success.
- **Form schemas:** Zod schemas (`react-hook-form` + `@hookform/resolvers/zod`).
- **Client state (if any):** TanStack Router search params or narrow React Context hook (no store libraries, no raw `useEffect`).
- **New `@sudosos/ui` primitives needed (if any):** Primitives to land in a small prep PR first.

## 7. Verification Checklist (Stage B Definition of Done)

- [ ] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on Stage A spec; all `N*` questions resolved and merged on `next`.
- [ ] Any newly discovered doc-only nuance backported to `backend/docs/content/general/`.
- [ ] Playwright specs written in `e2e/specs/<app>/<slice>.spec.ts` using ARIA handles, including real RBAC/eligibility edge cases (such as `active: false`, `NOT_ACCEPTED` ToS, or unauthenticated access where applicable).
- [ ] Unit tests cover pure logic (`*.pure.ts`) and hooks (`use*.ts`).
- [ ] New `@sudosos/ui` primitives (and any complex stateful widgets) have passing Storybook interaction and a11y tests.
- [ ] `pnpm check` passes cleanly (0 TS errors, 0 lint warnings, 0 unhandled suppressions, EN/NL i18n parity).
- [ ] `pnpm verify <app>/<slice>` passes against real backend state with proof artifacts saved in `e2e/proof/<slice>/`.
- [ ] GitHub Project Draft card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

Record every backend bug, Swagger mismatch, or missing server-side check uncovered during Stage A/B and mirror it into `specs/BACKEND_ISSUES.md` under a descriptive key (`BE-<slug>`, never a number) plus an `App: backend` Draft card on `SudoSOS v2`. Do not mask Tier 1 blockers with frontend casts or workaround shims; fix them on `develop` first, merge `develop -> next`, and run `pnpm generate:api`.

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-stripe-public-type` | Blocker | Example: `GET /v1/stripe/public` declares `@returns {string}` (`stripe-webhook-controller.ts:78`) | Fix on `develop` before Stage B |

