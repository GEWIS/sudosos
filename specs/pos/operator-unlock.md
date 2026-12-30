# Slice Spec: `pos/operator-unlock`

- **App:** `pos`, plus one sentence on `/pair` in `apps/wallet`
- **Domain:** POS
- **Wave:** 2
- **Status:** `Implemented` (Stage B, 2026-12-24)
- **Backend controllers:** `backend/src/controller/authentication-secure-controller.ts`, `backend/src/controller/member-authentication-secure-controller.ts`, `backend/src/controller/user-controller.ts` (`/:id/points-of-sale`, `/:id/authenticators/nfc`), `backend/src/controller/root-controller.ts` (`GET /public/banners`)
- **Domain docs:** `backend/docs/content/general/2-key-workflows.md`, `backend/docs/content/general/3-system-architecture.md`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor run on 2026-12-24. Its confirmed findings are folded in.
- **Layout:** [POS till layout contract](../../docs/design/pos-layout.md#unlock)
- **Builds on:** [`pos/till-pairing`](./till-pairing.md)

> **Quarantine:** this spec comes from the backend sources, `docs/`, the reference captures and the maintainer's answers. At the maintainer's request, a separate agent read the legacy code for how a till reads cards, what a staffed till shows, and how banners work, and reported behavior only. Text that comes from that report says so.

## 0. Intent and domain realities

A paired till is a shared screen. On a self-service till, a member signs in, buys something and walks away, so the next person must never find someone else's account open. Signing in happens hundreds of times an evening and must feel exactly like it does today.

- **Two kinds of till.** `useAuthentication: true` is self-service: it shows the keypad until a member signs in. `false` is staffed: the buyer does not sign in, and the cashier picks their own name per sale. Someone still opens the till with a PIN after every start, and it then stays open without an idle lock. The old till works the same way (legacy report).
- **A staffed till needs someone's token to sell.** The till's own role has no `create` on `Transaction` (`default-roles.ts`, `Point of Sale`), so its token gets `403` on `POST /transactions`. Only card payments of guests use the till token.
- **Two tokens at once.** The till token stays in `pos_jwt_token`. A sign-in returns a *lesser* token of that person, bound to this till by `posId`. The till sends its own token to sign someone in, and that person's token for what they do afterwards.
- **A member types their member number, not their user id.** `POST /authentication/member/pin` takes the member number (`member-authentication-secure-controller.ts:88-117`). `POST /authentication/pin` takes the SudoSOS user id. The wallet shows members their number and everyone else `E` plus their user id ([`wallet/profile`](../wallet/profile.md)). The `E` key picks between the two endpoints.
- **The backend signs in people who cannot buy.** Every method returns a token for an inactive account and for someone who has not accepted the terms. The sale then fails (`transaction-service.ts:485-489`, `restriction-middleware.ts`). The till has to say so at sign-in.
- **Nobody can get an EAN code.** `EanAuthenticator` can be read (`authentication-service.ts:546-551`), but no endpoint or sync writes one.

## 1. User Stories (Parity Checklist)

- [x] A member unlocks a self-service till with their member number and PIN, in nine taps (`S1`).
- [x] Someone without a member number unlocks it with `E`, their number and PIN (`S2`).
- [x] A wrong number or PIN says so and lets them try again at once (`S3`).
- [x] A member unlocks the till by tapping their card (`S4`), and links a card there (`S5`).
- [x] A till that nobody touches for 30 seconds locks itself, and shows how long is left (`S6`).
- [x] Someone whose account is inactive, or who has not accepted the terms, is told why they cannot buy and what to do (`S7`).
- [x] An organ member switches the till to another till of their organs (`S8`), or unpairs it (`S9`).
- [x] A cashier opens a staffed till once with a PIN, and it stays open for the whole shift (`S10`).
- [x] Losing the connection, maintenance and losing the pairing never leave someone signed in unattended (`S11`).
- [x] A full-size till rotates active banners on its locked screen, and the tablet shows none (`S12`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Signing in: till token. Settings and card linking: that person's lesser token. | `authentication-secure-controller.ts:75-125`, `restriction-middleware.ts` |
| **RBAC permissions** | Sign-in endpoints have no role check, but answer `403 NOT_POINT_OF_SALE` or `403 POS_MISMATCH` unless the token belongs to that till. Switching: `authenticate:<relation>:User:pointOfSale`. Tills of a person: `get:own:PointOfSale:*`. Linking a card: `update:own:Authenticator:nfcCode`. | `default-roles.ts` (`User`, `Seller`, `Buyer`), `user-controller.ts:212-229,340-349` |
| **Allowed `UserType`s** | Anyone with a PIN or card can sign in. In practice `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN` and `INVOICE`. No sign-in method checks the type; organs and integrations have no right to set a PIN or card. | `default-roles.ts` (`Buyer`, `Super admin`) |
| **`active: false` behavior** | The backend signs them in. The till shows why they cannot buy and drops the token (`S7`). | `transaction-service.ts:485-489` |
| **`acceptedToS: NOT_ACCEPTED`** | Same: signed in by the backend, refused by the till with a pointer to the wallet. | `restriction-middleware.ts` (`TOS_NOT_ACCEPTED`) |
| **`deleted: true` behavior** | `401`, the same as a wrong PIN. | `authentication-service.ts:491-496`, `authentication-controller.ts:179-209` |
| **Maintenance mode (`503`)** | Nobody can sign in, because the till's own token has no override. | `restriction-middleware.ts` (`rejectDuringMaintenance`) |
| **Client-enforced-only rules** | The 30-second lock. Refusing inactive people and people without accepted terms. Who may open a staffed till, and that it needs opening at all. Offering only the tills of a person's own organs. | None of these is checked by the server at sign-in. |

## 3. Scope & Non-Goals

- **In scope**
  - Signing in by PIN or card, and the reasons for refusing one.
  - Rotating active banners on the locked screen of a full-size till (hidden on the tablet).
  - The idle lock and signing out.
  - Settings: switching the till, unpairing it.
  - Linking a card on a self-service till, behind the card icon next to Settings.
  - A temporary signed-in screen with the person's name, sign out, Settings and the card icon, and a temporary open staffed screen with Settings. `pos/checkout` replaces both.
  - Opening a staffed till, and telling the person who pairs one that it still needs a sign-in.
- **Out of scope**
  - Products, orders, balances, choosing a buyer or cashier (`pos/checkout`).
  - EAN sign-in (`N4`) and signing in by scanning a QR code with a phone (`N5`).
  - Limiting PIN guesses: `BE-06`, after v2 is finished. It adds to this slice without changing it.
  - Changing a PIN and unlinking a card (`wallet/profile`).
  - Ending every device of a till: the "Unpair all devices" button in `backoffice/points-of-sale`.

## 4. Behavior

### Locked till

A self-service till is locked whenever nobody is signed in. A staffed till shows the same screen until someone opens it.

```text
+----------------------------------------------------------------+
|                          (person)            (key)             |
|                      [ 1 2 3 4 5     ]   [*] [*] [ ] [ ]       |
|                                                                |
|                        [ 1 ] [ 2 ] [ 3 ]                       |
|                        [ 4 ] [ 5 ] [ 6 ]                       |
|                        [ 7 ] [ 8 ] [ 9 ]                       |
|                        [ E ] [ 0 ] [ < ]                       |
|                                                                |
|  Or tap your card                                              |
| Bar                                                            |
+----------------------------------------------------------------+
```

- **The keypad never moves**, not for an error or a loading state. Its boxes are in the layout contract.
- **Number, then PIN.** After the fifth digit the till moves on to the PIN. Without `E` it already does so after four digits from 4001 to 9999, because a fifth digit would pass 40000. Any other number moves on with a tap on the PIN field. A number has at most five digits, and the fourth PIN digit submits.
- **`E`** works at any moment, also during the PIN, and a second press takes it away. It shows in front of the digits and changes nothing else.
- **Backspace** removes the last digit, or `E` when no digits are left. In an empty PIN it goes back to the number without removing anything. A four-digit number can then get a fifth digit.
- **The PIN shows as dots** and is never stored, logged or put in an address.
- **Taps during a sign-in request are ignored**, so a fast fifth tap does not land in the next attempt. If a sign-in still has no answer after 30 idle seconds, the till shows "No connection. Try again.", clears the number and PIN, and drops the late answer.
- **A wrong number or PIN** says "Number or PIN is wrong", clears the PIN and keeps the number. The till says the same for every `401`, so it does not reveal who has an account. Below it: "No PIN yet? Set one on the website, under Profile."
- **A half-typed number** disappears after 30 seconds without activity.
- **A keyboard works too:** digits, `E`, Backspace, and Enter to move on.

### Banners

- **Shown only on the locked screen of a full-size till** (maintainer, 2026-12-24): viewport at least 1280 px wide and 950 px tall (legacy report). On the 1333 x 800 tablet the strip is not rendered and the till sends no banner request.
- **Box:** 20, 849, 1240 x 155 (exact 8:1 flush footer at the bottom of the till card, rounded to match the card's bottom corners; out of flow so zero banners never move the keypad). Images fill the strip with `object-cover`. Clicking a banner does nothing.
- **Source and filtering:** `GET /public/banners` (no auth token, all pages loaded on mount of the locked screen). Keep only banners where `active` is true, `image` is non-empty, `startDate <= now <= endDate` (inclusive), and `duration > 0`. Image URL is `/static/banners/<image>`.
- **Rotation:** round-robin in API order, each shown for `duration` seconds, instant swap. A single banner stays static. Zero eligible banners render nothing. If an image fails to load, the strip skips it (or renders nothing if none load).
- **Hidden when signed in, pairing, or covered by notices:** banners appear only on the locked screen (not signed-in, not pairing, not in dialogs), and offline/maintenance notices cover them.

### Card

- The till listens for a card while it is locked. No tap on the screen is needed first. The "Or tap your card" hint is shown only on full-size tills (`>= 1280 x 950`), because tablets have no card reader.
- The reader acts as a keyboard: it types `nfc`, then the card's code, then Enter (legacy report, `N3`). The till drops the three letters and sends the rest unchanged, for signing in and for linking. It does not change the case or the order, so codes that are already stored keep working.
- **The letter `n` starts a card**, because no key on the till uses it. From then until Enter, nothing reaches the keypad. A card that does not finish within one second is dropped, so a stray key cannot block the next card.
- Only printable characters count, so a reader that sends Shift does not change the code. Enter on the number pad counts too.
- An unknown card says "This card is not linked. Sign in with your PIN, then link it with the card button." On a staffed till, the last part is "then link it at a till where you sign in yourself."
- **Linking is only possible on a self-service till** (maintainer, 2026-12-24). There the person signed in as themselves. On a staffed till someone else could be signed in, and the card would go to the wrong account.
- **Linking** says first: "Tap your new card. A card you linked before stops working." The backend replaces the old card without asking (`authentication-service.ts:400-425`), and the till cannot see whether there is one, because `GET /users/:id/authenticators` refuses lesser tokens.
- A card of someone else says "This card is already in use." (`409 NFC_ALREADY_IN_USE`). Linking the card you already have succeeds and changes nothing.
- While someone is signed in, a card does nothing, except in the "Link card" dialog.

### Signed in

- **The till locks after 30 seconds without activity** (maintainer, 2026-12-24). Activity is any touch, tap, scroll, mouse movement, key or card. The 30 seconds start when a sign-in succeeds. See [Idle lock and its timer](#idle-lock-and-its-timer).
- The bottom-right button signs out at once, and shows the seconds left.
- **Locking forgets the person:** their token and every cached answer fetched for them. Open dialogs close.
- The token lives in memory only, so a reload also locks the till. It is never written to storage.
- The token lasts as long as the server setting `jwtExpiryDefault`, one hour by default. If it is rejected earlier or runs out, the till locks. The till keeps its own pairing.
- `pos/checkout` may hold the lock while a sale is being recorded or a card payment runs. Nothing in this slice does.

This section is about self-service tills.

### Idle lock and its timer

Only a self-service till has this lock. The countdown is on the "Sign out" button, because that is what happens at zero.

```mermaid
stateDiagram-v2
  [*] --> Locked
  Locked --> Counting: sign-in succeeds, 30 s
  Counting --> Counting: any activity, back to 30 s
  Counting --> LastSeconds: 10 s left
  LastSeconds --> Counting: any activity, back to 30 s
  LastSeconds --> Locked: 0 s
  Counting --> Locked: Sign out
  LastSeconds --> Locked: Sign out
  Counting --> SaleRunning: sale is sent
  LastSeconds --> SaleRunning: sale is sent
  SaleRunning --> Counting: sale is refused
  SaleRunning --> Locked: sale is recorded, after 2 s
```

- **The button shows the whole seconds left and a bar that gets shorter.** Both are always there, so nobody is surprised by the lock. Any activity puts them back to 30.
- **The last 10 seconds use the warning color.** There is no dialog and no sound: touching the screen anywhere is enough to stay signed in.
- **The timer never moves or resizes the button.** Its box is in the [layout contract](../../docs/design/pos-layout.md#checkout).
- **While a sale is recorded the timer is hidden,** because the lock waits for the answer. The last touch still counts, so after a refusal the till can lock at once if nobody touched it for 30 seconds. After a recorded sale it stays hidden, because the till locks by itself after 2 seconds.
- **The 3-second checkout countdown does not stop the idle timer.** They are two timers: one sends the sale, the other signs out.
- **If the person's token ends sooner than the idle time, the timer counts to that moment.**
- A screen reader hears "Signs you out in 12 seconds" as the description of the button. It is not announced every second.
- The timer only shows the lock. `useIdleTimer` decides when the till locks.

### Staffed till

- **It asks for one sign-in** after pairing, a reload or a switch, by PIN or card.
- **Only people who may ring up sales there can open it:** everyone the cashier picker offers (`GET /points-of-sale/:id/associates`), and admins. Anyone else reads "You cannot ring up sales on this POS."
- **It then stays open**, without an idle lock, also between sales and during a connection failure or maintenance.
- **The till keeps the token of whoever opened it** in memory, for recording sales, and renews it every 30 minutes with `GET /authentication/refresh-token`. If the server rejects that token, the till asks for a sign-in again. A failed renewal for another reason is tried again every minute.
- The person who opened it is not the cashier of every sale. `pos/checkout` still asks who is ringing up.
- **This is a rule of the till app only** (maintainer, 2026-12-24). The backend does not know whether a till is open, and nothing in it changes for this.

### Message on the phone after pairing

For a staffed till, `/pair` ends with "Bar is approved. Now sign in on the till to open it." For a self-service till the text stays "Bar is approved. Check that the till shows it." The wallet picks the text by the `useAuthentication` it already loaded.

### Refused at sign-in

| Case | Text |
|---|---|
| Inactive account | "Your account is not active, so you cannot buy here. Contact the board if this is wrong." |
| Terms not accepted | "Accept the terms of service on the website first. Then sign in here again." |

The notice has a "Close" button and closes by itself after 30 seconds. The till forgets the token before it shows the notice.

### Settings

- **Settings always acts for one person.** On a self-service till that is whoever is signed in. An open staffed till stays unattended, so Settings opens the same PIN and card sign-in in a dialog. That sign-in is only for Settings: closing it, or 30 seconds without activity, ends it. The till stays open.
- **Switch POS** shows the points of sale of the person's organs in the same grid as pairing by phone: grouped by owner, with a mode icon per point of sale and a search box above six of them. The current one is marked and cannot be chosen. A PIN is enough (maintainer, 2026-12-24). Choosing one asks for no second confirmation, as today. The till then shows the new point of sale and nobody is signed in.
- **Unpair this till** is offered to people who may pair this till (`mayPairTill`): its owner, members of the organ that owns it, and admins. It asks for confirmation: "This till stops working until someone pairs it again with a phone." It removes the token from this device only. Someone who lost a device uses "Unpair all devices" in the backoffice.
- Someone in no organ gets no list, and the till sends no request for one, because it would answer `403`. If they may not unpair either, they see "You have no POS to manage". An admin in no organ can only unpair (`N9`).

### Offline, maintenance and lost pairing

The notices from `pos/till-pairing` cover the whole screen, also when someone is signed in. The 30 seconds keep running behind them. While someone is signed in, their screen stays as it was behind the notice. If the pairing is lost, the person is signed out as soon as the till notices, within a minute.

## 5. Acceptance Scenarios

Tests live in `e2e/specs/pos/operator-unlock.spec.ts` and run in both POS profiles. `e2e/specs/pos/layout.spec.ts` gets the unlock boxes, in `pos-screen` only. Anna is member 12345 of the committee "Borrelcommissie", which owns the self-service till "Bar". Tests move the page clock forward instead of waiting.

### Story S1: a member unlocks the till with their number and PIN
- **Actor:** member
- **Precondition (Scenario CLI):** "Bar" is paired. Anna has a PIN.
- **Action:** Anna taps her five digits and her four PIN digits, and nothing else.
- **Visible outcome:** The till shows her name. No key moved between the first and the last tap.
- **Backend side effect:** One `POST /authentication/member/pin` with the till token answers `200`. `pos_jwt_token` is unchanged and Anna's token is in no browser storage.

### Story S2: someone without a member number unlocks the till with E
- **Actor:** external user (`LOCAL_USER`) with a PIN
- **Precondition (Scenario CLI):** Their user id has fewer than five digits.
- **Action:** They tap `E`, their number, the PIN field and their PIN.
- **Visible outcome:** The till shows their name.
- **Backend side effect:** `POST /authentication/pin` with their user id. A member whose member number equals that user id is not signed in.

### Story S3: a wrong number or PIN can be tried again at once
- **Actor:** member
- **Action:** Anna enters a wrong PIN, then the right one. Later she enters a number nobody has.
- **Visible outcome:** The wrong PIN says "Number or PIN is wrong" and keeps her number, so four taps are enough. The unknown number gives the same text.
- **Backend side effect:** `401` both times. The till stays paired.

### Story S4: a member unlocks the till with their card
- **Actor:** member with a linked card
- **Precondition (Scenario CLI):** Anna's card has a code with digits and an `e` in it.
- **Action:** She taps her card. The test types `nfc`, the code and Enter. Then someone taps an unknown card on the locked till.
- **Visible outcome:** Her card shows her name, and no digit appears in the number field. The unknown card gets the text that explains linking.
- **Backend side effect:** `POST /authentication/nfc` gets the code without `nfc` and answers `200`, then `401 INVALID_CREDENTIALS`.

### Story S5: a member links a card at the till
- **Actor:** signed-in member with an old card, then a second member
- **Action:** Anna opens "Link card" and taps a new card. The second member tries to link the same card.
- **Visible outcome:** Anna reads that her old card stops working, then "Card linked". The new card unlocks the till and the old one does not. The second member reads "This card is already in use."
- **Backend side effect:** `PUT /users/:id/authenticators/nfc` with her own lesser token answers `204`, then `409` with `code: 'NFC_ALREADY_IN_USE'` for the second member.

### Story S6: a till that nobody touches locks itself
- **Actor:** signed-in member who walks away
- **Action:** Anna scrolls after 29 seconds, then stops.
- **Visible outcome:** The "Sign out" button counts down, and goes back to 30 when she scrolls. The till is still unlocked 29 seconds after the scroll, and locked at 30. Nothing of Anna's is on the screen, and going back in the browser does not bring it back.
- **Backend side effect:** No request is sent with Anna's token after the lock.

### Story S7: someone who cannot buy is told why
- **Actor:** inactive member, then a member who has not accepted the terms
- **Precondition (Scenario CLI):** Both have a PIN.
- **Action:** Each signs in.
- **Visible outcome:** Each sees the text for their case, never the signed-in screen, and can close it.
- **Backend side effect:** The sign-in answers `200`. The till sends nothing else with that token.

### Story S8: an organ member switches the till with only a PIN
- **Actor:** member of the organs that own "Bar" and "Terrace", but not "Cafe"
- **Action:** Anna signs in, opens Settings and picks "Terrace".
- **Visible outcome:** "Bar" is marked as current and "Cafe" is not in the list. The till shows "Terrace", locked. It is still "Terrace" after a reload.
- **Backend side effect:** `GET /authentication/points-of-sale/:id` with her lesser token answers `200`. The audit log has a `point_of_sale.pair` entry with her name, "Terrace" and the till she did it from. A direct request for "Cafe" answers `403`.

### Story S9: an organ member unpairs the till
- **Actor:** Anna, then a member who is in no organ
- **Action:** The second member opens Settings. Anna then unpairs "Bar" and confirms.
- **Visible outcome:** The second member sees "You have no POS to manage". After Anna confirms, the till shows a pairing code, without the text that it lost its pairing.
- **Backend side effect:** `pos_jwt_token` is gone from this device. Another device paired to "Bar" still works.

### Story S10: a cashier opens a staffed till once and it stays open
- **Actor:** Anna, after pairing the staffed till "Borrel" of her committee; then a member who is in no organ
- **Precondition (Scenario CLI):** "Borrel" has no cashier roles, only organ members.
- **Action:** Anna reads her phone. The other member signs in on the till, then Anna does. Nobody touches the till for two hours. Anna then opens Settings and signs in there, leaves it open, and later the page reloads.
- **Visible outcome:** Her phone says to sign in on the till. The other member reads that they cannot ring up sales there. After Anna's PIN the till is open, and still open two hours later. Settings asks for a sign-in, has no card icon, and closes after 30 seconds without closing the till. After the reload the till asks for a sign-in again.
- **Backend side effect:** Anna's token is renewed during the two hours and is in no browser storage. `pos_jwt_token` is unchanged.

### Story S11: an interruption never leaves someone signed in
- **Actor:** signed-in member
- **Action:** The API becomes unreachable for 40 seconds and returns. Later the point of sale is unpaired from the backoffice while Anna keeps using the till.
- **Visible outcome:** The offline notice, then the locked keypad. After the unpairing, a pairing code within a minute.
- **Backend side effect:** The first case keeps `pos_jwt_token`. The second answers `401 INVALID_TOKEN` and removes it.

### Story S12: a full-size till rotates active banners and the tablet shows none
- **Actor:** bystander at a locked till
- **Precondition (Scenario CLI):** Two active current banners with images (durations 5 s and 8 s), plus an inactive banner, an expired banner, a future banner, and an active banner without an image.
- **Action:** Opens the locked till at 1280 x 1024, advances the clock by 5 seconds, then by 8 seconds. Also opens the locked till at 1333 x 800.
- **Visible outcome:** On 1280 x 1024, only the two eligible banners show in turn inside the banner strip (first for 5 s, second for 8 s, then back to the first), and the keypad does not move. On 1333 x 800, no banner strip is shown.
- **Backend side effect:** On 1280 x 1024, `GET /public/banners` runs without an `Authorization` header and image requests hit `/static/banners/<image>`. On 1333 x 800, no `GET /public/banners` request is sent.

## 6. API & Data Contract

This slice needs no backend change.

### Endpoints

| Endpoint | Token | Use |
|---|---|---|
| `POST /authentication/member/pin` | Till | `{ memberId, pin, posId }` |
| `POST /authentication/pin` | Till | `{ userId, pin, posId }` after `E` |
| `POST /authentication/nfc` | Till | `{ nfcCode, posId }` |
| `GET /users/:id/points-of-sale` | Person | Tills owned by the person or their organs; load every page |
| `GET /authentication/points-of-sale/:id` | Person | Token of the chosen till |
| `GET /points-of-sale/:id/associates` | Till | Who may open a staffed till |
| `GET /authentication/refresh-token` | Person | Keep the token of whoever opened a staffed till |
| `PUT /users/:id/authenticators/nfc` | Person | Link a card |
| `GET /public/banners` | None | Public banner list for the locked full-size till; load every page and filter client-side |

### Frontend

- **`packages/api/src/domains/till-user.ts`:** the sign-in calls, the person's token in memory, and requests with that token through an explicit `Authorization` header. The response interceptor ignores a rotated token unless the stored token was sent, and a `401` for a person's token does not end the till session (`client-setup.ts:39-55`, `auth-events.ts:102-114`). It does still report the rejected token, so `till-user.ts` listens to `onInvalidToken` and locks when that token is the person's.
- **Cache:** every query for a person has a key under `['till-user', userId]`. Locking cancels and removes that whole branch.
- **Sign-in calls** use `gcTime: 0` and are reset when they end, because the mutation cache would otherwise keep the PIN and the token for five minutes. They use `networkMode: 'always'`, so a sign-in made offline fails instead of running after the person left. An answer that arrives after a lock or cancel is dropped.
- **`pos-session.ts`** learns the difference between unpairing on purpose and losing the pairing. Today every missing token shows the "no longer paired" text.
- **`apps/pos/src/features/operator-unlock/`:** screens and pure logic. `keypad.pure.ts` turns keys into number, PIN and submit. `card-reader.pure.ts` tells a card from typing. `may-open-till.pure.ts` decides who may open a staffed till. `banners.pure.ts` filters and picks active banners. `idle.pure.ts` lives in `packages/api/src/till/` alongside `TillProvider` and `useTillPerson`.
- **The visible timer:** `useIdleTimer` answers `msLeft()`, which `useTill()` passes on as `idleMsLeft()`. `SignOutButton` in `features/checkout` asks for it four times a second through `useIdleSeconds`.
- **Timers and listeners** live in hooks in `packages/api` or `packages/ui` (`useIdleTimer`, `useWindowKeys`, `useMediaQuery`, `useRotationTimer`), because `apps/` may not use `setTimeout` or `useEffect`. The lock compares clock times, so a browser that slows down its timers still locks on the next tick or touch.
- **`apps/pos/src/layouts/`** composes pairing and unlock via `TillLayout` and `features/till-pairing/gate.tsx`, because features may not import each other. `PairedScreen` goes away.
- **Switching** stores the new till token through the session, like a finished pairing, and then clears every cached query.
- **Scenario CLI:** `backend/cli/scenario/pos-operator-unlock.ts` adds `unpair-pos`, `inspect-till-pair-audit`, and `arrange-pos-banners`; existing `arrange-user`, `profile-member`, `profile-nfc`, `arrange-pos`, and `arrange-till-token` handle members, cards, and tills.

## 7. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | When an idle till locks. | After 30 seconds without any activity: tapping, scrolling and so on. | Approved (2026-12-24). A visible timer was requested on 2026-12-25 and replaces "no warning". |
| `N2` | Switching hands out a till token that renews itself, for a four-digit PIN. | Allow it for tills of the person's own organs. | Approved (2026-12-24). |
| `N3` | How the card readers on the tills work. | Answered by the legacy code (2026-12-24): they type `nfc`, the code and Enter. Keep that. The code cannot tell what a real reader sends, so tap one linked card on a real till before go-live. | Approved (2026-12-24): follow the old till. |
| `N4` | The roadmap lists EAN sign-in, but nothing can save an EAN code. | Leave EAN out of the new POS. | Approved (2026-12-24). |
| `N5` | The backend and the wallet let a member sign in at a till by scanning a QR code with their phone. | Leave it out of the new till. The old till's locked screen has no QR code either. Someone without a PIN sets one in the wallet. | Approved (2026-12-24). |
| `N7` | An inactive organ member could still use Settings: the backend allows it. | Refuse them at sign-in everywhere, with the text from section 4. Someone else in the organ can switch the till. | Approved (2026-12-24). |
| `N8` | On which tills a card can be linked. | Only on self-service tills. On a staffed till, people could link cards for someone else. | Approved (2026-12-24). |
| `N9` | An admin may pair every till, but the list of a person's tills holds only those of their own organs. | At the till, an admin can unpair any till and switch only between tills of their own organs. For another till they unpair it and pair it again by phone. | Approved (2026-12-24). |
| `N10` | A staffed till that opens without a PIN lets anyone who reaches it charge any member. | Ask for a PIN once, after pairing, a start or a switch, from someone who may ring up sales there. Then stay open without an idle lock. The phone says so after pairing. Only the till app enforces it; the backend can follow later. | Approved (2026-12-24). |
| `N11` | When the number moves on to the PIN. | As on the old till, with its two limits: member numbers from 40010 up and `E` numbers over five digits do not fit normally. | Approved (2026-12-24): follow the old till. |
| `N12` | Where and when banners appear on the till. | Only on the locked screen when the viewport is at least 1280 x 950 (hidden on the 1333 x 800 tablet, with no banner request). Filtered client-side to active, within start/end dates, with image and positive duration; rotated round-robin by `duration` seconds. | Approved (2026-12-24): full-size till only, match legacy rules. |

## 8. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-24).
- [x] All `N*` questions are resolved (2026-12-24).
- [x] This spec is merged on `next`.
- [x] `e2e/specs/pos/operator-unlock.spec.ts` covers `S1` to `S12` under `pos-screen` and `pos-tablet`.
- [x] `e2e/specs/pos/layout.spec.ts` checks the twelve keys, banner strip, sign out and Settings in every state, and the card icon on a self-service till, in `pos-screen`.
- [x] Unit tests cover the keypad, the card reader, the idle rule, banner eligibility and who may open a staffed till.
- [x] Stories cover every state: empty, typing, checking, wrong, refused, banner, signed in, settings loading, empty and failed.
- [x] `pnpm check` and `pnpm verify pos/operator-unlock` pass, with proof screenshots.
- [x] GitHub Project Draft card moved to `Verified`.

**Before the new POS goes live:** `N3` is checked on a real till with a real card.

## 9. Backend Defects Observed

| ID | Tier | Defect & Evidence | Action |
|---|---|---|---|
| `BE-member-pin-unknown-user` | Hardening | `POST /authentication/member/pin` answers `USER_NOT_FOUND` with the member number for an unknown number, and `INVALID_CREDENTIALS` for a wrong PIN (`member-authentication-secure-controller.ts:107-112`). A till token can list who has an account. | Fixed in PR #719: `INVALID_CREDENTIALS` for both. The till already shows one text. |
| `BE-nfc-duplicate-code` | Hardening | A card that is already in use gives a `400` without a code, and a person's own card counts as a duplicate (`authentication-service.ts:498-500`, `update-nfc-request-spec.ts`). | Fixed in PR #719: the person's own card is accepted, and someone else's answers `409 NFC_ALREADY_IN_USE`. |
| `BE-nfc-deleted-user` | Hardening | Deletion by a user sync keeps the card (`user-sync-service.ts:80-121`), unlike `deleteUser` (`user-service.ts:527`). The card then cannot sign in and cannot be linked to anyone. | Fixed in PR #719: `UserService.closeUser` deletes the card when the account is deleted. |
| `BE-06` | Hardening | No limit on PIN guesses. | Existing row; planned after v2. |
| `BE-session-revocation` | Hardening | Locking forgets a person's token but cannot end it on the server, where it lasts up to an hour. | Existing row. |
