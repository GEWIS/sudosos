# SudoSOS v2 Visual Design System

Quarantine-safe visual specification for `apps/wallet`, `apps/pos`, `apps/backoffice`, and `packages/ui`.
Future slice agents implement UI strictly from this document, approved mockups, and `@sudosos/ui` Storybook primitives (never from legacy `frontend/` code).

## 1. Brand Identity: Keep / Evolve / Drop

### Keep (Signature SudoSOS & GEWIS Identity)
- **Topbar:** Full-width GEWIS brand navbar (`var(--brand-navbar)`, default `#d40000` light / `#b40000` dark) carrying the `SudoSOS` wordmark paired with the vertical GEWIS crest, user menu, locale switcher (EN/NL), and light/dark mode toggle.
- **Footer:** Slim utility footer (`GEWIS | Terms of service | Contact`) anchored at the bottom of `wallet` and `backoffice` public/member layouts.
- **Login personality:** Playful SudoSOS beer-mug mark and subtle floating mug pattern on `/login` (respecting `prefers-reduced-motion`).
- **Card rhythm:** Soft rounded cards (`12px` radius, subtle hairline border, gentle surface contrast) with **uppercase brand-colored section labels** (`BALANCE`, `RECENT TRANSACTIONS`, `USERS`).
- **Member wallet hero:** Prominent current balance (`tabular-nums`, right-sized display weight) paired directly with an inline top-up control inside the primary `BALANCE` card, with positive deposits tinted success green (`#15803d` light / `#22c55e` dark).
- **Pitch-dark theme:** Neutral charcoal dark surfaces (`#0d0d0d` canvas, `#161616` card, `#262626` border) instead of blue-tinted slate, keeping GEWIS crimson and all 7 alternate GEWIS themes sharp in dark mode.
- **POS kiosk signature:** Floating rounded white kiosk sheet over the sweeping diagonal brand-colored wave background, big touch-first PIN keypad, tactile product tiles with top category/promo accent strip, and right-hand order/receipt rail (`Current order for`, `Recent Purchases`, `Total`, `Debit after purchase`, prominent `Checkout` + exit button).

### Evolve (Modern Ergonomics, Hierarchy & Accessibility)
- **Action hierarchy on `/login`:** Primary solid brand button for `Sign in with GEWIS` (with GEWIS crest); visually quieter secondary/outline treatment for local account login so the two buttons no longer fight for attention.
- **Typography & money alignment:** Clean geometric sans (`Inter` / system UI stack) with mandatory `font-variant-numeric: tabular-nums` on every balance, price, delta, quantity, and table figure via `@sudosos/ui` `<Money />`.
- **Tables & status pills:** Replace raw `true`/`false` booleans and raw `LOCAL_ADMIN` / `INVOICE` enum strings with semantic `<Badge />` pills (`Active`, `Inactive`, `18+`, `Under 18`, `Member`, `Organ`, `Invoice`, `Admin`).
- **Backoffice navigation:** Replace the 4 legacy topbar dropdowns (`Admin`, `Maintainer`, `Financial`, `Seller`) with a collapsible, RBAC-filtered **domain-grouped left sidebar** (6 domains) plus a `"Go to Wallet"` button in the topbar.
- **Mobile wallet (`390px`):** Eliminate horizontal table clipping completely. On `< 640px`, transaction and payment-request rows stack cleanly into touch-friendly list items (date + description + aligned `<Money />` + chevron) with horizontally scrollable or segmented tabs that never truncate mid-word.
- **Explicit POS state machine:** Replace ad-hoc hidden POS dialogs and ambiguous modes with a clear, inspectable 6-state machine where every overlay (including "Buy as / Select member", age/debt warnings, and Stripe Terminal payment states) has an unmistakable header, exit path, and keyboard/touch affordance.

### Drop
- Legacy PrimeVue / OpenVue cramped dialogs and inconsistent form spacing.
- Duplicate two-screen `/login` + `/local` split (unified on `/login`; maintenance login lives in `/backoffice/login`).
- Mixing member wallet chrome with backoffice admin menus.

## 2. Design Tokens (`packages/ui/src/themes/tokens.css`)

All UI code uses semantic Tailwind v4 tokens only (raw hex colors are banned by ESLint outside `tokens.css`).

| Role | Light (`:root`) | Dark (`.dark`) | Usage |
|---|---|---|---|
| `--surface-background` | `#f8f8f8` | `#0d0d0d` | App canvas behind cards |
| `--surface-card` | `#ffffff` | `#161616` | Primary elevated cards and panels |
| `--surface-muted` | `#f1f1f3` | `#222224` | Subtle input fills, table headers, secondary badges |
| `--surface-border` | `#e4e4e7` | `#27272a` | Hairline 1px borders and dividers |
| `--surface-foreground` | `#111113` | `#f4f4f5` | Primary body and heading text |
| `--surface-muted-foreground` | `#52525b` | `#a1a1aa` | Helper text, captions, secondary metadata |
| `--brand-primary` | `#d40000` (themeable) | `#d40000` (themeable) | Primary CTA, active tab indicator, section label |
| `--brand-navbar` | `#d40000` (themeable) | `#b40000` (themeable) | Full-width topbar and POS diagonal wave |
| `--status-success` | `#15803d` | `#22c55e` | Positive deposits, paid status, active pill |
| `--status-warning` | `#b45309` | `#f59e0b` | Maintenance notice, debt after purchase, expiry |
| `--status-destructive` | `#dc2626` | `#ef4444` | Errors, negative debt alerts, destructive confirm |

