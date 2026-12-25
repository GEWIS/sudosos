# POS Checkout Design Explorations (Muscle-Memory Spectrum & Key States)

This folder collects **twelve** concrete `1280 x 1024` POS checkout iterations (`V0` baseline through `V11` V3-in-original-container hybrid) plus **five dedicated state explorations** (Product Search, Staffed Buyer Picker with Recency & Duplicate-Round Radar, Staffed Buyer Picker Ranked Search & Heatmap, Self-Service People Picker for `S13`, and Fixed-Slot Cashier Picker).

Open [`index.html`](./index.html) locally in any browser to click through all 12 iterations and all 6 screen states interactively (Staffed vs Self-service, Light vs Dark mode, live cart/category interaction, and a toggleable overlay of the locked `pos-layout.md` coordinates).

## Comparison Summary (V0 to V11)

| Iteration | Distance from `pos-layout.md` | Primary selling controls | Settings gear placement | Link card (self-service) |
| --- | --- | --- | --- | --- |
| **V0: Baseline** | 0 px (reference) | Locked (`pos-layout.md`) | Floating bottom-left `(44, 977)` | Floating bottom-left `(132, 977)` |
| **V1: Quiet Utility Strip** | 0 px primary | 0 px drift | Grouped `Borrel · Live \| Settings` pill at bottom-left | Labelled `Link card` pill beside it |
| **V2: Full-Height + Top Chip** | Small (0 px selling) | 0 px drift; +75 px taller grid | Compact `Borrel \| gear` chip beside categories | Pill in member order header |
| **V3: Docked Receipt Rail** | Medium (~16-24 px) | Edge-to-edge 5-col grid + 404 px right dock | `Till settings` button in left pane header | Inside member header card |
| **V4: Bar-Night High-Contrast** | Medium (y +16 px) | 5-col grid with category stripes + right dock | Dedicated 44 px top status bar (far top-right) | Top status bar beside Settings |
| **V5: Speed-Bar Studio** | Large (gross map kept) | 4 larger cols + 84 px left category rail | Anchored at bottom of left vertical rail | Above Settings in left rail |
| **V6: V2 Glass Pill + Round-Guard** | Small (0 px selling) | 0 px drift + live other-till ticker | Floating frosted capsule at bottom of product pane | Inside frosted capsule |
| **V7: V2 Warm Ticket + Card Header** | Small (0 px selling) | 0 px drift + perforated bar ticket rail | Quiet top strip inside the card above `y: 75` | Right side of card top strip |
| **V8: V2 Dual-Till Live Ribbon** | Small (0 px selling) | 0 px drift + 2-till live sales ticker | Anchored left of bottom live ribbon | Beside Settings in ribbon |
| **V9: Adaptive Mode Identity** | Medium (~14 px) | Staffed command vs friendly self-service | Top-right on staffed; ultra-quiet top-left on self-service | Grouped in member greeting card |
| **V10: Tactile Split-Surface Bento** | Med-Large (~24 px) | 3 floating bento cards + dark checkout dock | Right end of top filter capsule | Beside Settings in top capsule |
| **V11: V3 in Original Container** | Small-Med (~12 px) | Original card + red wave, V3 interior & tinted dock | Top-right of left pane inside the card | Inside member receipt header |
| **V12: V11 Single Row + Corner Gear** | Small (~10-20 px) | Original card + red wave, zero top-left pill, single top row | Quiet gear+live-dot tucked in top-right corner on Search row | Inside member receipt header |

---

## Part 1: Original Spectrum (V0 to V5)

### V0: Current Baseline (Reference)
![V0 Baseline](./images/v0-baseline-staffed.png)

### V1: Quiet Utility Strip (0 px selling drift)
| Staffed | Self-service |
| --- | --- |
| ![V1 Staffed](./images/v1-quiet-utility-staffed.png) | ![V1 Self-service](./images/v1-quiet-utility-self-service.png) |

