# SudoSOS Frontend — Agent Guidelines

**Last updated:** 2026-12-07

Frontend-specific patterns. Repo-wide rules, verification commands and the Rule Ledger live in [../AGENTS.md](../AGENTS.md).

---

## Project Structure

Part of the monorepo root pnpm workspace (one lockfile).

```
frontend/
├── apps/
│   ├── dashboard/            # Admin/seller dashboard
│   │   └── src/{composables, components, stores, views, locales}
│   └── point-of-sale/        # POS kiosk app (no locales)
└── lib/
    ├── common/               # Shared utilities, types, Pinia stores, API client
    └── themes/               # Shared OpenVue themes
```

Prettier config is the root `.prettierrc.js`, which extends `@gewis/prettier-config`. There is no `.editorconfig` or `.prettierrc` under `frontend/`. Line endings come from Prettier's `lf` default.

---

## Commands

Run from the repo root.

```bash
pnpm dev:dashboard                                  # dashboard + lib watchers
pnpm dev:pos                                        # POS + lib watchers
pnpm --filter './frontend/**' lint-fix              # ESLint autofix
pnpm format:fix                                     # Prettier write; always exits 0, so verify with `pnpm format`
pnpm --filter sudosos-dashboard type-check          # vue-tsc, per app
pnpm --filter @sudosos/point-of-sale type-check
```

Type-check per app. There is no root `tsconfig.json`, so `tsc --noEmit` at the repo root checks nothing useful.

---

## Key Rules

### OpenVue Components Are Global

All OpenVue components (`DataTable`, `Column`, `Button`, `ConfirmDialog`, etc.) are globally registered in each app's `src/main.ts`. Use them without importing. Composables (`useToast`, `useConfirm`) and `import type { ... }` are fine.

Need a component that isn't registered yet? Register it in `src/main.ts`, and for the dashboard also in `.storybook/registerOpenVue.ts`.

### `ConfirmDialog` Placement

Render `<ConfirmDialog :group="groupName" />` **once outside** loops/tables. If multiple instances can be mounted simultaneously (accordion panels), scope the group: `computed(() => \`delete-${props.entity.id}\`)`.

### i18n — Search Before Creating

Locale files live in `apps/dashboard/src/locales/` (EN, NL, PL). The POS app has none. **Always grep before inventing a key:**

```bash
grep -r "productContainer" apps/dashboard/src/locales/
```

### State After Mutations

Reload from the server after an API mutation. Do not read form or vee-validate state afterwards; it is stale.

### WebSocket Auth

Pass a `getToken` callback to the socket.io connection (`lib/common/src/services/webSocketService.ts`). A static `token` goes stale on reconnect.

### Backend and Frontend Ship Together

Backend and frontend ship from this repo on one release train; one `vX.Y.Z` tag versions both. If a frontend change depends on backend work that has not landed on the same branch, tell the contributor so they can say so in the PR description.

### The API Client Comes From the Workspace

`@gewis/sudosos-client` is `packages/sudosos-client` in this repo (`workspace:*`). If the backend API changed, regenerate it with `pnpm generate:client` (needs Java 11+).

---

## Point of Sale App: Auth Model & Local Configure-POS Bypass

The `point-of-sale` app uses **two separate tokens**, both stored via `lib/common/src/helpers/TokenHelper.ts` as `{ token, expires }` JSON:

- **User token** -- default key `jwt_token`. Identifies the human operator. Set when a user logs in (PIN/NFC/EAN on the keypad).
- **POS token** -- key `pos_jwt_token` (`usePosToken.ts`). A `POINT_OF_SALE`-type token identifying which till this device is. `setTokenInStorage` **throws** if a `pos_jwt_token` value lacks `user.pointOfSale`.

### Router gating (`apps/point-of-sale/src/router/index.ts` `beforeEach`)

- No `pos_jwt_token` -> redirect to `configure-pos` (the `NoPosTokenView` QR screen).
- `pos_jwt_token` present but no user token -> redirect to `login` (the PIN keypad). **This is the normal ready state for a configured till** -- it's where the operator enters their PIN.
- Both present -> `/cashier` is reachable (also guarded by `authGuard` + `posTokenGuard`).

### The real configure flow (production)

`NoPosTokenView.vue` shows a QR code. The QR encodes `<frontendUrl>/auth/qr/confirm?sessionId=...`. An already-authenticated user opens it, the dashboard POSTs `/authentication/qr/{sessionId}/confirm`, the backend emits `qr-confirmed` over websocket, and `useQrAuth.ts` puts the resulting user token on the device. The user then selects a POS (`usePointOfSaleSwitch.switchToPos` -> `GET /authentication/pointofsale/{id}` -> `pos_jwt_token`). The QR step exists only to get a token onto a device that has no credentials of its own.

### Bypassing configure-pos in local dev

Skip the QR/websocket dance entirely -- mint the POS token directly and plant it:

1. `POST /v1/authentication/local` `{"accountMail":"admin@sudosos.nl","password":"admin"}` -> admin JWT.
2. `GET /v1/authentication/pointofsale/{id}` with `Authorization: Bearer <admin JWT>` (dev seed: POS id `1` = "Bar", `useAuthentication: true`) -> a `POINT_OF_SALE` token.
3. In the preview page, store it the way `parseToken` expects and reload:

   ```js
   const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
   localStorage.setItem('pos_jwt_token', JSON.stringify({ token, expires: String(payload.exp) }));
   window.location.href = window.location.origin + '/cashier';
   ```

This lands on the PIN login page for the configured till. To go further into `/cashier`, also set a user token under `jwt_token` (or just log in on the keypad -- see below).

### Logging in on the keypad (local dev)

The keypad takes a user id, then a 4-digit PIN. The fastest path is keyboard mode: press `Escape` to enable it (you'll see a toast), then type the sequence. Local accounts (admin/user) use the external path, so prefix with `e`; GEWIS members type their member id with no prefix.

- **Admin:** `Escape`, `e`, `1`, `Enter`, `0`, `0`, `0`, `0`. `Enter` switches from the user-id field to the PIN field; the PIN auto-submits and you land on `/cashier`.

Dev PINs: admin `0000` (id 1), user `1111`, members alice `1234` / bob `5678`.