All 8 GEWIS themes (`sudosos-red`, `athena-pink-blue`, `beta-blue`, `boom-mango`, `defi-lilac`, `gepwnage-yellow`, `grolsch-green`, `ivv-navy`) override only `--brand-*` tokens and must maintain WCAG AA (`>= 4.5:1`) contrast on buttons, navbar text, and section labels in both light and dark modes (for high-luminance themes like `boom-mango`, use dark text `--brand-primary-foreground: #000000` and a darkened readable section-label accent).

### Type, Motion & Spacing Scale (Optical & Tactile)
- **Font family:** Platform system UI stack (`-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif`) with `font-optical-sizing: auto`.
- **Page title (`h1`):** `26px-30px`, `font-semibold`/`700`, tight leading (`1.15`), negative tracking (`-0.028em`).
- **Card section label:** `11.5px / 16px`, `font-bold`, `uppercase`, `tracking-wider` (`+0.07em`), `text-primary`.
- **Hero balance:** `clamp(3.35rem, 5vw, 4.35rem)` (~54-70px) desktop / `52px` mobile, `font-extrabold`, `line-height: 1`, `letter-spacing: -0.042em`, `tabular-nums`, with optically quieter currency symbol (`0.58em`, muted foreground) and **zero filler status subtitles**.
- **Body / table cell:** `14px / 21px`, `font-normal`, tracking `0`; numeric cells right-aligned `tabular-nums`.
- **Radii:** Cards `16px` (`rounded-2xl`), controls/presets `11px-12px`, badges `9999px` (`rounded-full`).
- **Touch targets & tactile feedback:** Minimum `44x44px` on `wallet` (`50px+` for top-up preset tiles and primary CTA); `58px+` on `pos` keypad and Checkout. Interactive controls respond immediately on pointer-down (`:active { transform: scale(0.97) }` in `90-95ms`); drawers/modals use critically damped spring easing (`cubic-bezier(0.22, 1, 0.36, 1)`), translucent mobile chrome uses `backdrop-filter: blur(20px)`, and all motion/blur respects `prefers-reduced-motion` and `prefers-reduced-transparency`.

## 3. Surface Specifications

### 3.1 `apps/wallet` (Desktop + Mobile `390px`)
- **Public routes (`/login`, `/passwordreset`, `/terms`, `/pay/:id`):** Centered single-column card (`max-w-md`) over subtle SudoSOS beer-mug pattern (on `/login`) with slim GEWIS footer. Primary `Sign in with GEWIS` button sits above a cleanly separated local email/password section with secondary button treatment.
- **Authenticated shell (`/`):**
  - Topbar: `SudoSOS` + GEWIS crest, concise links (`Overview`, `Activity`, `Payment links`), right utility cluster (user menu with E-number/profile/sign-out, locale toggle, theme/dark toggle).
  - Mobile (`< 640px`): Compact topbar + hamburger/drawer or clean bottom navigation bar (`Overview`, `Activity`, `Account`); quick member ID chip (`E2`) integrated beside the greeting instead of consuming a full empty card.
  - Home (`wallet/balance-and-topup`): Two-column `BALANCE` card (hero balance `~68px` with zero filler status copy + large tactile top-up preset buttons `EUR 5`, `EUR 10`, `EUR 20`, `Custom` where `Custom` progressively reveals and focuses the euro input + large live CTA `Top up EUR 10,00`; collapses cleanly to 2x2 preset grid on mobile), followed by `RECENT TRANSACTIONS` (clean desktop table / stacked mobile cards, zero clipping) and `PAYMENT LINKS` summary.

### 3.2 `apps/pos` (Touch Kiosk & Explicit 6-State Machine)
Every POS screen lives inside the signature floating white sheet over the sweeping diagonal brand wave, with a persistent compact status strip at the bottom (`Till name`, `Online / Offline`, `Cashier / Operator`, `Auto-lock countdown`).