### V2: Full-Height Canvas + Top Utility Chip (0 px selling drift)
| Staffed | Self-service |
| --- | --- |
| ![V2 Staffed](./images/v2-top-chip-staffed.png) | ![V2 Self-service](./images/v2-top-chip-self-service.png) |

![V2 Muscle-Memory Overlay](./images/v2-top-chip-overlay.png)

### V3: Docked Receipt Rail (Edge-to-edge)
| Staffed | Self-service |
| --- | --- |
| ![V3 Staffed](./images/v3-docked-rail-staffed.png) | ![V3 Self-service](./images/v3-docked-rail-self-service.png) |

### V4: Bar-Night High-Contrast Till (Dark-first, 44 px top bar)
| Staffed | Self-service |
| --- | --- |
| ![V4 Staffed](./images/v4-bar-night-dark-staffed.png) | ![V4 Self-service](./images/v4-bar-night-dark-self-service.png) |

### V5: Speed-Bar Studio (Left category rail + 4 wider cols)
| Staffed (Light) | Self-service (Light) |
| --- | --- |
| ![V5 Staffed](./images/v5-speed-bar-studio-staffed.png) | ![V5 Self-service](./images/v5-speed-bar-studio-self-service.png) |

![V5 Dark](./images/v5-speed-bar-studio-dark.png)

---

## Part 2: Deeper V2 Evolutions, Hybrid & Bold Variants (V6 to V11)

### V6: V2 Evolved - Glass Pill + Other-Till Ticker (0 px selling drift)
Moves the gear into a frosted bottom capsule inside the product pane so 5+ categories never crowd the top row, paired with a live other-till summary (`Last on other till: Elias · 3x Cola Zero · 2m ago`) and category micro-tags on tiles.

| Staffed | Self-service |
| --- | --- |
| ![V6 Staffed](./images/v6-glass-round-guard-staffed.png) | ![V6 Self-service](./images/v6-glass-round-guard-self-service.png) |

### V7: V2 Warm Ticket + Card Header (0 px selling drift)
Starts the outer card at `top: 16px` to open a quiet 42 px header strip (`G Borrel · Live | Settings`) cleanly ABOVE the locked `y: 75` search/category row, paired with warm category-tinted tile wells and a physical perforated bar-ticket order rail.

| Staffed | Self-service |
| --- | --- |
| ![V7 Staffed](./images/v7-warm-ticket-staffed.png) | ![V7 Self-service](./images/v7-warm-ticket-self-service.png) |

### V8: V2 Dual-Till Live Ribbon (0 px selling drift)
Built for GEWIS's 2-till bar setup: replaces the dead 91 px bottom gutter with a slim 48 px live ribbon along the bottom of the product pane holding `Borrel [gear]` on the left and the 2 most recent live sales across both tills on the right, visible even while an open order occupies the right rail.

| Staffed | Self-service |
| --- | --- |
| ![V8 Staffed](./images/v8-dual-till-ribbon-staffed.png) | ![V8 Self-service](./images/v8-dual-till-ribbon-self-service.png) |

### V9: Adaptive Mode Identity (Staffed Command vs Self-Service Friendly)
Uses the same gross spatial map while letting each mode look like the job it does: dense bar-command header on staffed tills, warm `"Hi Mila"` greeting card with `"Buy for someone else"` (`S13`) and `"Link NFC card"` grouped together on self-service (and an ultra-quiet top-left admin gear).

| Staffed | Self-service |
| --- | --- |
| ![V9 Staffed](./images/v9-adaptive-staffed.png) | ![V9 Self-service](./images/v9-adaptive-self-service.png) |

### V10: Tactile Split-Surface Bento
Three crisp floating cards on a calm neutral canvas (top filter+utility capsule, 5-column product bento with category dots, right order bento with an inverted dark charcoal Checkout dock).

