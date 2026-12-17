# Wallet Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the claims-only Profile page with `wallet/profile`: read-only details with who-to-ask copy, change PIN, unlink card, email receipts, terms and data copy, and a colour theme picker.

**Architecture:** `@sudosos/ui` gains `Switch` and a swatch `RadioGroup` plus a theme hook. `@sudosos/api` gains a `profile` domain with read and write hooks. The wallet renames `features/account` to `features/profile` and builds the page from cards, each gated by `can()` and the user type. A Scenario CLI file arranges fixtures and Playwright proves the stories.

**Tech Stack:** React 19, TanStack Router/Query, `@hey-api/openapi-ts` generated hooks, `react-hook-form` + zod, Tailwind v4, Radix via `@sudosos/ui`, Storybook, vitest, Playwright, Scenario CLI (commander).

**Spec:** `specs/wallet/profile.md`. Section 5b is the source of truth for copy, section 4 for per-type sections, section 6 for scenarios.

## Global Constraints

- Never read or import anything under legacy `frontend/`.
- No code comments in `apps/`, `packages/`, `e2e/` (`sudosos/no-comments`). Reasons go in `docs/frontend-decisions.md`.
- No raw `useEffect`, `setTimeout`, module-level `let`, raw `useQuery`/`useMutation` or `fetch` in `apps/`. No raw `radix-ui` imports outside `packages/ui`. No cross-feature imports.
- Every mutation invalidates every query it changes. Profile reads use the default `staleTime` (no money here).
- EN and NL locale files stay in parity. Dutch copy is natural Dutch, not word-for-word.
- Members never see their SudoSOS id. "Number" is `{memberId}` for `MEMBER`, `E{id}` for everyone else.
- A control shows only when `can(permissions, action, 'own', resource, attribute)` is true **and** the type does not own the field elsewhere (spec section 0). Type alone never grants a control.
- Each data view has a story per state (loading, failed, loaded) and a test that loading and loaded have the same size.
- Semantic commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Fold review fixes into the commit they belong to.
- Gates: `pnpm check`, `pnpm build:apps`, `CI=1 pnpm verify [spec files]`.

## Out of scope (backend not ready)

Rulings recorded here; the spec keeps the full design.

