# POS till layout contract

People ring up sales without looking. This contract fixes where the main controls sit on the **1280 x 1024 till**, so nobody has to relearn them in the new POS. `pos/till-pairing`, `pos/operator-unlock` and `pos/checkout` all follow it.

The [design charter](./DESIGN.md#pos-screen-sizes) still covers everything else, including the 1333 x 800 tablet. The tablet must work and keep its primary controls reachable, but its positions are not locked.

**Source:** the [reference captures](./references/pos/README.md) and a black-box run of the old POS on 2026-12-24 with synthetic data. No legacy code was read for this document.

## Rules

1. **Positions are fixed.** A locked control stays within **8 px** of the box below, in every state, theme and language.
2. **State never moves a control.** Loading, errors, long names, a disabled button or an extra action may change a control's look, never its place. Reserve the space up front.
3. **Same number of taps.** A main flow never takes more taps than listed under [Tap sequences](#tap-sequences).
4. **Small targets grow invisibly.** Where the drawn control is under 44 px, the touch area is at least 44 px around the same center.
5. **Changing a locked position needs a maintainer decision.** Update this file and its test in the same PR.

All boxes are `x, y, width x height` in CSS pixels from the top left.

## Unlock

| Control | Box |
| --- | --- |
| Keys `1` `2` `3` | y 252, x 485 / 592 / 699, 95 x 95 |
| Keys `4` `5` `6` | y 359, same columns |
| Keys `7` `8` `9` | y 466, same columns |
| Keys `E` `0` backspace | y 573, same columns |
| Banner strip (when active banners exist) | 20, 849, 1240 x 155 |

The number and PIN fields above the keypad may slide when the PIN step starts. The keypad does not move. The banner strip is rendered only when the viewport is at least 1280 x 950 (hidden on the 1333 x 800 tablet) and sits out of flow so zero banners never move the keypad.

## Checkout

On the **1280 x 1024** till (`min-height: 900px`), checkout renders inside a floating GEWIS card centered over the backdrop (`28, 24, 1224 x 976` with a `1 px` border). On the **1333 x 800** tablet, the same two-column layout expands edge-to-edge (`0, 0, 1333 x 800`).

| Control | Box |
| --- | --- |
| Floating GEWIS card (`main`) | 28, 24, 1224 x 976 |
| Search box (idle, always mounted) | 55, 51, 214 x 48 |
| Categories track (`All` + categories) | starts at 281, 51, 48 high (buttons 40 high from x 286, y 56, 4 apart) |
| Settings gear (top-right of left pane) | 791, 51, 44 x 44 |
| Product tiles | 5 columns at x 55 / 213 / 370 / 528 / 685, 144 x 204 |
| Product rows | first at y 115, then every 218 |
| Right tinted rail (`aside`) | x 859 to 1251 (392 wide; content x 882 to 1229) |
| Lock buyer button (staffed, buyer chosen) | 882, 49, 50 x 50 |
| Link card button (self-service header) | 882, 49, 50 high |
| Buyer button | right edge 1229, y 49, 50 high (staffed w/ buyer: 942, 49, 287 x 50) |
| Order lines | x 882, 347 wide, first at y 122 (centered on y 156), 68 high, then every 68 |
| Minus / plus | 34 x 34 (44 x 44 touch area), x 1059 / 1129, centered on their line |
| Order total | x 882, 347 wide, bottom edge 895 (label and amount vertically centered) |
| Checkout (staffed, buyer selected or no card reader) | 882, 907, 347 x 68 |
| Charge someone (staffed, no buyer, card reader available) | 882, 907, 265 x 68 |
| Card (staffed, no buyer, card reader available) | 1157, 907, 72 x 68 |
| Quick-buy dock (self-service) | 45, 895, 794 wide, down to the bottom edge of the card |
| Quick-buy buttons (self-service) | first at 55, 907, 121 x 80, then every 131 |
| Checkout (self-service) | 882, 907, 265 x 68 |
| Sign out (self-service) | 1157, 907, 72 x 68 |

- **Single top row in the left pane.** Search (`214 x 48`), the sliding category pill track (`All` followed by the product categories), and the corner Settings gear (`44 x 44`, top-right of the left pane) sit on one 48 px row at `y 51`. Focusing the search box widens it over the category track; pressing `Escape` or `Close search` restores the row.
- **The order header has one height.** Its controls are fixed at `h: 50` inside a `65 px` header band (`y 49..114`), so a 40-character buyer name, an inline `-18` badge, or the Lock button never moves the order lines below. On a staffed till with a buyer selected, the Lock button sits at `882, 49, 50 x 50` and the buyer button fills `942, 49, 287 x 50` with ellipsis truncation. On a self-service till, `Link card` sits on the left of the header (`x 882, y 49, h 50`) and the member's first name fills the pill to `x 1229`.
- **The product grid and the order lines scroll in their own area.** The total and the bottom buttons never scroll away.
- **The quick-buy dock** is always there on a self-service till, also while it loads, when it is empty and when it failed. Its top border is level with the bottom of the order total, and its buttons start level with Checkout. A staffed till has no dock, so its grid is taller. On the 1333 x 800 tablet the buttons are 84 px high and three full grid rows stay visible; that place is not locked ([flow](../../specs/pos/quick-buy-dock.md)).
- **Till messages sit above the dock** on a self-service till, so they never hide the button that was tapped.
- **Tile order is stable.** It never depends on recent sales or on what is in the order.

## Buyer picker (staffed till)

| Control | Box |
| --- | --- |
| Back (`Back` / `Terug`) | 55, 51, 48 high |
| Search field | 12 right of Back, y 51, 280 x 48 |
| Clear buyer (`Clear buyer` / `Koper wissen`) | 12 right of Search, y 51, 48 high |
| Results | x 55, 774 wide, first at y 141, 72 high, then every 82 |

The top row shares `y 51, height 48` with the checkout bar and never shifts when results load or change. Rows keep a consistent height (`72 px`) with `10 px` vertical gaps, and nicknames render inline as `First "Nickname" Last` inside the name cell.

## Cashier picker ("charge as", staffed till)

A cashier finds their own name by place. The place comes from `index` in `GET /v1/points-of-sale/:id/associates`, and from nothing else, inside a fixed 3-column CSS grid (`gap: 14px`) at `x 55, y 115`:

```text
column = index mod 3
row    = floor(index / 3)
x      = 55 + 263 * column
y      = 115 + 90 * row
tile   = 249 x 76
```

![Fifteen members, with slots 4 and 9 empty](./references/pos/1280x1024/pos-cashier-selection-15.png)

- **Gaps stay empty.** `AuthenticationService.replaceMemberships` keeps the index of everyone who stays (`backend/src/service/authentication-service.ts`). When someone leaves, their slot renders an empty `76 px` spacer until a new member gets the lowest free index. Someone who leaves and comes back also gets the lowest free slot, not their old one.
- **An empty slot 0 also stays empty.** The old POS started at the lowest index in use, so losing the first member moved everyone one place.
- **Always three columns.** Even an organ with two members uses the 3-column grid, so adding a third member never moves the first two.
- **27 slots fit without scrolling.** Beyond 9 rows, the grid scrolls in its own area (`cashier-names`) while keeping `Back` and the right rail fixed.
- **Cashiers without an index** hold a cashier role but are not members of the owning organ. They go below the member slots, after a heading, sorted by name. Their places are not guaranteed.
- **Back** (`Back` / `Terug`) sits at `55, 51, 48 high`, the same as in the buyer picker.

## Tap sequences

| Flow | Taps |
| --- | --- |
| Member unlocks with a five-digit number | 5 digits, then 4 PIN digits. The number field moves on after the fifth digit and the PIN submits on its fourth. |
| Member unlocks with a four-digit number from 4001 to 9999 | 4 digits, then 4 PIN digits. The number field moves on after the fourth digit. |
| Someone unlocks with `E` | `E`, the digits, a tap on the PIN field if there are fewer than five, then 4 PIN digits. |
| Member buys one product | Product, Checkout. A 3-second countdown runs in the Checkout button before the sale is recorded. |
| Cashier charges a member | Product, buyer button, type a name, result, Checkout, own name. Picking the name records the sale at once, without a countdown, and resets the till to "no one". |

**An idle till locks after 30 seconds** without any activity, such as tapping or scrolling (maintainer, 2026-12-24). On a self-service till the Sign out button counts the seconds down inside its fixed box ([flow](../../specs/pos/operator-unlock.md#idle-lock-and-its-timer)).

**Tapping the Checkout button during the countdown** stops the countdown and returns to the order (settled in `pos/checkout` `N3`).

## Tests

- `e2e/specs/pos/layout.spec.ts` checks every box above (Unlock, Checkout, Buyer picker, and Cashier picker) with `boundingBox()` in the `pos-screen` project only, in both English and Dutch.
- It checks the order header with no buyer, a short name, a 40-character name and a visible lock button.
- It checks the cashier picker with 15 members on indexes 0 to 16 without 4 and 9, with slot 0 empty, with two members, and with 30 members.
- The slot formula lives in `apps/pos/src/features/checkout/hooks/cashier-slots.pure.ts` with its own unit test (`cashier-slots.pure.test.ts`).
- Before cutover, regular bartenders ring up member, guest and cashier sales on a real till. Count wrong taps and time per sale against the old POS.
