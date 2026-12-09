# Slice Spec: `<app>/<slice>`

- **App:** `wallet` | `pos` | `backoffice`
- **Domain:** `<Wallet | POS | People & Access | Catalog & Tills | Money In | Money Out | Ledger & Accounting | Operations>`
- **Wave:** `0` | `1` | `2` | `3`
- **Status:** `Draft` | `Approved` | `Verified`
- **Backend controllers:** `backend/src/controller/...`
- **Domain docs:** `backend/docs/content/general/...`
- **Required RBAC permissions:** `action:relation:Resource:attributes`

> **Quarantine rule:** Author and implement this slice from backend controllers, domain docs, OpenAPI definitions, and product intent. Do not read or copy legacy `frontend/` code.

## 1. Scope & Non-Goals

- **In scope:** Concrete user workflows covered by this slice.
- **Out of scope:** Adjacent workflows owned by other slices or intentionally excluded.

## 2. User Stories

Write behavior from the user's perspective, independent of layout or DOM details. Every story maps 1-to-1 to a Playwright test in `e2e/specs/<app>/<slice>.spec.ts`.

### Story 1: `<short user goal>`
- **Actor:** `<member | external-user | committee | treasurer | maintainer | pos-operator>`
- **Precondition (Scenario CLI):** Exact backend state arranged via backend services (for example `arrange user --balance 1000`).
- **Action:** What the user does in domain terms.
- **Visible outcome:** What the user sees immediately (updated in place via TanStack Query, no page reload).
- **Backend side effect:** Exact API/DB state and balance invariant verified after the action.

### Story 2: `<validation, error, or permission boundary>`
- **Actor:** `<role without permission or invalid input case>`
- **Precondition (Scenario CLI):** ...
- **Action:** ...
- **Visible outcome:** ...
- **Backend side effect:** None / unchanged state.

## 3. Product Decisions & Edge Cases

List domain edge cases or UX questions that need a maintainer call during Stage A review before Stage B starts.

| ID | Question / edge case | Proposed behavior | Maintainer call |
|---|---|---|---|
| `P1` | Example: invoice document output | Render printable HTML page (Stop 13, no PDF viewer) | Pending |
| `P2` | Example: empty state when user has no records | Show empty state with primary action if `can('create', ...)` | Pending |

## 4. API & Data Contract

- **Queries (`packages/api/src/domains/<domain>.ts`):** Endpoints, query keys, search-param pagination/filters, `staleTime` (must be `0` for money/POS).
- **Mutations:** Endpoints and exact query keys invalidated on success.
- **Form schemas:** Zod schemas (`react-hook-form` + `@hookform/resolvers/zod`).
- **Client state (if any):** TanStack Router search params or narrow React Context hook (no store libraries, no raw `useEffect`).
- **New `@sudosos/ui` primitives needed (if any):** Primitives to land in a small prep PR first.

## 5. Verification Checklist (Stage B Definition of Done)

- [ ] Stage A stories and product calls approved and merged on `next`.
- [ ] Playwright specs written in `e2e/specs/<app>/<slice>.spec.ts` using ARIA / accessible handles.
- [ ] Unit tests cover pure logic (`*.pure.ts`) and hooks (`use*.ts`).
- [ ] New `@sudosos/ui` primitives (and any complex stateful widgets) have passing Storybook interaction and a11y tests.
- [ ] `pnpm check` passes cleanly (0 TS errors, 0 lint warnings, 0 unhandled suppressions, EN/NL i18n parity).
- [ ] `pnpm verify <app>/<slice>` passes against real backend state with proof artifacts saved in `e2e/proof/<slice>/`.
- [ ] `specs/STATUS.md` updated and GitHub Project Draft card moved to `In Review`.