- **S5 change password:** waits for the current-password check in `BE-credential-guards`. Local accounts get no Sign-in card yet; members get the GEWIS sentence (S6).
- **S8 consent switch:** waits for `BE-05` (#330). The Privacy card shows the ToS row and the export and closure copy only.
- **S12 change email:** waits for `BE-local-email-change`.
- `profile-wrapped` fixture is not built.

## Review Focus

1. **Member never sees `E{id}`.** Not in the details card, the till line, a `title`, an `aria-label` or the DOM. Test in Task 5 (unit) and Task 7 (S1).
2. **PIN input edge cases.** `12a4`, `123`, ` 123`, `-123`, `0x1F`, full-width digits `１２３４` are refused before any request. Test in Task 6.
3. **Unlink with no card.** The 403 `No saved nfc` shows "No card is linked to your account.", not the generic save failure. Test in Task 6.
4. **Preference row missing or unknown type.** The list contains `HelloWorld` or lacks one optional type; only present optional types get a switch, and a missing one renders nothing (no crash). Test in Task 4 and Task 6.
5. **Switch rollback.** A failed preference PATCH puts the switch back and shows the inline error. Test in Task 6.

---

### Task 1: `Switch`, swatch `RadioGroup` and a theme hook in `@sudosos/ui`

**Files:**
- Create: `packages/ui/src/components/Switch.tsx`, `packages/ui/src/components/Switch.stories.tsx`
- Create: `packages/ui/src/components/ThemeSwatchGroup.tsx`, `packages/ui/src/components/ThemeSwatchGroup.stories.tsx`
- Modify: `packages/ui/src/themes/theme.ts`, `packages/ui/src/index.ts`, `packages/ui/src/ui.test.ts`

**Interfaces:**
- Produces: `Switch` (Radix switch; props `checked`, `onCheckedChange`, `disabled`, `pending?: boolean`, `id`, `aria-describedby`; `pending` sets `aria-busy` and disables). `ThemeSwatchGroup` (props `value: GewisTheme`, `onValueChange(theme)`, `labels: Record<GewisTheme, string>`, `legend: string`; a radio group of eight 44 px swatches, each swatch rendered with `data-theme={theme}` so it shows that theme's primary colour). `setTheme(theme: GewisTheme): void` (keeps the current colour mode, writes `sudosos_theme`), `useTheme(): GewisTheme` (`useSyncExternalStore` on `data-theme`, like `useColorMode`).

- [ ] Stories: Switch off, on, pending, disabled; ThemeSwatchGroup with each value. a11y addon passes.
- [ ] Tests in `ui.test.ts`: `setTheme('boom-mango')` sets `document.documentElement.dataset.theme` and `localStorage.sudosos_theme`, and keeps the `dark` class when dark; `isGewisTheme` rejects `'nope'`.
- [ ] `pnpm --filter @sudosos/ui test` passes; commit `feat(ui): add Switch, theme swatches and a theme hook`.

### Task 2: `profile` domain in `@sudosos/api`

**Files:**
- Create: `packages/api/src/domains/profile.ts`, `packages/api/src/domains/profile.test.ts` (or extend `api.test.ts` if that is the pattern)
- Modify: `packages/api/src/index.ts`

**Interfaces:**
- Consumes generated: `getIndividualUserOptions`, `getIndividualUserQueryKey`, `getUserTosOptions`, `getAllUserNotificationPreferencesOptions`, `getAllUserNotificationPreferencesQueryKey`, `updateUserPinMutation`, `deleteUserNfcMutation`, `updateUserNotificationPreferenceMutation`.
- Produces: `useProfile(id)`, `useTosStatus(id)`, `useEmailPreferences(id)` (query `{ userId: id, take: 100 }`; returns `{ own?: Pref, chargedByOther?: Pref }` for `TransactionNotificationSelf` and `TransactionNotificationChargedByOther` on channel `EMAIL`, never using the `enabled`/`isMandatory` filters), `useChangePin(id)`, `useUnlinkCard(id)`, `useSetEmailPreference(id)`. Pure helper `pickEmailPreferences(records)` in `profile.pure.ts` if the package uses that split; otherwise exported for tests.

- [ ] Test: `pickEmailPreferences` ignores `HelloWorld`, mandatory rows and non-EMAIL channels; returns `undefined` for a missing type.
- [ ] Test: `useChangePin` invalidates `getIndividualUserQueryKey({ path: { id } })`; `useSetEmailPreference` invalidates the preferences key; `useUnlinkCard` invalidates the user key. Use the domain contract test pattern already in `packages/api`.
- [ ] Commit `feat(api): add profile reads and credential writes`.

### Task 3: Contact addresses at build time

**Files:**
- Modify: `apps/wallet/vite.config.ts`, `apps/wallet/src/layouts/WalletFooter.tsx`, `apps/wallet/Dockerfile`, `.github/workflows/wallet-image.yml`, `scripts/verify.mjs`, `README.md`, `apps/wallet/src/vite-env.d.ts` (or wherever `WALLET_FINANCIAL_RESPONSIBLE` is typed)
- Create: `apps/wallet/src/lib/contact-addresses.ts` (or the app's existing shared-helper folder)

**Interfaces:**
- Produces: `contactAddresses(): { financial: string; secretary: string; privacy: string }`, reading `import.meta.env.WALLET_FINANCIAL_RESPONSIBLE`, `WALLET_SECRETARY_EMAIL`, `WALLET_PRIVACY_EMAIL`, with fallbacks `bacpm@gewis.nl`, `secretary@gewis.nl`, `privacy@gewis.nl`. The footer uses it.
- `vite.config.ts` loads `VITE_APP_SECRETARY_EMAIL` and `VITE_APP_PRIVACY_EMAIL`, validates each with `purchaseReportRecipient`, and defines the two new constants.
- The Dockerfile takes `ARG VITE_APP_SECRETARY_EMAIL` and `ARG VITE_APP_PRIVACY_EMAIL` and `test -n` all three. The workflow's config step reads all three from `ENV_FILE_DEVELOPMENT`, fails naming the missing variable, and passes all three as build args. `verify.mjs` sets `secretary+wallet@example.test` and `privacy+wallet@example.test`. README documents the two new variables next to the treasurer address.

- [ ] Unit test for `contactAddresses` fallbacks if the app has a pattern for `import.meta.env` stubbing; otherwise covered by Task 5's view tests.
- [ ] `pnpm build:apps` passes; commit `feat(wallet): configure secretary and privacy addresses`.

### Task 4: Scenario CLI fixtures

**Files:**
- Create: `backend/cli/scenario/wallet-profile.ts` exporting `register(program)`
- Modify: `backend/cli/scenario/users.ts` (allow `--type INVOICE` and `--type VOUCHER` in `arrange-user`, with `--test-login` working for them)

**Interfaces:**
- Commands (JSON output like the other scenario files): `profile-member --email --member-id [--nickname]`, `profile-local --email --expires-in-days`, `profile-nfc --email --code`, `profile-preferences --email [--with-hello-world]` (creates the rows through `UserNotificationPreferenceService`), `inspect-credentials --email [--pin] [--password]` (prints `{ pinMatches, hasNfc, nfcCode }`), `inspect-preferences --email` (prints type, channel, enabled).
- Must run under `NODE_ENV=test` like the existing scenario files; follow `wallet-session.ts` for structure.

- [ ] Run each command once against the verify backend (`pnpm scenario --help` lists them; run through the existing harness) and paste the JSON shape into the task report.
- [ ] Commit `feat(scenario): arrange and inspect wallet profile fixtures`.

### Task 5: Profile page shell, details, privacy and appearance

**Files:**
- Move: `apps/wallet/src/features/account/` to `apps/wallet/src/features/profile/` (routes, locales, views, tests)
- Create: `views/ProfileView.tsx` (page), `components/ProfileHeading.tsx`, `components/DetailsCard.tsx`, `components/PrivacyCard.tsx`, `components/AppearanceCard.tsx`, `components/SignInCard.tsx`, `hooks/profile-sections.pure.ts` (+ test), stories for the page states
- Modify: locale files EN/NL, `docs/frontend-decisions.md`, any import of the old feature path (menu, tests, `beta-preference.spec.ts` selectors if they change)

**Interfaces:**
- Consumes: Task 1 (`ThemeSwatchGroup`, `useTheme`, `setTheme`), Task 2 (`useProfile`, `useTosStatus`), Task 3 (`contactAddresses`), `useSession().permissions` and `can`.
- Produces: `profileSections(user, permissions)` pure function returning which cards and rows show: `{ number: string; isMember: boolean; showValidUntil; showTill; showSignIn: 'gewis' | null; showTosRow; showNickname }`. Number is `String(memberId)` for `MEMBER`, `` `E${id}` `` otherwise. `ProfileView` renders the cards in spec order (5a) with slots for Task 6's till and emails cards.

- [ ] Pure tests: member gets number `7001` and never contains `E`; local gets `E42`; `INVOICE` gets no Sign-in, no ToS row; `ORGAN` gets no till card.
- [ ] View tests: S1 copy (source note names the secretary address), S2 copy (valid-until with financial address, "Not allowed"), inactive notices for member and local, load failure with "Try again", loading and loaded same size, the member page's text and attributes contain no `E{id}`.
- [ ] The trial "App version" button moves into Appearance and keeps working (`beta-preference.spec.ts`).
- [ ] Commit `feat(wallet): show the profile with read-only explanations`.

### Task 6: Till card (change PIN, unlink card) and Emails card

**Files:**
- Create: `apps/wallet/src/features/profile/components/TillCard.tsx`, `ChangePinDialog.tsx`, `UnlinkCardButton.tsx`, `EmailsCard.tsx`, `hooks/pin-form.pure.ts` (+ test), stories for the PIN dialog (idle, invalid, saving, failed) and the emails card (loading, loaded, pending, failed)
- Modify: `views/ProfileView.tsx`, locales

**Interfaces:**
- Consumes: Task 2 (`useChangePin`, `useUnlinkCard`, `useEmailPreferences`, `useSetEmailPreference`), Task 1 (`Switch`), Task 5 (`profileSections`).
- PIN schema: `z.string().regex(/^[0-9]{4}$/)` for both fields plus a refine for match. Dialog uses `layout="sheet"` below `sm`. Success toast and status copy from 5b; focus returns to "Change PIN". Failure keeps both fields filled and shows the save-failure copy.
- Unlink: confirm dialog with 5b copy; 204 shows "Card unlinked."; 403 whose body is `No saved nfc` shows "No card is linked to your account.". Shown only when `can(..., 'delete', 'own', 'Authenticator', 'nfcCode')`.
- Emails: two switches (labels from 3e), save on change, roll back with inline error on failure, then the always-sent sentence. A missing row renders no switch for that type.

- [ ] Pure tests: PIN refuses `12a4`, `123`, ` 123`, `-123`, `0x1F`, `１２３４`; accepts `1357`; mismatch error.
- [ ] View tests: invalid PIN sends no request; failure keeps fields; unlink 403 copy; switch rollback; only optional types get switches.
- [ ] Commit `feat(wallet): change PIN, unlink card and choose email receipts`.

### Task 7: Acceptance scenarios

**Files:**
- Create: `e2e/specs/wallet/profile.spec.ts`, `e2e/drivers/profile-driver.ts`
- Modify: `specs/wallet/profile.md` (Status, checklist ticks for shipped stories, note the deferred S5, S8, S12), `apps/AGENTS.md` only if a rule changed

**Interfaces:**
- Consumes: Task 4 commands; existing session drivers for sign-in.
- Tests, named exactly as in spec section 6: S1, S2, S3, S4, S6, S7, S9, S10, S11, S13, S14, S15. S4 asserts no PUT was sent. S9 runs the unlink twice. S13 holds `GET /users/:id` with a route and releases it. S14 fails the PIN PUT once with a 500. S15 checks `localStorage.sudosos_theme`.
- Proof screenshots per spec section 6.

- [ ] `CI=1 pnpm verify e2e/specs/wallet/profile.spec.ts e2e/specs/wallet/beta-preference.spec.ts` passes.
- [ ] Commit `test(e2e): prove the wallet profile stories`.
