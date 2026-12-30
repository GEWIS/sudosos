# Slice Spec: `pos/checkout`

- **App:** `pos`
- **Domain:** POS
- **Wave:** 2
- **Status:** `Implemented` (Stage B, 2026-12-25, PRs #792, #794, #799, #808; `S1`-`S17` in `e2e/specs/pos/checkout.spec.ts`)
- **Backend controllers:** `backend/src/controller/transaction-controller.ts`, `backend/src/controller/point-of-sale-controller.ts`, `backend/src/controller/user-controller.ts`, `backend/src/controller/balance-controller.ts`, `backend/src/controller/terminal-payment-controller.ts`, `backend/src/service/websocket-service.ts`
- **Domain docs:** `backend/docs/content/general/2-key-workflows.md` ("POS checkout policy", "Terminal Payment"), `backend/src/entity/transactions/transaction.ts`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor run on 2026-12-24. Its confirmed findings are folded in.
- **Layout:** [POS till layout contract](../../docs/design/pos-layout.md#checkout)
- **Builds on:** [`pos/till-pairing`](./till-pairing.md) and [`pos/operator-unlock`](./operator-unlock.md)

> **Quarantine:** this spec comes from the backend sources, `docs/`, the reference captures and the maintainer's answers. At the maintainer's request (2026-12-27), the legacy code was read for one behavior, the category a till opens on (`N9`). No code was copied.

## 0. Intent and domain realities

The same screen serves two situations that need opposite things.

- **Self-service** (`useAuthentication: true`): a member buys for themselves, a few times an evening. The till may be playful, and a short countdown catches mistakes.
- **Staffed** (`false`): a cashier rings up sale after sale for other people. Anything that moves or waits is in the way. What matters is finding the buyer and knowing what was already entered.

What shaped the rest:

- **Two tills work side by side on one point of sale.** The association bar does this (maintainer, 2026-12-24). As people drink, nobody remembers whether a round was already entered, or on which till. Both tills must show every sale of either one, live.
- **A sale does not record which device made it.** It holds the buyer, the cashier, the time and the products. The till can show those, but not "left till" or "right till".
- **A staffed sale involves three people.** `from` is the buyer, `createdBy` is the cashier picked for this sale, and the request carries the token of whoever opened the till. Both the cashier and the opener must be authorised (`transaction-service.ts:407-465`).
- **The till's own token cannot record a balance sale**, because its role has no `create` on `Transaction` (`default-roles.ts:177`). It can read the point of sale's sales and follow them live.
- **An order keeps the prices it started with.** The server accepts an older revision of a point of sale as long as nothing in it was deleted (`transaction-service.ts:516-535`).
- **Nothing on the server stops a repeated request.** If the answer to a sale is lost, sending it again charges the buyer twice (`BE-transaction-idempotency`).

## 1. User Stories (Parity Checklist)

- [x] A member buys products on a self-service till, with a countdown they can stop (`S1`, `S2`).
- [x] A cashier charges a member and the sale is recorded the moment they tap their own name (`S3`).
- [x] Two tills on one point of sale show each other's sales within a second (`S4`), also after a lost connection (`S5`), and follow corrections (`S6`).
- [x] A cashier finds the right buyer quickly and sees what that person last bought here (`S7`, `S8`).
- [x] The order panel shows the till's sales, then the buyer's, then the order (`S9`).
- [x] A lost answer never charges someone twice (`S10`).
- [x] A cashier sees that a buyer is under 18, and can still sell to them (`S11`).
- [x] A sale the buyer cannot pay is refused (`S12`).
- [x] Someone who may not go into debt cannot add what they cannot pay (`S16`).
- [x] A member charges someone else from a self-service till (`S13`).
- [x] A guest without an account pays by card on a staffed till (`S14`).
- [x] A sale is heard: one sound when it is recorded, another when it fails (`S15`).
- [x] A till opens on the drinks that may be served now (`S17`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Reading the till, its sales and live updates: till token. Recording a balance sale: the token of the member who signed in, or of whoever opened the staffed till. Card payments: till token. | `transaction-controller.ts:204`, `terminal-payment-service.ts:140` |
| **RBAC permissions** | `create:<relation>:Transaction:*` for the person (`Buyer` own, `AuthorizedBuyer` all). `get:own:Transaction:*` and `get:all:Balance:*` for the till. `create/get/cancel:own:TerminalPayment:*` for card payments. | `default-roles.ts:159,177` |
| **Allowed `UserType`s** | Buyers: `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`. Never an organ, an integration account or a seller in the same order. | `transaction-service.ts:473-514` |
| **`active: false` behavior** | Cannot buy and cannot be the cashier. The picker leaves them out. | `transaction-service.ts:473-514` |
| **`acceptedToS: NOT_ACCEPTED`** | Same: the server refuses with `400 INVALID_TRANSACTION`, without the reason. The picker shows them as "Cannot buy: terms not accepted". | `transaction-service.ts:473-514` |
| **`deleted: true` behavior** | Not in the picker. Still named in the history. | `transaction-service.ts:473-514` |
| **Maintenance mode (`503`)** | Selling stops with the notice from `pos/till-pairing`. A staffed till keeps its order; a self-service till locks. | `restriction-middleware.ts` (`rejectDuringMaintenance`) |
| **Client-enforced-only rules** | The "-18" mark, which informs and never blocks (`BE-10`, by design). Which banners are current. | `docs/backend-nuance-audit.md` section 3 |

## 3. Scope & Non-Goals

- **In scope**
  - Products, search, categories, the order, checkout in both modes.
  - The buyer picker, the cashier picker, the lock button.
  - The live history and the connection behind it.
  - Guest card payments, as the last Stage B PR.
- **Delivery (maintainer, 2026-12-24):** three Stage B PRs, so the open backend fixes only hold back what needs them.
  1. Balance sales: `S1` to `S12`, `S15` and `S16`. A self-service till does not show the button to charge someone else yet.
  2. Charging someone else on a self-service till: `S13`. Needs `BE-recently-charged-members`.
  3. Guest card payments: `S14`. Needs `BE-terminal-cancelled-relation`. Until then the card button is not shown.

  The new POS does not replace the old one before all three are merged.
  - Sounds, the fly-to-order animation, banners on the locked self-service screen.
- **Out of scope**
  - Building the ranked buyer search ([issue 26](https://github.com/GEWIS/sudosos/issues/26), `BE-pos-user-search`). This slice uses it.
  - Guessing the buyer from the products ([issue 21](https://github.com/GEWIS/sudosos/issues/21)) and suggesting products, which [`pos/quick-buy-dock`](./quick-buy-dock.md) covers.
  - Correcting or deleting a sale on the till. That needs a full token and happens in `backoffice/transactions-transfers`.
  - Topping up on the till.
  - Selling while offline.

## 4. Behavior

### What differs per mode

| | Self-service | Staffed |
| --- | --- | --- |
| Buyer at the start | The member who signed in | No one |
| Product flies to the order | Yes | Never |
| Countdown | 3 seconds, can be stopped | None |
| Who records the sale | The member | The name tapped in the cashier picker |
| After a sale | Locks | Back to "no one", ready for the next order |
| Bottom-right button | Sign out | Card payment |
| Idle lock | 30 seconds, counted down on the [Sign out button](./operator-unlock.md#idle-lock-and-its-timer) | None |

### Products

- Tiles show image, name and price, and "PROMO" for a `featured` product. They are sorted by name, with `preferred` products first. The order never depends on sales.
- A tap adds one. Taps are never dropped, also not during an animation, a history update or a reload of the till's products.
- A category button filters; tapping it again shows everything. Search filters on name and closes with one tap.
- **The category a till opens on** (`N9`):

  | Till | Opens on |
  | --- | --- |
  | At most 15 different products | All |
  | Staffed, at any time | The category in `openingCategories.fromAlcoholTimeId` |
  | Self-service, before alcohol time | The category in `openingCategories.beforeAlcoholTimeId` |
  | Self-service, from alcohol time until midnight | The category in `openingCategories.fromAlcoholTimeId` |

  - Both come with the point of sale and are the same for every till. An administrator sets them in the backoffice ([`server-settings`](../backoffice/operations/server-settings.md)). The till opens on All when the category is not set, or when it sells nothing in it.
  - It chooses at each sign-in, and on a staffed till also after each recorded sale. It never switches while someone is ordering.
  - The alcohol time of today comes from `https://infoscherm.gewis.nl/backoffice/api.php?query=alcoholtijd`, a plain `HH:MM`. A paired till asks at startup and every hour. Without a usable answer within 10 seconds it uses 16:30.
  - The till shows no warning about the alcohol time. The old one was often wrong when infoscherm did not answer.
  - Developer options shows the time in use, whether it is the default, and what infoscherm answered: the status, the text and when, or why there was no answer.
- The same product in two containers is two order lines, because the money goes to another seller.
- **Prices change only between orders.** The till reloads its products every minute. While an order has products, the grid and the order stay on the revision they started with, and the new one takes over when the order is empty.
- **A switch between staffed and self-service** also waits until the order is empty and no sale is running. The till then drops the signed-in person and shows the keypad. An open order is judged by the mode it started in, because the server uses the revision it is sent (`transaction-service.ts:438,516-535`).
- If a product, container or the point of sale was deleted meanwhile, the sale fails with `INVALID_TRANSACTION`. The till reloads, takes out what is gone, says which lines, and does not try again by itself.

### Animation

- On a self-service till the product image flies from its tile to its order line in about 500 ms. The line and the total change at the tap, not when the image lands.
- Several flights may overlap. A flight never catches a tap.
- There is no flight on a staffed till, nor with reduced motion.

### Order panel

The panel shows one of three things (maintainer, 2026-12-24):

| State | Panel shows |
| --- | --- |
| No products, no buyer | Recent sales of this point of sale, live |
| No products, a buyer | Recent sales to that buyer, live |
| Products | The order |

- A sale in the history shows the time, the buyer, the cashier, the total and the products with their amounts. The newest is on top. Sales of today show only the time; older ones also show the date.
- A guest sale says "Card payment" instead of a name. The till recognizes it by its buyer, the account of the point of sale, so it reads the same live and after a reload.
- On a self-service till the buyer's history holds all purchases of the signed-in member, asked with `fromId` because the endpoint otherwise adds sales they earned from (`transaction-service.ts:1005-1010`). It loads at sign-in and follows sales on this point of sale live; purchases elsewhere appear at the next sign-in. When a self-service member picks someone else to charge and the order is still empty, the panel does not show that other person's history; it shows an empty order for them instead. On a staffed till it holds only that buyer's purchases at this point of sale, because bystanders can see the screen (`N2`).
- A new sale slides in on top without moving any button. If the person has scrolled down, the list keeps its place and shows "1 new sale".

### Finding a buyer

A cashier usually taps the products first, so the order covers the history. The picker therefore has to answer both "who is this?" and "did I already enter this?".

```text
+--------------------------------------------------------------+
| [X] [ eli           ] [Select no one]                        |
|                                                              |
|  Elias de Wit  "Eli"          13   2 min ago  3x Cola Zero   |
|  Elisa Bos                    14   25 min ago 1x Blond       |
|  Eline Bakker                 12   last week                 |
+--------------------------------------------------------------+
```

- **Before typing** it lists the latest buyers at this point of sale, newest first. The sales of the other till count too.
- **While typing** the server ranks the results by name match combined with recent and frequent purchases here, so regulars can pass a slightly better name match while a complete name or exact member number always comes first. Every typed word must match. Small typos and missing accents are fine. Email is not searched.
- **A row** shows the name, nickname, member number, a "-18" mark for someone under 18, and the latest sale here: how long ago, what and by whom. A sale of the last ten minutes stands out.
- **Rows never move under a finger.** A live sale updates the text in its row. The order of the rows changes only when the search text changes.
- An answer to an older search text never replaces a newer one.
- **No balance, debt or fines in the list.** Someone who has not accepted the terms is shown dimmed with the reason, and cannot be picked. Inactive people are not listed.
- The keyboard focus is in the search field when the picker opens. Closing the picker keeps the order and the buyer.
- Picking someone shows their name on the buyer button and their balance after this sale next to the total, as today.

**On a self-service till** the signed-in member can also charge someone else, with the same picker. Before typing, every member who may charge others sees the people they charged before (`GET /users/recently-charged`, `N8`, `BE-recently-charged-members`), without themselves and without inactive accounts. Typing searches with the till token (`GET /users/search`, without `pointOfSaleId`). It does **not** show anyone's latest sale, and no balance after picking someone else, because a member may not see those. "Select no one" switches the buyer back to the signed-in member. The button to pick someone else is hidden without `create:all:Transaction`, which an `INVOICE` account does not have (`default-roles.ts:159`).

### Lock button

On a staffed till, locking a buyer sets them as the till's fallback buyer after every sale instead of going back to "no one" (for example, an invoice account sponsoring a borrel, or one person paying for a whole table). Switching to another buyer or clearing to "no one" keeps that locked fallback and shows a subtle indicator in the order header; after the sale finishes, the till returns to the locked buyer. Tapping the lock button while on another buyer or "no one" returns straight to the locked buyer, and tapping it while on the locked buyer unlocks it.

### Checkout, self-service

1. Checkout starts a countdown from 3 in the button. The order cannot change meanwhile.
2. Tapping the button again stops the countdown and returns to the order (`N3`).
3. At zero the sale is sent. The idle lock waits until there is an answer, and its timer is hidden meanwhile.
4. On success: the sound, a short confirmation, and the till locks. The answer holds no balance, so the confirmation shows the new balance only once it is loaded.

Signing out during the countdown cancels it. Once the sale is sent, it cannot be stopped.

### Checkout, staffed

1. With no buyer the button reads "Charge someone" and opens the buyer picker.
2. With a buyer it reads "Checkout" and opens the cashier picker. Names sit at the fixed places of the layout contract.
3. **Tapping a name records the sale at once.** There is no countdown and no confirmation.
4. From that tap until the answer, every further tap on a name is ignored, so a double tap is one sale.
5. On success: the sound, and an empty order for "no one". The sale appears in the history straight away.

The cashier picker lists `GET /points-of-sale/:id/associates`. It leaves out `owner`, which is the organ itself, and shows someone who is both a member and a cashier once, at their member place. An inactive associate, or one who has not accepted the terms, makes the sale fail, and some people who may sell are missing from the list (`BE-pos-associates-eligibility`).

### When a sale fails

| Case | What the till does |
| --- | --- |
| `409 INSUFFICIENT_BALANCE` | "Elias does not have enough balance." Keeps the order. |
| `403 NOT_POS_CASHIER` | "This sale was not allowed for Alice or for who opened the till." Back to the cashier picker, with a button to sign in on the till again. The answer does not say which of the two it was (`transaction-service.ts:454-462`). |
| `403 TOS_NOT_ACCEPTED` | The person whose token is used must accept new terms first. Says so with the text of `pos/operator-unlock`. Staffed: asks for another sign-in and keeps the order. Self-service: locks. |
| `400 INVALID_TRANSACTION` | Reloads products and buyer and says what changed. If nothing did: "This sale was refused. The buyer, the cashier or a seller may be inactive or may not have accepted the terms." Keeps the rest of the order. |
| `403 INVALID_POS_TOKEN`, `403 POS_REQUIRES_AUTHENTICATION`, another `403`, or `401` | Staffed: asks for a sign-in and keeps the order. Self-service: locks. |
| `503` | Maintenance notice; staffed keeps the order. |
| No answer, or `500` | See below. |

**No answer.** The till cannot know whether the sale was saved. It says "Checking whether the transaction was completed" and sends the same request with the same order key every 3 seconds until it gets an answer. The server then returns the first sale or records it once. Nobody can start a new order on that till meanwhile.

- **Staffed:** a `401` while checking asks for a sign-in and goes on with the same key, whoever signs in. "Stop checking" says to look in the history first and clears the order.
- **Self-service:** after 15 seconds the till locks and says "We could not confirm your purchase. Look on the website before you try again." (`N7`)
- **After a reload** the order and its key are gone. The history shows whether the sale was saved.

**The order key** is made when an order gets its first product. It belongs to exactly one request: any change to the products, the buyer or the cashier makes a new key, but never while the till is checking.

### Warnings before checkout

- **Under 18** (`ofAge: false`) is only shown, never enforced (maintainer, 2026-12-24). Someone under 18 may be buying alcohol for someone else.
  - A staffed till shows a "-18" mark in the buyer picker, and next to the picked buyer in the space reserved in the order header. A screen reader hears "Under 18".
  - A self-service till shows no mark.
  - No product is dimmed or refused because of age.
- **Someone who may not go into debt** (`canGoIntoDebt: false`) cannot add a product that costs more than they have left (maintainer, 2026-12-24).
  - Once the buyer is known, tiles and plus buttons they cannot afford are dimmed. They keep their place. A tap adds nothing and says why: "€0.40 left, Cola costs €1.10".
  - What is left is the balance minus the order, so removing a product makes others available again.
  - While the balance is loading or failed to load, nothing is dimmed and the check at checkout decides.
  - This check only runs when the till may show that buyer's balance (a staffed till, or a member buying for themselves on a self-service till). When a self-service member charges someone else, nothing is dimmed and the server check at checkout decides, so the other person's balance is never revealed.
  - **Picking the buyer after the products** can still give an order they cannot pay. The till keeps the order, says how much is missing and refuses Checkout until enough is removed or someone else is picked.
  - The server checks again, because the balance can change on another till (`S12`).
- **Going into debt** is allowed for others and shows the negative balance in the warning color.
- None of these move the order lines.

### Live updates

- The till joins `pos:{id}:transactions` with its own token and shows every sale, change and deletion of the point of sale.
- **Join first, then load.** The till loads the list after the server confirms it joined, and merges by sale id. Its own sale arrives twice, as the answer and as an event, and shows once.
- **After every reconnect it loads the list again**, because missed events are not sent later.
- When it is not joined, the history says "Not live" with the time of the last update, and loads the list every 10 seconds until it is. Selling goes on as long as requests succeed.
- When the till token is renewed, the connection is made again with the new one. It cannot wait for a disconnect: a connection stays open after its token expired, and the server silently takes it out of the room at the next event, which is lost (`websocket-service.ts:501-506,647-651`).
- The picker's latest sales use the same updates.

### Bad connection

A till that cannot reach SudoSOS shows the notice from [`pos/till-pairing`](./till-pairing.md) within 30 seconds, also when requests get no answer at all. Tests: `e2e/specs/pos/bad-connection.spec.ts`.

- **Behind the notice** the till keeps the order, the buyer, the locked buyer and the message about the last sale. They are back when the connection is.
- **A message about a sale on a staffed till** counts its 5 seconds only while it can be seen. A sale confirmed during an outage is therefore still announced.
- **While a sale is being checked** the check stays on screen instead of the notice. On a staffed till it also says "No connection. This continues by itself."
- **During a guest card payment** the payment also stays on screen, and says "No connection. If the guest pays, this shows by itself." "Try again" is disabled, because it cannot reach the reader. "Cancel" still works: the till keeps checking until it knows whether the card was charged.
- **The buyer picker** waits 5 seconds for an answer and tries three times. Then it offers "Try again".

### Sounds

- One sound for a recorded sale and a clearly different one for a failed sale, in both modes (maintainer, 2026-12-24). It plays when the server has answered, never at the tap. Stage B may copy the original sound files from legacy `frontend/` as an approved one-time exception (`N1`).
- A sale made on the other till makes no sound.
- A browser only allows sound after a touch. The sign-in counts as that touch. If a sound cannot play, the sale goes on.
- Every sound comes with a visible message.

### Guest card payment

1. With an order and no buyer on a staffed till, the card button opens the cashier picker, then sends the amount to the card reader.
2. The dialog follows the payment: sending, waiting for the card, paid, declined, cancelled. It uses the room `terminal_payment:{id}:updates` and asks for the state every 5 seconds as well.
3. Declined offers "Try again" on the same payment, and "Cancel". The mark, amount and text keep their place when the state changes.
4. Cancel keeps the order. **If cancelling fails for any reason, the card may have been charged just before.** The till then loads the payment and keeps following it until it is `paid` or `cancelled`. The server answers `409` or `500` in that case, depending on timing (`terminal-payment-controller.ts:313-330`, `terminal-payment-service.ts:355-366`). When that is still not known after 60 seconds, "Try again" and "Cancel" come back.
5. The order is cleared only when the state is `paid`. The till then returns to the products at once and says "Card payment received: €13.35" for 5 seconds or until the next product, like a balance sale. When the cashier had tried to cancel, a full screen says that the card was charged anyway. It stays until they tap "Done", so the guest is not charged twice.
6. An order that is refused with `400` is handled like a refused balance sale: the till reloads its products, takes out what is gone and says which.
7. After a reload during a payment, the till does not know about it any more. The sale still appears in the history when it is paid.

If the reader is busy (`409 TERMINAL_UNAVAILABLE`) or gone (`404 TERMINAL_NOT_FOUND`), the dialog says so and offers another try. If the reader loses its connection the payment stays `processing`, so "Try again" and "Cancel" appear after 60 seconds. The card button is hidden when the server has card payments off, because the endpoints then do not exist (`index.ts:266-270`), or when there is no reader. When loading the readers fails, the till asks again every 10 seconds and keeps the readers it already knew. A request about a payment gives up after 15 seconds.

With one reader the till uses it. With more, it asks once and remembers the choice on this device (`N6`).

### Banners

While a self-service till is locked and nobody has touched it for 30 seconds, it shows the current banners from `GET /public/banners`: active, with an image, and today between start and end date. The endpoint returns all banners in pages, so the till loads every page and picks. Each shows for its own `duration`. Any touch or key returns to the keypad, and that first touch does nothing else. Tapping an NFC card signs the member in directly, without a second tap. A staffed till shows no banners.

## 5. Acceptance Scenarios

Tests live in `e2e/specs/pos/checkout.spec.ts` and run in both POS profiles, unless a story says otherwise. "The two tills" are two browser contexts paired to the same point of sale. The staffed point of sale is "Borrel", owned by the committee "Borrelcommissie", with cashiers Alice and Bob.

### Story S1: a member buys products and the till locks behind them
- **Actor:** member
- **Precondition (Scenario CLI):** Mila has €10 and signs in on the self-service till "Bar". Cola costs €1.10.
- **Action:** She taps Cola twice, then Checkout, and waits.
- **Visible outcome:** The Cola flies to the order. The total is €2.20 and "after purchase" is €7.80. The button counts down from 3, the sale is confirmed and the keypad returns.
- **Backend side effect:** One transaction of €2.20 with Mila as buyer and creator. Her balance is €7.80.

### Story S2: stopping the countdown records nothing
- **Actor:** member
- **Precondition (Scenario CLI):** As in S1.
- **Action:** Mila taps Checkout, and taps the button again after one second.
- **Visible outcome:** The order is still there and she can change it.
- **Backend side effect:** No transaction after five seconds.

### Story S3: a cashier's tap records the sale at once, and only once
- **Actor:** cashier
- **Precondition (Scenario CLI):** "Borrel" was opened by Bob. Elias has €20.
- **Action:** Alice taps three products, picks Elias, taps Checkout and double-taps her own name.
- **Visible outcome:** No countdown and no flying product. Within a second the order is empty, the buyer is "no one" and the sale is on top of the history: "Elias, by Alice".
- **Backend side effect:** Exactly one transaction, with Elias as buyer and Alice as creator, although the request carried Bob's token.

### Story S4: two tills on one point of sale show each other's sales
- **Actor:** two cashiers
- **Precondition (Scenario CLI):** The two tills show the history of "Borrel".
- **Action:** Alice records a sale for Elias on the first till.
- **Visible outcome:** Within a second the second till shows it on top, with products and cashier, without a reload and without a sound. Each till shows it once.
- **Backend side effect:** One transaction.

### Story S5: a till that lost its connection catches up
- **Actor:** cashier
- **Precondition:** The live connection of the second till is cut. This matters because the server does not send missed events again.
- **Action:** Two sales are recorded on the first till, then the connection returns.
- **Visible outcome:** The second till says "Not live" while it is cut. Afterwards it shows both sales in the right order, and the notice is gone.
- **Backend side effect:** None.

### Story S6: a corrected or deleted sale changes on both tills
- **Actor:** admin, with both tills open
- **Precondition (Scenario CLI):** Elias bought 3 Cola Zero and Mila 1 Blond.
- **Action:** The admin changes the 3 to 2 and deletes Mila's sale.
- **Visible outcome:** Both tills show 2 Cola Zero with the new total, and Mila's sale disappears.
- **Backend side effect:** One corrected and one deleted transaction.

### Story S7: the cashier sees that a round was already entered
- **Actor:** cashier at the second till
- **Precondition (Scenario CLI):** Two minutes ago the first till recorded 3 Cola Zero for Elias.
- **Action:** Bob enters 3 Cola Zero and opens the buyer picker without typing.
- **Visible outcome:** Elias is on top with "2 min ago, 3x Cola Zero, by Alice". Bob closes the picker. The order is unchanged.
- **Backend side effect:** No new transaction.

### Story S8: the most likely buyer comes first, despite a typo
- **Actor:** cashier
- **Precondition (Scenario CLI):** "Zoë Jansen" bought here yesterday. "Zoe Janssens" never did. "Anna de Jong" has a `zoe` in her email address. "Zoran" is inactive.
- **Action:** The cashier types "zoe jansn".
- **Visible outcome:** Zoë Jansen is first and Zoe Janssens second. Anna and Zoran are not listed. A sale recorded meanwhile does not move the rows.
- **Backend side effect:** None.

### Story S9: the order panel goes from the till's sales, to the buyer's, to the order
- **Actor:** cashier
- **Precondition (Scenario CLI):** Elias bought at "Borrel" and at another point of sale. Mila bought at "Borrel".
- **Action:** The cashier picks Elias, then adds a product, then removes it.
- **Visible outcome:** First the sales of both people. After picking Elias, only his sales at "Borrel". With a product, only the order. After removing it, his sales again.
- **Backend side effect:** None.

### Story S10: a lost answer does not charge anyone twice
- **Actor:** cashier
- **Precondition:** The server records the sale, but its answer never reaches the till.
- **Action:** Alice records a sale of €5 for Elias, and the connection returns.
- **Visible outcome:** The till says it is checking. It then confirms the sale, plays the sound once and empties the order.
- **Backend side effect:** Exactly one transaction of €5, although two requests arrived.

### Story S11: a cashier sees that a buyer is under 18 and can still sell alcohol
- **Actor:** cashier
- **Precondition (Scenario CLI):** Robin is under 18 and Elias is not. The order holds a Blond. This matters because Robin may be buying it for someone else.
- **Action:** The cashier opens the buyer picker, picks Robin and records the sale.
- **Visible outcome:** Robin has a "-18" mark in the list and in the order header, and Elias has none. The order lines did not move. The sale is recorded without a warning.
- **Backend side effect:** One transaction with the Blond, and Robin as buyer.

### Story S12: someone who may not go into debt cannot spend more than they have
- **Actor:** cashier, with Nora buying on the other till
- **Precondition (Scenario CLI):** Nora has €6 and may not go into debt. The first till shows an order of €5.60 for her.
- **Action:** The second till records €3 for Nora. The first till then records its order.
- **Visible outcome:** The first till says Nora does not have enough balance and keeps the order. This matters because the balance on screen was enough when she was picked.
- **Backend side effect:** One transaction of €3. The second request answered `409 INSUFFICIENT_BALANCE`.

### Story S13: a member charges someone else without seeing what they bought
- **Actor:** member on a self-service till
- **Precondition (Scenario CLI):** Mila is an ordinary member outside every organ, and she charged Elias before. Elias bought something an hour ago and may not go into debt.
- **Action:** Mila opens the buyer picker, picks Elias before adding a product, adds a product and checks out.
- **Visible outcome:** Elias is in her recently-charged list without his latest sale. With an empty order the panel does not show his purchases, his balance is never shown and no tiles are dimmed by his balance. The countdown runs as usual, and the till locks.
- **Backend side effect:** `GET /users/recently-charged` answers `200` for an ordinary member. A transaction with Elias as buyer and Mila as creator.

### Story S14: a guest pays by card after a declined attempt
- **Actor:** cashier with a guest
- **Precondition (Scenario CLI):** "Borrel" has one simulated card reader that declines the first card.
- **Action:** The cashier enters €13.35, taps the card button and their name, and tries again after the refusal.
- **Visible outcome:** The dialog shows the refusal. Once it is paid, the products return and a message says "Card payment received: €13.35". The order empties only then. Both tills show "Card payment, €13.35".
- **Backend side effect:** One transaction on the account of the point of sale, whose balance did not change.

### Story S15: a sale can be heard
- **Actor:** cashier
- **Precondition (Scenario CLI):** The two tills are open. The test counts sounds, because a browser test cannot hear them.
- **Action:** One sale succeeds and one is refused on the first till.
- **Visible outcome:** The first till plays the success sound once and the failure sound once, each after the answer. The second till plays nothing.
- **Backend side effect:** One transaction.

### Story S16: someone who may not go into debt cannot add what they cannot pay
- **Actor:** member on a self-service till, then a cashier
- **Precondition (Scenario CLI):** Nora has €2.60 and may not go into debt. Cola costs €1.10, Apple Juice €1.55.
- **Action:** Nora signs in, adds two Colas and taps Apple Juice. She removes one Cola and tries another Cola. Later a cashier enters four Colas and then picks Nora.
- **Visible outcome:** After two Colas (€2.20) both products are dimmed, and the tap says she has €0.40 left. With one Cola removed she can add another. The cashier's order stays complete, says €1.80 is missing, and cannot be checked out.
- **Backend side effect:** No transaction.

### Story S17: a till opens on the drinks that may be served now
- **Actor:** member on a self-service till, then a cashier
- **Precondition (Scenario CLI):** The till has 17 products, five of them in "Alcoholic" and five in "Non-alcoholic". The server settings open tills on "Non-alcoholic" before alcohol time and on "Alcoholic" from then. The test answers in place of infoscherm.
- **Action:** Mila signs in on a self-service till before alcohol time, and again after it. Bob signs in on a staffed till before alcohol time. Bob also signs in while infoscherm does not answer. Both hold the Settings button to open Developer options.
- **Visible outcome:** Mila first sees the non-alcoholic drinks, later the alcoholic ones. Bob sees the alcoholic drinks. Developer options quotes the answer of infoscherm to Mila's till, and tells Bob that there was none and that 16:30 is used.
- **Backend side effect:** None.

## 6. API & Data Contract

### Backend changes needed first

These go to `develop` before the Stage B PR that needs them (section 3, Delivery). The first five shipped in #733 and #742 to #745. The backend PRs settle names and fields; the properties are required.

| ID | Needed |
|---|---|
| `BE-transaction-idempotency` | `POST /transactions` accepts a unique key per order. The key belongs to the point of sale, not to the caller, so another sign-in can finish the check. The same key and the same order returns the first sale and records nothing. The same key with another order answers `409`. A refused request does not use up the key. This holds for two requests at the same time and is enforced in the database. |
| `BE-transaction-live-updates` | Events for a corrected and a deleted sale, sent after commit to the same rooms as `transaction:created`. A correction that changes the buyer reaches both buyers. Each event carries something that shows which version of a sale is newer. |
| `BE-websocket-join-ack` | The server confirms that a client joined a room, says why it did not, and says so when it removes a client from a room. |
| `BE-pos-transactions-products` | `GET /points-of-sale/:id/transactions` can include the products and filter on the buyer. `GET /users/:id/transactions` can include the products. |
| `BE-pos-user-search` | `GET /users/search` from issue 26, usable with the till token, with the latest sale here and whether the person can buy. |
| `BE-recently-charged-members` | `GET /users/recently-charged` checks `create:all:Transaction` instead of `get:all:User`, filters `buyer.active = true`, leaves out the caller (`t.fromId != :createdById`), and includes `acceptedToS`. |
| `BE-terminal-cancelled-relation` | `TerminalPayment.isRelatedToUser` still recognizes the point of sale account after cancellation removes `temporaryTransaction` (for example via `stripePaymentIntent.user`), so the till can read `cancelled` via `GET /terminal-payments/:id` and receive its WebSocket event. Required before the third Stage B PR (guest card payments). |

### Endpoints

| Endpoint | Token | Use |
|---|---|---|
| `GET /points-of-sale/:id` | Till | Containers, products, revision |
| `GET /points-of-sale/:id/associates` | Till | Cashier picker |
| `GET /points-of-sale/:id/transactions` | Till | History of the till and of a buyer here |
| `GET /users/search` | Till | Buyer picker |
| `GET /users/recently-charged` | Person | Buyer picker, self-service |
| `GET /users/:id/transactions` | Person | Own history, self-service |
| `GET /balances/:id` | Till | Balance of the picked buyer |
| `GET /users/:id` | Till | `ofAge` and `canGoIntoDebt` of the picked buyer |
| `POST /transactions` | Person | Record a sale |
| `POST /terminal-payments`, `/:id/start`, `/:id/cancel`, `GET /:id`, `GET /terminals` | Till | Guest card payment |
| `GET /public/banners` | None | Banners |
| `GET https://infoscherm.gewis.nl/backoffice/api.php?query=alcoholtijd` | None | Alcohol time of today, outside the SudoSOS API |

### Frontend

- **`packages/api/src/live/`:** `live-client.ts` and `live-provider.tsx` own one WebSocket client for all apps, with `useLiveRoom(room, handlers)`. Rooms and events are typed; no app imports `socket.io-client`.
- **`packages/api/src/domains/pos-sales.ts`, `pos-sales.pure.ts`, `record-sale.ts`:** `usePosSales()`, `useBuyerSales()`, `useBuyerSearch()`, `useTillBuyer()`, `useCashiers()`, and `useRecordSale()`. Everything has `staleTime: 0`. Queries for a person sit under `['till-user', userId]`, so locking removes them. Events are merged into the cache by `applySaleEvent(list, event)` and `mergeLoadedSales(list, loaded)`.
- **`packages/api/src/till/till-provider.tsx`:** keeps `work`, a mode-locked `pointOfSale`, and `parting` (`TillParting`) so an order survives outages/sign-in changes and the locked screen explains why a self-service sale ended.
- **`packages/ui/src/lib/`:** `use-countdown.ts` (`useCountdown`, `useRepeat`, `useLatest`), `use-sound.ts` (`useSound`), `use-flight.tsx` (`useFlight`), because `apps/` may not use `setTimeout` or `useEffect`.
- **`apps/pos/src/features/checkout/`:** `workspace.tsx`, `views/` (`CheckoutView.tsx`, `BuyerPickerView.tsx`, `CashierPickerView.tsx`), `components/` (`ProductGrid.tsx`, `ProductSearch.tsx`, `OrderRail.tsx`, `OrderHeader.tsx`, `OrderLines.tsx`, `OrderTotal.tsx`, `SalesHistory.tsx`, `BuyerPicker.tsx`, `CashierPicker.tsx`, `CheckoutButton.tsx`, `SaleNotice.tsx`, `TillMessage.tsx`), and `hooks/` (`useCheckout.ts`, `useDraft.ts`, `useSale.ts`, `cart.pure.ts`, `order.pure.ts`, `order-panel.pure.ts`, `products.pure.ts`, `buyers.pure.ts`, `sales-history.pure.ts`, `cashier-slots.pure.ts`, `sale-request.pure.ts`, `sale-state.pure.ts`, `draft.pure.ts`, `second-tap.pure.ts`). `terminal-payment.pure.ts` follows in PR 3.
- **Money** is counted in whole cents. The total sent is computed from the revision of the order.
- **`useRecordSale()`** has no automatic retry of its own. Only the "no answer" state sends again, always with the same key.
- **Scenario CLI:** `backend/cli/scenario/pos-checkout.ts`, for a point of sale with cashiers and products, buyers in each state, sales with a chosen age, and member slot fixtures.

## 7. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Which sounds to use. The original files are in `frontend/`, and the new apps may not take anything from there. | Make a one-time exception for the sound files, so the till sounds as people know it. Otherwise pick new ones. | Approved (2026-12-24): one-time exception to copy the original sound files from `frontend/`. |
| `N2` | On a staffed till, bystanders can read the buyer's history and the picker. | Show only purchases at this point of sale, and no balance in the picker. The balance after the sale stays next to the total, as today. | Approved (2026-12-24): show the balance for the picked buyer next to the total (useful social control when someone is in debt), not on every picker row. |
| `N3` | What a tap during the countdown does. The layout contract left this open. | It stops the countdown and returns to the order. | Approved (2026-12-24): stop the countdown and return to the order. |
| `N4` | A cashier who spots a double entry cannot correct it on the till: changing a sale needs a full token. | Leave corrections to the backoffice for this slice. | Approved (2026-12-24): leave corrections to the backoffice. |
| `N5` | What the lock button did on the old till. The captures show it, but not what it does. | Keep the buyer selected after a sale. | Approved (2026-12-24): keep the buyer selected after a sale. |
| `N6` | `GET /terminal-payments/terminals` returns the card readers of the Stripe account, not the one next to this till (`stripe-service.ts`, `getTerminals`). Two tills that start a payment on one reader at the same moment can replace each other's payment (`stripe-service.ts:825-827`). | One fixed reader per till: ask once per device, show its name in the dialog, and let Settings change it. | Approved (2026-12-24): one fixed reader per till; `BE-terminal-reader-override` stays Tier 2 hardening. |
| `N7` | A member gets no answer to a sale. Staying signed in blocks the till; locking leaves them unsure. | Lock after 15 seconds and point to the wallet. | Approved (2026-12-24): retry for 15 seconds, then lock and tell the member to check their wallet. |
| `N8` | Only organ members can list the people they charged before, because the endpoint needs `get:all:User` (`user-controller.ts:184-194`). | Give every member their own list via a backend change. | Approved (2026-12-24): gate `GET /users/recently-charged` on `create:all:Transaction`, filter active users, exclude self and include `acceptedToS` (`BE-recently-charged-members`). |
| `N9` | Which category a till opens on, and where the alcohol time comes from. | Set the two categories in the server settings, for all tills, and keep asking infoscherm. | Approved (2026-12-27): by ID in the server settings, because a renamed category must not break it. Staffed tills always open on the category from alcohol time, as the old till did. No warning, because it was often wrong when infoscherm did not answer. Developer options shows the answer. |

**Decided by the maintainer on 2026-12-24:** all `N1` to `N8` calls resolved, plus live history over WebSockets, one point of sale for both bar tills, the three views of the order panel, animation only on self-service tills, no countdown on staffed tills, sounds are kept (copying originals from `frontend/` as a one-time exception), products someone cannot pay for cannot be added, under 18 is only shown and only on staffed tills, buyer balance on staffed tills stays visible for the picked buyer next to the total and out of the picker rows, ranked search first and guessing the buyer later.

## 8. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-24).
- [x] All `N*` questions are resolved (2026-12-24).
- [x] This spec is merged on `next` (PR #731).
- [x] The backend changes of section 6 shipped on `develop`, synced to `next`, and `@sudosos/api` regenerated (#752, #767).
- [x] `e2e/specs/pos/checkout.spec.ts` covers `S1` to `S17` under `pos-screen` and `pos-tablet`, with production roles (`NODE_ENV=test`) (PR 1-3 complete).
- [x] `e2e/specs/pos/layout.spec.ts` checks the checkout, buyer picker and cashier picker boxes in every state.
- [x] Unit tests cover the pure functions of section 6, including events that arrive twice, late or in the wrong order.
- [x] Stories cover every state: products loading and failed, the three order panel views, "Not live", an empty search, each refused sale, and each card payment state (PR 1-3 complete).
- [x] `pnpm check` and `pnpm verify pos/checkout` pass, with proof screenshots.
- [x] GitHub Project Draft card moved to `Verified`.

**Before the new POS goes live:** two real tills ring up a trial evening side by side, and one card payment runs on a real reader.

## 9. Backend Defects Observed

| ID | Tier | Defect & Evidence | Action |
|---|---|---|---|
| `BE-transaction-idempotency` | Blocker | A sale has no key, so a request sent again after a lost answer is a second sale (`transaction-controller.ts:204`, `transaction-service.ts:1078-1095`). | Fix on `develop` before Stage B. |
| `BE-transaction-live-updates` | Blocker | Only a new sale is announced (`transaction-service.ts:1118`). `updateTransaction` (`:1271`) and `deleteTransaction` (`:1387`) send nothing. | Fix on `develop` before Stage B. |
| `BE-websocket-join-ack` | Blocker | Joining a room is not confirmed (`websocket-service.ts:381-427`), a client that fails to authenticate still connects (`:305`), and a client removed from a room is not told (`:650`). A till cannot know whether its history is live. | Fix on `develop` before Stage B. |
| `BE-pos-transactions-products` | Blocker | The list of a till's sales has no products (`point-of-sale-controller.ts:446`, `transaction-service.ts:954`), takes no buyer, and the till may not read a single sale of someone else (`transaction-controller.ts:545`). | Fix on `develop` before Stage B. |
| `BE-pos-user-search` | Blocker | `GET /users` does not rank results, and `GET /users/recently-charged` only knows self-service tills (`transaction-service.ts:1428`). | Issue 26. |
| `BE-recently-charged-members` | Blocker | `GET /users/recently-charged` requires `get:all:User` (`user-controller.ts:184-194`), includes inactive accounts and the caller (`transaction-service.ts:1428-1454`), and omits `acceptedToS` (`user-controller.ts:2255`). | Fix on `develop` before Stage B. |
| `BE-terminal-cancelled-relation` | Blocker | `TerminalPayment.createdBy` stores the cashier, not `pos.user` (`terminal-payment-service.ts:264`). After cancel removes `temporaryTransaction`, `isRelatedToUser(pos.user.id)` is false (`terminal-payment.ts:154-160`, `terminal-payment-relation-helper.ts:55-66`), so `GET /terminal-payments/:id` answers `403` to the till and `emitToRoom` drops the `cancelled` WebSocket event (`websocket-service.ts:640-651`). | Fix on `develop` before the guest card payment Stage B PR. |
| `BE-pos-associates-eligibility` | Hardening | The associates of a till include people whose sale the server refuses, and miss people who may sell through a role bound to their user type or through `Seller` (`point-of-sale-controller.ts:502-520`, `transaction-service.ts:374-391,473-514`). `pos/operator-unlock` uses the same list. | Fix on `develop`. |
| `BE-terminal-cancel-race` | Hardening | Cancelling a payment that was just charged can answer `500` instead of `409` (`terminal-payment-service.ts:355-366`, `terminal-payment-controller.ts:327-330`; read from the code, not reproduced). | Fix on `develop`. The till treats every failed cancel the same. |
| `BE-terminal-reader-override` | Hardening | Two payments started at once on one reader both pass the `available` check, and the second replaces the first (`terminal-payment-controller.ts:259-275`, `stripe-service.ts:825-827`; not reproduced). | Fix on `develop`. |