```text
  [1. Unpaired / Till Setup]
        | (paired via QR + WebSocket or API key)
        v
  [2. Locked / Operator Unlock]  <--- (inactivity timeout / Lock button / Checkout complete)
        | (PIN + E-number, NFC tap, or EAN scan; checks active & acceptedToS)
        v
  [3. Checkout: Active Order] <---> [4. Select Buyer / "Buy As" Drawer]
        |                               (member search, NFC override, 18+ & debtor checks)
        | (Tap Checkout -> balance or Stripe Terminal)
        v
  [5. Payment / Terminal FSM Overlay]
        | (idle -> creating -> waiting-for-card -> processing -> succeeded | failed | cancelled)
        v
  [6. Receipt Toast -> Auto-reset / Lock]
```

**Scoped POS states (including previously hidden screens):**
1. **Unpaired / Till Setup:** Full-brand red splash with SudoSOS beer-mug mark, clear QR code for till pairing (paired via `wallet` `/auth/qr/confirm`), WebSocket connection indicator, and Point-of-Sale selector when multiple tills are available.
2. **Locked / Operator Unlock:** Large touch PIN keypad (`1-9`, `E`, `0`, backspace), member ID + 4-digit PIN indicators, live `"Tap NFC card or scan barcode"` status pill, keyboard-mode toggle, and inline alert states for `active: false` alumni, `NOT_ACCEPTED` ToS, offline, or maintenance mode.
3. **Checkout (Active Order):** Left 65%: search trigger, horizontal category chips (`All`, `Beer`, `Soft drinks`, `Snacks`, ...), touch product grid (clear price `tabular-nums`, top promo/category color strip, `+` tap count badge, `18+` lock badge when active buyer is underage). Right 35%: **Active Buyer header button** (`Order for: Alice` with clear `Switch buyer` affordance + `18+` / balance pill), live cart items with `+/-` stepper, collapsible `Recent Purchases`, `Total` + `Debit after purchase` warning box, and giant `Checkout` + `Lock / Exit` buttons.
4. **Select Buyer / "Buy As" Drawer (previously hidden behind search/profile icon):** Explicit slide-over or modal triggered from the `Order for` header or quick search: instant search by name / GEWIS ID / E-number + live NFC tap listener, each result row showing clear `<Badge />` status (`18+` vs `Under 18`, `Inactive`, `High debt`) and current balance (`tabular-nums`), plus `"Checkout as self"` quick reset. Selecting an underage buyer immediately disables alcohol products in the grid with a clear reason.
5. **Terminal Payment FSM Modal:** Explicit visual state indicator for Stripe Terminal (`Creating payment` -> `Present card on reader` -> `Processing` -> `Approved` / `Declined`), with cancel button while waiting and retry/switch-to-balance on failure.
6. **Till Settings & Inactivity Countdown:** Explicit popover from bottom-left gear icon (switch till, keyboard/NFC scanner mode, reader status, unpair till) and non-blocking top countdown bar in the last 10 seconds before auto-lock.

### 3.3 `apps/backoffice` (Dense Data Workbench)
- **Shell:** Shared GEWIS brand topbar (`SudoSOS Backoffice`, search/quick jump, `"Go to Wallet"` button using shared-origin `jwt_token`, user menu, locale/dark toggles) + collapsible left sidebar (`240px`) grouped into the 6 RBAC-filtered domains (`People & Access`, `Catalog & Tills`, `Money In`, `Money Out`, `Ledger & Accounting`, `Operations`).
- **Page anatomy:** `PageHeader` (uppercase domain eyebrow, page title, primary action e.g. `+ Create user`) -> optional compact KPI strip (for Overview / Financial Reporting) -> `Card` containing filter toolbar (search input + faceted filter selects synced to URL search params) + dense `@tanstack/react-table` `DataTable` with semantic `<Badge />` cells, right-aligned `<Money />` columns, row action menu, and pagination bar.

## 4. `@sudosos/ui` Primitive Roadmap (Post-Mockup Sign-Off)

Existing primitives to refine: `Button` (clear primary/secondary/outline/ghost/destructive hierarchy), `Card` (optional `SectionLabel` header), `Badge` (success/warning/destructive/neutral/outline pills), `DataTable` (dense mode + mobile card slot + URL-param pagination), `Dialog`, `Input`, `FormField`, `Alert`, `Checkbox`, `Label`, `Markdown`.

New primitives to ship in `packages/ui` (with Storybook interaction + Chromium a11y + 8-theme preview):
- `Money`: Formats integer Dinero cents (`nl-NL` / `en-US`), enforces `tabular-nums`, supports signed delta coloring (`+` green, `-` neutral/red).
- `AppShell` & `Topbar` / `Sidebar`: Shared GEWIS topbar (wordmark + crest + utility slot), slim GEWIS footer, and collapsible backoffice domain sidebar.
- `PageHeader` & `SectionLabel`: Consistent page titles, uppercase brand card labels, and action slots.
- `EmptyState`, `Skeleton`, `Spinner`: Consistent zero-data and loading treatments across all 3 apps.
- `Tabs`, `Select`, `DropdownMenu`, `Switch`, `Toast`, `Tooltip`, `ThemePicker`: Radix-backed interactive controls for wallet activity tabs, backoffice filter bars, and user menus.
