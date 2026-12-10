# SudoSOS Design Charter

Guiding visual and interaction principles for `apps/wallet`, `apps/pos`, `apps/backoffice`, and `packages/ui`.
Exact tokens, radii, spacing, and component anatomy live in `packages/ui` and Storybook (never duplicate pixel specs here, and never read legacy `frontend/` code).

## 1. The 3-App Muscle-Memory Freedom Gradient

Different apps carry very different user-friction budgets. Choose how much to preserve vs redesign based on who uses the app and how often:

- **`apps/pos` (Highest friction -> Preserve muscle memory, upgrade reliability):**
  Used daily on autopilot at the bar and canteen by dozens of members. Keep spatial muscle memory intact: the floating kiosk sheet over the sweeping diagonal brand wave, familiar PIN/E-number touch keypad layout, left product grid with category/promo accent strips, right order rail (`Order for`, recent purchases, total, balance after purchase), and prominent bottom-right Checkout + Lock controls. Focus changes on making the underlying state machine explicit and unambiguous: clear buyer-search ("Buy as") drawer, unmistakable `18+` alcohol lock and inactive/debt alerts, visible Stripe Terminal payment states, and instant touch feedback.
- **`apps/wallet` (Low friction -> Optimize ruthlessly for the 99.9% job):**
  Members open the wallet almost exclusively on their phone to check their balance and top up. As long as balance and top-up are immediate, unmistakable, and thumb-friendly (with activity and payment links cleanly reachable), keep the surface calm, minimal, and free of chrome. Show the common path first (tactile preset amounts + primary top-up CTA) and keep advanced options (custom amount, details) one level deeper.
- **`apps/backoffice` (Maximum freedom -> Optimize for ~5 power users):**
  Only a handful of treasurers and admins use backoffice regularly, so carry zero legacy UI baggage. Prioritize desktop task clarity, domain-grouped sidebar navigation (replacing legacy topbar dropdowns), dense URL-synced tables, keyboard efficiency, and a topbar `"Go to Wallet"` link sharing the same-origin session.

## 2. Brand & Surface Invariants

- **Recognizably GEWIS & SudoSOS:** Full-width brand topbar carrying the `SudoSOS` wordmark and vertical GEWIS crest, locale and light/dark controls, slim GEWIS footer on public/member pages, and playful beer-mug personality on `/login`.
- **8 GEWIS themes in light and pitch-dark:** All UI code uses semantic Tailwind v4 tokens from `@sudosos/ui` (raw hex colors are banned by ESLint). Dark mode uses neutral pitch-dark charcoal surfaces rather than blue-tinted slate so GEWIS crimson and all 7 alternate themes stay sharp. Every theme must maintain WCAG AA (`>= 4.5:1`) contrast in both light and dark modes.
- **Section rhythm:** Elevated cards with uppercase brand-accent section labels establish scannable hierarchy across wallet and backoffice without heavy borders or decorative boxes.

## 3. Interaction, Typography & Craft

- **Optical typography:** Default to the platform system UI font stack with optical sizing, tighter leading and slightly negative tracking on large display headings/balances, neutral tracking on body copy, and mandatory `tabular-nums` on every currency amount, quantity, and table number (via `@sudosos/ui` `<Money />`).
- **Response on press:** Interactive controls (buttons, preset tiles, keypad keys, product tiles, tabs) acknowledge pointer-down immediately (`:active` compression) rather than waiting for release.
- **Spatial consistency & restraint:** Sheets and drawers enter and dismiss along symmetric paths with critically damped spring motion; reserve bounce for physical momentum. Use translucent materials sparingly where content scrolls underneath (such as mobile bottom bars).
- **Accessible by default:** Every component honors `prefers-reduced-motion` (cross-fade instead of slide/scale), `prefers-reduced-transparency` (solid fallback), keyboard focus rings, touch-sized hit targets (especially on mobile wallet and POS), and state cues that never rely on color alone.

## 4. Anti-Slop Rules

- **Cut filler copy:** Remove any subtitle, status line, helper badge, or kicker that restates its heading or changes no user decision.
- **Semantic data over raw database values:** Never display raw `true`/`false` booleans or raw enum names (`LOCAL_ADMIN`, `INVOICE`) in tables; render human-readable `<Badge />` pills and formatted `<Money />`.
- **No mobile clipping:** Narrow viewports must never slice tables or tabs horizontally; adapt narrow lists into stacked touch-friendly rows or drawers.
- **Compose `@sudosos/ui`:** If two slices need the same visual primitive (money formatting, page header, empty state, tabs, select, shell, toast), build and Storybook-test it once in `packages/ui` rather than hand-styling ad-hoc Tailwind stacks in features.

## 5. Visual References (`docs/design/references/`)

Curated screenshots from synthetic dev data, matched to the 3-app Freedom Gradient. These replace any need for slice agents to inspect legacy `frontend/` code:

| Reference | App | How to use it |
|---|---|---|
| [pos-select.png](./references/pos-select.png) | `pos` | **Preserve spatial muscle memory** (full-brand red splash + beer-mug mark for till pairing/selection). |
| [pos-unlock.png](./references/pos-unlock.png) | `pos` | **Preserve spatial muscle memory** (floating white kiosk sheet over sweeping diagonal brand wave + touch PIN keypad layout). |
| [pos-checkout.png](./references/pos-checkout.png) | `pos` | **Preserve spatial muscle memory** (left product grid with top accent strip + right receipt rail + bottom-right Checkout/Lock); upgrade the underlying state machine and buyer-search drawer. |
| [wallet-login.png](./references/wallet-login.png) | `wallet` | **Brand mood only** (playful beer-mug personality, GEWIS crest, slim footer); do not clone the legacy two-screen `/login` + `/local` split. |
| [wallet-home-dark.png](./references/wallet-home-dark.png) | `wallet` | **Brand mood only** (neutral pitch-dark charcoal surfaces, crimson topbar, uppercase red section labels, prominent hero balance). |
| *(none)* | `backoffice` | **Zero legacy references.** Redesign freely from this charter and `@sudosos/ui` Storybook (domain sidebar, semantic `Badge` pills, URL-synced tables). |
