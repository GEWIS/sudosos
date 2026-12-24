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

| Control | Box |
| --- | --- |
| Search | centered on 95, 99 |
| Category buttons | start at 139, 75, 48 high, 16 apart |
| Product tiles | 5 columns at x 80 / 234 / 388 / 543 / 697, 145 x 200 |
| Product rows | first at y 151, then every 216 |
| Order rail | x 883 to 1233 |
| Buyer button | right edge 1233, y 67, 50 high |
| Order lines | first line centered on y 167, then every 68 |
| Minus / plus | 34 x 34, x 1055 / 1129, centered on their line |
| Total | bottom edge 832 |
| Checkout | 883, 844, 262 x 64 |
| Bottom-right action (sign out or card) | 1169, 844, 64 x 64 |
| Settings | centered on 44, 977 |
| Card icon next to Settings (self-service till only) | centered on 132, 977 |

- **The order header has one height.** In the old POS a long buyer name or the lock button pushed the order lines down by 30 or 52 px. Here the buyer button grows to the left from its fixed right edge and shortens a name that still does not fit. The old POS had no fixed place for the lock button. Here it always sits at 883, 66, 60 x 52, and takes the place of the "Current order for" label while it is shown. The buyer button never grows past x 955.
- **The product grid and the order lines scroll in their own area.** The total and the bottom buttons never scroll away.
- **Tile order is stable.** It never depends on recent sales or on what is in the order.

## Buyer picker (staffed till)

| Control | Box |
| --- | --- |
| Close | 67, 75, 56 x 48 |
| Search field | 139, 75, 195 x 48 |
| "Select no one" | 350, 75, 145 x 48 |
| Results | x 67, first at y 143, 52 high, then every 64 |

## Cashier picker ("charge as", staffed till)

A cashier finds their own name by place. The place comes from `index` in `GET /v1/points-of-sale/:id/associates`, and from nothing else:

```text
column = index mod 3
row    = floor(index / 3)
x      = 67 + 273.5 * column
y      = 147 + 96 * row
tile   = 257 x 80
```

![Fifteen members, with slots 4 and 9 empty](./references/pos/1280x1024/pos-cashier-selection-15.png)

- **Gaps stay empty.** `AuthenticationService.replaceMemberships` keeps the index of everyone who stays (`backend/src/service/authentication-service.ts`). When someone leaves, their slot stays blank until a new member gets the lowest free index. Someone who leaves and comes back also gets the lowest free slot, not their old one.
- **An empty slot 0 also stays empty.** The old POS started at the lowest index in use, so losing the first member moved everyone one place.
- **Always three columns.** The old POS used two wide columns for an organ with two members, so a third member moved the second one.
- **24 slots fit.** Beyond that, the grid scrolls in its own area. The old POS ran off the bottom of the screen.
- **Cashiers without an index** hold a cashier role but are not members of the owning organ. They go below the member slots, after a heading, sorted by name. Their places are not guaranteed.
- **Close** sits at 67, 75, 56 x 48, the same as in the buyer picker.

## Tap sequences

| Flow | Taps |
| --- | --- |
| Member unlocks with a five-digit number | 5 digits, then 4 PIN digits. The number field moves on after the fifth digit and the PIN submits on its fourth. |
| Member unlocks with a four-digit number from 4001 to 9999 | 4 digits, then 4 PIN digits. The number field moves on after the fourth digit. |
| Someone unlocks with `E` | `E`, the digits, a tap on the PIN field if there are fewer than five, then 4 PIN digits. |
| Member buys one product | Product, Checkout. A 3-second countdown runs in the Checkout button before the sale is recorded. |
| Cashier charges a member | Product, buyer button, type a name, result, Checkout, own name. Picking the name records the sale at once, without a countdown, and resets the till to "no one". |

**An idle till locks after 30 seconds** without any activity, such as tapping or scrolling (maintainer, 2026-12-24).

**Tapping the Checkout button during the countdown** stops the countdown and returns to the order (settled in `pos/checkout` `N3`).

## Tests

- `e2e/specs/pos/layout.spec.ts` checks every box above (Unlock, Checkout, Buyer picker, and Cashier picker) with `boundingBox()` in the `pos-screen` project only, in both English and Dutch.
- It checks the order header with no buyer, a short name, a 40-character name and a visible lock button.
- It checks the cashier picker with 15 members on indexes 0 to 16 without 4 and 9, with slot 0 empty, with two members, and with 30 members.
- The slot formula lives in `apps/pos/src/features/checkout/hooks/cashier-slots.pure.ts` with its own unit test (`cashier-slots.pure.test.ts`).
- Before cutover, regular bartenders ring up member, guest and cashier sales on a real till. Count wrong taps and time per sale against the old POS.