| Staffed (Light) | Self-service (Light) |
| --- | --- |
| ![V10 Staffed](./images/v10-bento-staffed.png) | ![V10 Self-service](./images/v10-bento-self-service.png) |

![V10 Dark](./images/v10-bento-dark.png)

### V11: V3 in the Original Container (V2 x V3 Hybrid)
Combines the iconic GEWIS rounded card + red corner wave backdrop from V0/V2 with V3's crisp interior: quiet top-right `Till settings` inside the card, always-open search + segmented categories (`All | Beer | Snacks | Soft Drinks`), price-pill tiles, and a tinted right receipt dock with a red top accent line.

| Staffed (Light) | Self-service (Light) |
| --- | --- |
| ![V11 Staffed](./images/v11-v3-original-container-staffed.png) | ![V11 Self-service](./images/v11-v3-original-container-self-service.png) |

![V11 Dark](./images/v11-v3-original-container-dark.png)

### V12: V11 Refined - Single Top Row + Corner Gear
Strips out V11's top-left pill/info row completely so Search, segmented categories, and a quiet corner Settings icon (with a subtle green Live dot) share one clean top row inside the iconic GEWIS rounded card + red corner wave. Reclaims +48 px vertically for products.

| Staffed (Light) | Self-service (Light) |
| --- | --- |
| ![V12 Staffed](./images/v12-single-row-corner-gear-staffed.png) | ![V12 Self-service](./images/v12-single-row-corner-gear-self-service.png) |

| Dark | Muscle-Memory Overlay |
| --- | --- |
| ![V12 Dark](./images/v12-single-row-corner-gear-dark.png) | ![V12 Overlay](./images/v12-single-row-corner-gear-overlay.png) |

#### Complete V12 Stage Walkthrough (No top red border on the receipt dock)

| Live History (Empty Order) | Searching Products |
| --- | --- |
| ![V12 History](./images/v12-stage-history.png) | ![V12 Search Products](./images/v12-stage-search-products.png) |

| Buyer Picker: Staffed (Recency + Round-Guard) | Buyer Picker: Staffed (Typed Ranked Search) |
| --- | --- |
| ![V12 Buyer Radar](./images/v12-stage-buyer-radar.png) | ![V12 Buyer Heatmap](./images/v12-stage-buyer-heatmap.png) |

| Buyer Picker: Self-Service (`S13`, Privacy-First) | Cashier Picker ("Who is selling?") |
| --- | --- |
| ![V12 Buyer Self-Service](./images/v12-stage-buyer-self-s13.png) | ![V12 Cashier Picker](./images/v12-stage-cashier-picker.png) |

| Self-Service Countdown (`S1`) | Checking Lost Answer (`S10`) |
| --- | --- |
| ![V12 Countdown](./images/v12-stage-countdown.png) | ![V12 Checking](./images/v12-stage-checking.png) |

| Refused: Insufficient Balance (`S12`) | Self-Service Recorded + New Balance (`S1`) |
| --- | --- |
| ![V12 Refused](./images/v12-stage-refused.png) | ![V12 Recorded](./images/v12-stage-recorded.png) |

![V12 Guest Card Payment (S14)](./images/v12-stage-card-payment.png)

#### Settings PIN Entry Options (A, B, C)

Three ways to present the Settings sign-in gate over the V12 Bar Till (staffed mode) without box-in-box clutter:

