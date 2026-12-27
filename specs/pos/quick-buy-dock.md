# Slice Spec: `pos/quick-buy-dock`

- **App:** `pos`
- **Domain:** POS
- **Wave:** 2
- **Status:** `Approved` (2026-12-27; Stage B waits for `BE-pos-quick-buy`)
- **Backend controllers:** `backend/src/controller/user-controller.ts`, `backend/src/controller/transaction-controller.ts`
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` ("Wrapped", for the consent rules), `backend/docs/content/general/2-key-workflows.md` ("POS checkout policy"), `backend/static/terms-of-service/1.0.md` (section 5)
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`. A fresh-context Nuance Auditor ran on 2026-12-27, and its confirmed findings are folded in.
- **Layout:** [POS till layout contract](../../docs/design/pos-layout.md#checkout)
- **Builds on:** [`pos/checkout`](./checkout.md) and [`pos/operator-unlock`](./operator-unlock.md)
- **Issue:** [GEWIS/sudosos#22](https://github.com/GEWIS/sudosos/issues/22)

> **Quarantine:** this spec comes from the backend sources, `docs/`, the new `apps/pos` and the maintainer's answers. No legacy code was read for it.

## 0. Intent and domain realities

A self-service till shows six picture buttons at the bottom with what this member usually buys. The goal is **muscle memory**: someone who wants their usual should find it in the same spot every time, without looking for it.

That goal decides every trade-off here (maintainer, 2026-12-27):

- **A button that stays put beats a better guess.** The question to ask is "is the product on the dock, and is it where this person last bought it?", not "is the prediction as good as it can be?".
- **The dock sits at the bottom, not on top of the grid.** A row inside the grid scrolls away. The dock stays while the member scrolls, searches or filters.
- **The product grid does not change.** Every product keeps its normal tile and place.

### What the replay showed

Past self-bought purchases were replayed in time order on an anonymized export. Each dock was predicted from earlier purchases only. The numbers are for the latest 15%. This comparison used five buttons:

| Dock | Bought product on the dock | In the spot where the person last bought it | Buttons changed per visit |
| --- | --- | --- | --- |
| Popular products only | 59% | not measured | not measured |
| Simple score, sorted again every visit | 72.9% | 57.6% | 0.70 |
| **Simple score, fixed spots (chosen)** | **72.9%** | **67.6%** | **0.19** |
| Six weighted signals, fixed spots | 75.7% | 68.3% | 0.56 |
| Trained decision trees, fixed spots | 79.9% | 69.7% | 1.09 |

- Fixed spots add 10 points. The best model adds 2 more, but changes buttons over five times as often and needs training and upkeep. So this slice uses the simple score.
- Extra protection for the leftmost button did not help. It is already the steadiest, because the first dock is ordered by score.
- The replay used purchases made without a dock. It shows that buttons stay put, not that people learn them.

The chosen method, with a different number of buttons:

| Buttons | Bought product on the dock | In the spot where the person last bought it | Buttons changed per visit |
| --- | --- | --- | --- |
| 4 | 68.7% | 64.1% | 0.15 |
| 5 | 72.9% | 67.6% | 0.19 |
| **6 (this spec)** | **75.8%** | **70.1%** | **0.21** |

## 1. User Stories (Parity Checklist)

This is new behavior, so there is no old screen to match.

- [ ] A member finds their usual products on the dock and adds one with a single tap (`S1`).
- [ ] A product on the dock keeps its spot, and a newcomer only takes the spot of the one that left (`S2`).
- [ ] The dock does not change during an order (`S3`).
- [ ] A member who did not allow extensive data processing sees the till's popular products (`S4`).
- [ ] Withdrawing that consent deletes the personal dock at once (`S5`).
- [ ] A product nobody but one or two people buy never shows up as popular (`S6`).
- [ ] A product the member cannot afford stays in its spot, dimmed (`S7`).
- [ ] Charging someone else does not reveal or change anyone's dock (`S8`).
- [ ] A till without a working dock still sells (`S9`).
- [ ] A staffed till has no dock (`S10`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | The token of the member who signed in on the till, for their own account. This is a "lesser" token, so the endpoint opts in with `restrictions: { lesser: true, own: true }`. That does not restrict full tokens, so the handler itself also requires that `token.user.id` is `:id` and `token.posId` is the point of sale asked for, and answers `403` otherwise. An admin with `get:all:Transaction`, a full token and the till's own token are all refused. | `restriction-middleware.ts:160-177`, `user-controller.ts:521-524`, `default-roles.ts:182-206` |
| **RBAC permissions** | `get:own:Transaction:*`, because a dock is a view of the person's own purchases. Every allowed type has it through the `User` role. | `default-roles.ts:70-95` |
| **Allowed `UserType`s** | Everyone who can sign in on a self-service till: `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`. An `INVOICE` account always gets the popular dock (`N4`). | `specs/pos/operator-unlock.md` section 2, `default-roles.ts:164-175` |
| **`active: false` behavior** | The backend signs them in, and the till refuses them before it shows products. The endpoint also answers `403`. Saved spots stay (`N5`). | `specs/pos/operator-unlock.md` section 2 |
| **`acceptedToS: NOT_ACCEPTED`** | The till refuses them the same way. The endpoint already answers `403 TOS_NOT_ACCEPTED`. | `restriction-middleware.ts:178-185` |
| **`deleted: true` behavior** | Their saved spots are deleted. Accounts are soft-deleted along several paths, so this happens in `closeUser`, which all of them use. | `user-service.ts:595-608` |
| **Maintenance mode (`503`)** | Selling stops, as in `pos/checkout`. | `restriction-middleware.ts` (`rejectDuringMaintenance`) |
| **Consent** | Personal purchases are used only with `User.extensiveDataProcessing`. The terms require opt-in for analyzing individual data. The server decides; the till only learns which kind of dock it got. | `backend/static/terms-of-service/1.0.md` section 5, `user.ts` (`extensiveDataProcessing`) |
| **Client-enforced-only rules** | The dock shows only when the point of sale has `useAuthentication: true`. | `specs/pos/checkout.md` section 4 |

## 3. Scope & Non-Goals

- **In scope**
  - The dock on the self-service checkout screen.
  - The backend that scores products, places them and remembers the spots.
  - The consent texts that must mention it.
- **Out of scope**
  - A dock on staffed tills, and guessing the buyer from the products ([GEWIS/sudosos#21](https://github.com/GEWIS/sudosos/issues/21)).
  - Trained models, signals per time of day, and suggestions based on similar people.
  - Letting members pin or remove products themselves.
  - Sorting the product grid by sales.

## 4. Behavior

### Which products

Every product on the current revision of the point of sale gets a score. The six highest above zero are the dock.

```text
score = own purchases + 2 x share of recent sales at this point of sale

own purchases  = sum over the person's purchases of this product:  0.5 ^ (days ago / 90)
share          = recent sales of this product / recent sales of all products here
recent sales   = sum over the sales of this product here:          0.5 ^ (days ago / 14)
```

- **Count purchases, not pieces.** Six beers in one order count once.
- **Only purchases people made for themselves count** (`from` equals `createdBy`), in both parts. Someone buying a round with your account says little about you. Guest card sales, where the till's own account is the buyer, never count.
- **Purchases on a staffed till therefore do not count**, because the cashier is `createdBy` (`N1`).
- **Own purchases count from every self-service till.** Recent sales count only this point of sale.
- **Corrected and deleted sales** change the score right away, because it is computed from the sales. Saved spots follow at the next purchase.
- **A tie** goes to the product that already has a spot, then to the lowest product id.
- **Same product in two containers:** it gets one button. The button adds it from the container the person last bought it from, if that container is still on the current revision and still holds the product. Otherwise it uses the first one in the grid. The popular dock always uses the first one in the grid.
- **Without consent** the own part is left out, and the server does not read that person's purchases for it.
- **Popular needs at least 5 different buyers** at this point of sale in the last 90 days. A product below that gets no share, although its sales stay in the total. So a quiet till cannot give away what one person buys.

### Which spot

1. **The first dock** is ordered by score, highest on the left.
2. **A product keeps its spot** for as long as it is in the top six.
3. **A returning product goes first:** it gets its last spot back when that spot is free. If two want the same spot, the highest score gets it.
4. **A newcomer takes a spot that is still free.** Nothing else moves. With several free spots, the highest score gets the leftmost.
5. **Fewer than six products** leaves the last spots empty. They are never closed up.

Personal spots belong to one person at one point of sale. Without consent, the member gets the popular dock. That dock has spots too, shared by everyone at that point of sale.

### When spots are saved

- **Reading a dock saves nothing.** The server places the top six over the saved spots and returns the result.
- **A purchase saves it.** When a member buys for themselves on a self-service till, the server saves the dock as it was just before that sale. The shared popular dock of that point of sale is saved the same way, also when the buyer has no personal dock.
- **Which sales save:** the signed-in person is both `from` and `createdBy`, their token's `posId` matches, and the point of sale revision has `useAuthentication: true`. A `posId` alone proves nothing, because staffed tills hand them out too.
- **Where:** in `TransactionService.purchase()`, registered with `afterCommit` after `createTransaction()` (`transaction-service.ts:1208`). `createTransaction()` itself also records card payments. A repeated request with the same order key returns earlier, so it saves nothing. The new sale is already visible at that point, so the score leaves it out.
- **Consent is checked again.** This work runs in the background, so consent can be withdrawn in between. The save therefore runs in its own transaction, locks the user and checks `extensiveDataProcessing`, `active` and `deleted` again, as Wrapped does (`wrapped-service.ts:175-179`). Otherwise it could bring back spots that were just deleted.
- If saving fails, the failure is logged and the sale stands.

### On the till

```text
| [Search]  [All][Beer][Snacks][Soft drinks]              (gear) |
|  +------+  +------+  +------+  +------+  +------+              |
|  | tile |  | tile |  | tile |  | tile |  | tile |   scrolls    |
|  +------+  +------+  +------+  +------+  +------+              |
| .------------------------------------------------------------. |
| | [ pic  ] [ pic  ] [ pic  ] [ pic  ] [ pic  ] [ pic  ]      | |
| |                                                            | |
+-+------------------------------------------------------------+-+
```

- **The dock** is attached to the bottom edge: a border with rounded top corners, straight sides, and no line at the bottom. It does not float, so it has no shadow and no product ever sits under it.
- **A button** shows only the product's picture, on the grey background of a tile picture. A product without a picture shows its name on at most two lines, not only its first letter.
- **No price on the button.** The member sees it on the tile, and in the order before checkout.
- **Screen readers** hear the name and price on every button. The dock itself is called "Your usuals", or "Popular here" for the popular dock. There is no visible heading.
- **Name, picture and price** come from the products the till already loaded, so they always match the grid.
- **A tap** does what a tap on the tile does: it adds one, the product flies to the order, and the button shows the border and the count of a tile in the order.
- **A product the member cannot afford** is dimmed in its spot and explains itself like a tile (`pos/checkout`, `S16`).
- **The dock is fixed from sign-in until the till locks.** Sales on another till, a new revision and the order itself do not move it.
- **A product that leaves the point of sale meanwhile** leaves an empty spot until the next sign-in.
- **Search and categories** change the grid only.
- **While it loads** six placeholders hold the spots and take no taps. If loading fails, the spots stay empty and nothing else changes. There is no error message, because the grid still has every product.
- **Charging someone else** keeps the dock of the member who signed in. It never switches to the other person's.
- **The buyer picker** covers the grid and the dock.

### Layout

These boxes join the [layout contract](../../docs/design/pos-layout.md#checkout) and `e2e/specs/pos/layout.spec.ts` in the Stage B PR.

| Control | Box on the 1280 x 1024 till |
| --- | --- |
| Dock border | x 45, y 895, 794 wide, down to the bottom edge of the card |
| Dock buttons | first one at x 55, y 907, 121 x 80, with 10 px between them |

- **The top border is level with the bottom of the order total** (895), and the buttons start level with Checkout (907). There are 12 px above and below the buttons.
- **Pictures** are at most 64 px high, so they do not touch the edges of a button.
- **Six buttons span the width of the five grid columns**, so they do not line up with the tiles. That is on purpose: the dock should not look like another row of the grid.
- **No existing control moves.** The grid's own scroll area gets shorter: three full rows stay visible and the top of the fourth shows that it scrolls.
- The space is reserved in self-service from the first frame, also for a dock that is loading, empty or failed.
- `TillMessage` now floats over this spot. On a self-service till it moves above the dock, so "€0.40 left, Cola costs €1.10" never hides the button that was tapped.
- **On the 1333 x 800 tablet** the dock has the same form at the bottom of the left pane. Its buttons are 84 px high, with 20 px below them, so three full grid rows stay visible. Its place is not locked.

### Consent

- **Withdrawing consent deletes the personal spots**, in the same database transaction. There are two ways to withdraw: `PATCH /users/:id`, and accepting new terms without the box ticked. Both already delete Wrapped (`user-service.ts:714-716,798-804`).
- **Giving consent again** starts with a new dock. It uses all past purchases, like Wrapped does.
- **Consent people already gave holds** (maintainer, 2026-12-27, `N2`). The terms they accepted cover extra functionality based on individual data (section 5). Nobody is asked again, and no new terms version is needed.
- **The descriptions must name the dock before it goes live**, in English and Dutch:

| Where | Now | Change |
| --- | --- | --- |
| Backoffice, user profile (`UserOverviewTab.tsx`, `users.overview.extensiveDataProcessing`) | Only the label "Extensive data processing" | Add a hint: "Uses this person's purchase history for statistics and suggestions at the till, such as SudoSOS Wrapped, organ rankings and their usual products." |
| Backoffice, warning when turning it off (`consentWarning`) | Only Wrapped is erased | Also name the usual products |
| Wallet profile (`privacy.consent`) and terms gate (`tos.extensiveDataProcessing`) | Statistics only | The text below |
| Wallet profile, value of the row (`dataUse.on`, `dataUse.off`) | "Wrapped and statistics on" / "off" | "Wrapped, statistics and suggestions on" / "off" |
| Wallet (`stopDescription`) and terms gate (`withdrawWarning`), before withdrawing | Only Wrapped is deleted | Also name the usual products |

  - "Allow SudoSOS to use my purchase history for statistics and suggestions at the till, such as SudoSOS Wrapped, organ rankings and my usual products."
  - "SudoSOS mag mijn aankoopgeschiedenis gebruiken voor statistieken en suggesties op de kassa, zoals SudoSOS Wrapped, orgaanranglijsten en mijn vaste producten."
- **The GDPR export** lists the saved spots.

## 5. Acceptance Scenarios

Tests live in `e2e/specs/pos/quick-buy-dock.spec.ts` and run in both POS profiles. "Bar" is a self-service till with more than ten products. Unless a story says otherwise, Mila allows extensive data processing and has €50. Purchase counts are far enough apart that popularity, worth at most 2 points, cannot change the order.

### Story S1: a regular finds their usual products and buys one with a single tap
- **Actor:** member
- **Precondition (Scenario CLI):** This week Mila bought Cola 24 times, Blond 20, IPA 16, Chips 12, Fanta 8 and Water 4 times for herself.
- **Action:** She signs in on "Bar", taps Cola on the dock, then Checkout, and waits.
- **Visible outcome:** The dock shows the pictures of Cola, Blond, IPA, Chips, Fanta and Water from left to right. Cola flies to the order, and both its button and its tile show 1.
- **Backend side effect:** One transaction with one Cola, with Mila as buyer and creator. Her six spots at "Bar" are saved.

### Story S2: a new favorite takes only the spot of the product that left
- **Actor:** member
- **Precondition (Scenario CLI):** Mila's dock from S1 is saved. Since then she bought Toastie 7 times.
- **Action:** She signs in.
- **Visible outcome:** Toastie is in the sixth spot, where Water was. The first five did not move, although Toastie may soon pass Fanta. This matters because sorting again would move products she knows by heart.
- **Backend side effect:** None. Signing in saves nothing.

### Story S3: the dock does not change during an order
- **Actor:** member, with someone else buying on another till of "Bar"
- **Precondition (Scenario CLI):** Mila's dock from S1.
- **Action:** Mila signs in, scrolls the grid, searches for "co", picks a category and adds products. Meanwhile many Toasties are sold on the other till.
- **Visible outcome:** All six buttons stay in the same place with the same products.
- **Backend side effect:** None for Mila.

### Story S4: a member who did not allow data processing sees popular products
- **Actor:** member
- **Precondition (Scenario CLI):** Robin did not allow extensive data processing, and bought Water 20 times. Each of six other people bought Cola, Blond, IPA, Chips, Fanta and Toastie here this week. Nobody else bought Water.
- **Action:** Robin signs in.
- **Visible outcome:** The dock is in the same place. It holds the six products of the others and no Water. A screen reader calls it "Popular here".
- **Backend side effect:** No spots are saved for Robin, also not after a purchase. A purchase does save the shared popular spots.

### Story S5: withdrawing consent deletes the personal dock at once
- **Actor:** member
- **Precondition (Scenario CLI):** Mila's dock from S1 is saved. Six other people bought Nachos here this week, and nothing else was bought by five or more people.
- **Action:** She turns off "Data use" on her wallet profile and signs in on "Bar".
- **Visible outcome:** The wallet warned her that her usual products would be deleted. The dock now holds only Nachos.
- **Backend side effect:** Mila has no saved spots at any point of sale.

### Story S6: what only a few people buy never shows as popular
- **Actor:** member
- **Precondition (Scenario CLI):** At "Bar", four people bought Radler often this week, and five people bought Cola once each. Robin did not allow extensive data processing.
- **Action:** Robin signs in.
- **Visible outcome:** Cola is on the dock and Radler is not, although more Radlers were sold. The other five spots are empty.
- **Backend side effect:** None.

### Story S7: a product the member cannot afford stays in its spot
- **Actor:** member
- **Precondition (Scenario CLI):** Nora's dock starts with Bitterballen (€4.25). She has €2.60 and may not go into debt.
- **Action:** She signs in and taps Bitterballen on the dock.
- **Visible outcome:** Bitterballen is dimmed in the first spot. The till says "€2.60 left, Bitterballen costs €4.25", and the message does not cover the dock. Nothing is added.
- **Backend side effect:** No transaction.

### Story S8: charging someone else does not reveal or change a dock
- **Actor:** member
- **Precondition (Scenario CLI):** Mila and Elias have different saved docks at "Bar".
- **Action:** Mila picks Elias as buyer, taps Cola on the dock and checks out.
- **Visible outcome:** The dock stays Mila's all the time.
- **Backend side effect:** One transaction with Elias as buyer and Mila as creator. The saved spots of both are unchanged, and the purchase counts for neither score.

### Story S9: a till without a working dock still sells
- **Actor:** member
- **Precondition:** The dock request fails.
- **Action:** Mila signs in and buys a Cola from the grid.
- **Visible outcome:** The dock spots are empty, no control moved, and the sale works as usual.
- **Backend side effect:** One transaction.

### Story S10: a staffed till has no dock
- **Actor:** cashier
- **Precondition (Scenario CLI):** The staffed till "Borrel", and Mila with the dock from S1.
- **Action:** The cashier picks Mila as buyer.
- **Visible outcome:** There is no dock, and the grid has its full height.
- **Backend side effect:** None. The till never asks for a dock.

## 6. API & Data Contract

### Backend change needed first

`BE-pos-quick-buy` goes to `develop` before Stage B, then `next` is synced and `@sudosos/api` regenerated. The backend PR settles names; the properties are required.

- **Endpoint:** `GET /users/:id/quick-buy?pointOfSaleId=` with the member's own till token. It replaces the endpoint proposed in [GEWIS/sudosos#22](https://github.com/GEWIS/sudosos/issues/22), which took any `userId`. The member's token must belong to that account and that point of sale (section 2).
- **Response:** `personal` (whether own purchases were used) and `spots`, the filled spots from left to right. Each has its `spot` (0 to 5), and a `containerId` and `productId` on the current revision. An empty spot is left out, so the till leaves a gap for every number that is missing.
- **Storage:** per point of sale, and per person or shared: the product, its last spot, and whether it is on the dock now. Two products never share a spot on one dock, also when the member buys on two tills at the same moment.
- **Score and placement** are pure functions with their own unit tests. The queries work on MariaDB and SQLite, and read no more history than the score needs: a purchase of two years ago counts for less than 0.004.
- **Speed:** the dock is ready within 300 ms for someone with 5,000 purchases, because the member is waiting in front of it.
- **Cleanup:** consent withdrawal (both paths), `UserService.closeUser` with `deleted`, and `deletePointOfSale` (`point-of-sale-service.ts:613`) remove the spots. Users and points of sale are soft-deleted, so a foreign key does not do it. The GDPR export includes them.
- **Docs:** `1-core-concepts.md` gets a section on the dock beside Wrapped, with the consent rules.

### Frontend

- **`packages/api/src/domains/quick-buy.ts`:** `useQuickBuy()` under the `['till-user', userId]` key, so locking removes it. It loads once per sign-in and never refetches while the member is signed in.
- **`apps/pos/src/features/checkout/`:** `components/QuickBuyDock.tsx` and `hooks/quick-buy.pure.ts`, which joins the spots with the loaded products. The dock is part of the checkout feature, because features may not import each other.
- **Tile parts** that the dock shares (picture, border, count, dimming) move out of `ProductGrid.tsx`, so both look the same.
- **Texts:** `checkout.quickBuy.*` in the POS, and the consent texts in `packages/auth`, `apps/wallet` and `apps/backoffice`.
- **Scenario CLI:** `backend/cli/scenario/pos-quick-buy-dock.ts`, for purchases with a chosen buyer, creator, product, count and age.

## 7. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | What a member drinks at a staffed borrel has the cashier as `createdBy`, so it never reaches their dock (`transaction.ts`, "From vs. createdBy"). | Leave it out, as in the replay. | Approved (2026-12-27): leave these purchases out. |
| `N2` | People who already allow data processing agreed to a text about "statistics" (`packages/auth/src/locales/en.json:56`). The terms do mention "extra functionality" (section 5). | Their consent holds under the terms, so they get a personal dock at once. The descriptions are updated first (section 4, Consent). | Approved (2026-12-27): the consent holds; update the descriptions, also on the user profile in the backoffice. |
| `N3` | Bystanders can see a member's usual products on the screen. `pos/checkout` `N2` limits history on staffed tills for that reason. | Accept it: a self-service till already shows the member's own purchases, and locks after 30 seconds. | Approved (2026-12-27): show it on self-service tills. |
| `N4` | An `INVOICE` account cannot give consent itself (`default-roles.ts:164-175`), and several people may use it. | Popular dock only, also when an admin turned the setting on. | Approved (2026-12-27): popular dock only. |
| `N5` | Someone who becomes inactive keeps their account, and may come back (`user-service.ts:595-612`). | Keep their spots. Only withdrawing consent or deleting the account removes them. | Approved (2026-12-27): keep the spots. |

**Decided by the maintainer on 2026-12-27:** the dock sits at the bottom, attached to the edge with a border that is rounded on top, six products, pictures only, the simple score, fixed spots, and personal docks only for people who allow extensive data processing.

## 8. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-27).
- [x] All `N*` questions are resolved (2026-12-27).
- [ ] This spec is merged on `next`.
- [ ] `BE-pos-quick-buy` shipped on `develop`, synced to `next`, and `@sudosos/api` regenerated.
- [ ] `e2e/specs/pos/quick-buy-dock.spec.ts` covers `S1` to `S10` under `pos-screen` and `pos-tablet`, with production roles.
- [ ] The dock boxes are in `docs/design/pos-layout.md` and `e2e/specs/pos/layout.spec.ts`, in English and Dutch, for a dock that is loading, full, partly empty and failed.
- [ ] Unit tests cover the score, the placement rules and joining spots with products.
- [ ] Backend tests cover: a full token, another person's token, another till's token and the till token are refused; a repeated request saves nothing; withdrawing consent right after a sale leaves no spots.
- [ ] Stories cover every state of the dock, and loading and loaded have the same size.
- [ ] Every description in section 4 (Consent) is updated in English and Dutch, no later than the dock itself.
- [ ] `pnpm check` and `pnpm verify pos/quick-buy-dock` pass, with proof screenshots.
- [ ] GitHub Project Draft card moved to `In Review`.

**After launch:** compare how many self-service purchases start from the dock with the replay. The till can count this without storing who tapped.

## 9. Backend Defects Observed

| ID | Tier | Defect & Evidence | Action |
|---|---|---|---|
| `BE-pos-quick-buy` | Blocker | No endpoint gives a member's usual products or remembers their spots. | Build on `develop` before Stage B. |