| Option | Pattern | Tradeoffs |
| --- | --- | --- |
| **Option A: Compact 420 px Passcode Sheet (Implemented in PR #792)** | Dimmed blurred backdrop with a focused `420 px` white modal card, stacked `Member number` + 4-dot `PIN` fields, `72 x 60 px` `3 x 4` touch keypad (`1-9 / E / 0 / Backspace`, matching the locked-screen external-member `E` key and auto-progress logic), and `"Or tap your card"` footer. | Clear modal boundary and fits comfortably at both `1280 x 1024` and `1333 x 800`, preserving the exact locked-screen `E` key and member-number auto-progress inside a smaller keypad. |
| **Option B: Left-Pane V12 View (No Modal)** | Replaces the left pane with `< Back`, `"Sign in to open Settings"`, stacked fields, and a `3 x 4` keypad while the tinted right receipt rail stays undisturbed. | Matches Buyer Picker and Cashier Picker with zero modal-on-card stacking; swaps straight into Till Switcher / Unpair after sign-in. |
| **Option C: Full-Screen Frosted Takeover** | Full-viewport frosted blur overlay (`rgba(249, 250, 251, 0.86)` + `14 px` blur), top-left `< Back` pill, and the exact `UnlockPad` `95 x 95 px` keypad in locked-screen coordinates. | Zero modal frame and preserves full locked-screen keypad muscle memory (`95 x 95 px` keys) plus `"Tap your card to sign in"` below. |

| Option A: Compact 420 px Passcode Sheet (PR #792) | Option B: Left-Pane V12 View (No Modal) | Option C: Full-Screen Frosted Takeover |
| --- | --- | --- |
| ![V12 Settings PIN Option A](./images/v12-settings-pin-a-compact.png) | ![V12 Settings PIN Option B](./images/v12-settings-pin-b-left-pane.png) | ![V12 Settings PIN Option C](./images/v12-settings-pin-c-frosted.png) |

---

## Part 3: Other Interactive States

### Searching Products (V7)
Active search input (`"co"`) with clear `X`, match count pill, 1-tap `Close search`, highlighted substring matches inside tiles (`Co` in `Cola` and `Cola Zero`), quick-filter chips, popular items fallback, and an NFC/Enter safety note.

![Searching Products](./images/state-search-products.png)

### Searching People in Staffed Mode - Before Typing: Recency + Duplicate-Round Radar (V6)
Preserves the locked Buyer Picker coordinates and strict N2 privacy (zero balances in rows) while adding:
- Four-tier recency heat pills (`<10m` red, `10-60m` amber, `Today` slate, `Older` muted)
- **Duplicate-Round Radar**: highlights Elias's row with an amber border and `Similar round 2m ago` badge when his recent round on the other till overlaps the open order
- Clear `-18` badge (Robin), `Regular here` indicator (Zoe), and dimmed non-selectable `Cannot buy: terms not accepted` row (Tess)

![Staffed Buyer Picker - Recency and Round-Guard](./images/state-buyer-staffed-round-guard.png)

### Searching People in Staffed Mode - While Typing: Ranked Search & Recency Heatmap (V10)
Shows `S8` (`"zoe jansn"`): matched letters highlighted, vivid red `4 min ago` heat pill + `Top match · bought here 14x` explaining why `Zoe Jansen` outranks `Zoe Janssens` (`No recent rounds here`), plus a secondary `"Or pick from latest at this till"` section below.

![Staffed Buyer Picker - Ranked Search and Heatmap](./images/state-buyer-staffed-heatmap.png)

### Looking for People in Self-Service Mode (`S13`: Charging Someone Else, V8)
Strictly respects `S13` privacy: shows `"People you charged before"`, `"Back to me (Mila)"` quick-return button, clean avatar initial rows with ZERO latest sales, ZERO balances, ZERO `-18` badges, and a calm privacy note explaining why balances and purchase history stay hidden.

![Self-Service People Picker (S13)](./images/state-buyer-self-service-s13.png)

### Cashier Picker ("Who is selling?", V9)
Follows the exact 3-column fixed-slot geometry (`x = 67 + 273.5 * col, y = 147 + 96 * row`) with 15 organ members and faint dashed `Empty slot` anchors at indexes 4 and 9 (so the fixed-slot rhythm makes visual sense), active `Recording sale...` feedback on Alice, `"Other cashiers"` below, and the frozen order rail on the right.

![Cashier Picker](./images/state-cashier-picker.png)
