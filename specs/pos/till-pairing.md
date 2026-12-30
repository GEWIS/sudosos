# Slice Spec: `pos/till-pairing`

- **App:** `pos`, plus one signed-in page in `apps/wallet` (`/pair`)
- **Domain:** POS
- **Wave:** 2
- **Status:** `Implemented` (Stage B, 2026-12-24; `S1`-`S10` in `e2e/specs/pos/till-pairing.spec.ts`)
- **Backend controllers:** `backend/src/controller/authentication-secure-controller.ts`, `backend/src/controller/point-of-sale-controller.ts`, `backend/src/controller/root-controller.ts`, `backend/src/controller/till-pairing-controller.ts`, `backend/src/controller/till-pairing-secure-controller.ts`
- **Domain docs:** `backend/docs/content/general/2-key-workflows.md`, `backend/docs/content/general/3-system-architecture.md`, `backend/src/entity/point-of-sale/point-of-sale.ts`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor run on 2026-12-24. Its confirmed findings are folded in.
- **Layout:** [POS till layout contract](../../docs/design/pos-layout.md)

> **Quarantine:** this spec comes from the backend sources, `docs/` and a black-box run of the old POS. At the maintainer's request, a separate agent read the legacy code for one question, how a till gets its token, and reported behavior only. Section 0 marks what came from that report.

## 0. Intent and domain realities

A till is a shared screen that must keep working for months without anyone signing in to it. Pairing gives that browser the token of one point of sale. Everything else in the POS builds on that token: unlocking by PIN, card or QR, the product grid and card payments.

- **Three different tokens, never mixed.** The *till token* belongs to the point of sale's own `POINT_OF_SALE` account and lives in `pos_jwt_token`. A *buyer or cashier token* is a lesser token from PIN, NFC, EAN or QR sign-in, bound to the till by `posId`. An *operator token* is a full session of the person who sets up the till. An operator token must never reach the till.
- **QR sign-in is not pairing.** `POST /authentication/qr/generate` answers `403 NOT_POINT_OF_SALE` unless a till token is sent (`authentication-qr-controller.ts:97-103`), and only that till may subscribe to the result (`websocket-service.ts:483-502`). It signs a *member* in at a till that is already paired, and `pos/operator-unlock` leaves it out of the new till.
- **Two ways to get a till token exist.** `GET /authentication/points-of-sale/:id` exchanges an authorised person's token for the till token (`authentication-secure-controller.ts:89-95`). `POST /authentication/key` accepts the till account's API key (`authentication-controller.ts:406-442`). Neither lets an unpaired till ask someone else to pair it.
- **How tills are paired today.** The till opens the POS with its API key in the page URL, gets its till token, and can then show QR codes for members to sign in (maintainer, 2026-12-24, from memory; the legacy report found the same route in the code). A till that opens that URL again pairs itself again, so it recovers without help even though the old POS erases its token after any startup failure. The cost is a permanent secret in the address and browser history.
- **The token lasts as long as the server setting `jwtExpiryPointOfSale` says**, 14 days by default (`setting-defaults.ts:31`). `Set-Authorization` only renews it in the last 30 minutes (`token-middleware.ts:163-164`, `refreshFactor` 0.5 at `index.ts:190`, of the default one hour), so a till cannot rely on that. `GET /authentication/refresh-token` always gives a till a full new lifetime (`authentication-secure-controller.ts:137-160`).
- **Deleting a point of sale stops its token at once** with `401 INVALID_TOKEN` (`point-of-sale-service.ts:464-488`, `token-middleware.ts:89`). `POST /points-of-sale/:id/unpair` ends every token of a point of sale (#706).

## 1. User Stories (Parity Checklist)

- [ ] An organ member pairs a new till with their phone, without typing a password on the till (`S1`).
- [ ] An organ member only sees tills they may pair; an admin who may pair every till sees all of them (`S2`).
- [ ] Someone who opens a pairing link but cannot see the till cannot pair it (`S3`).
- [ ] A till replaces an expired code by itself (`S4`).
- [ ] A paired till is still paired after a restart, and its token gets a full new lifetime (`S5`).
- [ ] A till that starts while the API is unreachable, or during maintenance, stays paired and recovers by itself (`S6`, `S7`).
- [ ] A till whose point of sale was deleted, or whose token expired, says so and offers a new code (`S8`, `S9`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Till: public until paired, then POS till token. Wallet `/pair`: full session after ToS. | `backend/src/index.ts:211` (token middleware), `:321` (secure routes) |
| **RBAC permissions** | Pairing: `authenticate:<relation>:User:pointOfSale`. Listing tills: `get:all:PointOfSale:*`. The `User` role grants `authenticate` for `own` and `organ`; `Seller`, which every organ member has, grants the list. | `default-roles.ts:79-82,228-230`, `authentication-secure-controller.ts:89-95`, `point-of-sale-controller.ts:86-92,578-595` |
| **Allowed `UserType`s** | Anyone with a full session and the grant can pair; there is no separate type check. In practice that is `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN`. The paired account is always `POINT_OF_SALE`. | `default-roles.ts:71`, `packages/api/src/token.ts` (`setTokenInStorage` refuses other tokens in `pos_jwt_token`) |
| **`active: false` behavior** | An inactive member with a valid session can still pair if they are in the organ. An inactive `LOCAL_ADMIN` cannot. Leaving the organ, not becoming inactive, ends the right to pair. | `token-middleware.ts:89-94` |
| **`acceptedToS: NOT_ACCEPTED`** | The pairing person must accept first (wallet gate). The till account needs no ToS. | `restriction-middleware.ts`, `user.ts:106-108` |
| **`deleted: true` behavior** | Deleted person: `401`. Deleted point of sale: not in the list; its till token gets `401 INVALID_TOKEN`. | `token-middleware.ts:89-94`, `point-of-sale-service.ts:464-488` |
| **Maintenance mode (`503`)** | Pairing is unavailable. A paired till keeps its token and shows the maintenance notice. `GET /ping` still answers. | `restriction-middleware.ts` (`rejectDuringMaintenance`), `root-controller.ts` |
| **Client-enforced-only rules** | The list endpoint returns every till, so the wallet must leave out tills this person may not pair. The server still checks the choice. | `point-of-sale-controller.ts:201-227` |

## 3. Scope & Non-Goals

- **In scope**
  - `apps/pos`: `usePosSession()`, the unpaired screen with QR and code, the startup check, token renewal, and the maintenance, offline and unpaired states.
  - `apps/wallet`: `/pair`, where a signed-in person picks a till and types the code.
  - A temporary paired screen with the till's name, owner and mode. `pos/operator-unlock` replaces it with the keypad.
- **Out of scope**
  - Switching a paired till to another point of sale, and unpairing it by hand. Both need someone signed in at the till, so they move to `pos/operator-unlock`, behind the settings button.
  - Member sign-in (`pos/operator-unlock`).
  - API key pairing and key management (`backoffice/points-of-sale` `N3`).
  - The "Unpair all devices" button. It belongs to `backoffice/points-of-sale` and is **required before the new POS goes live** (`N3`). This slice already handles its effect: the till gets `401 INVALID_TOKEN` and shows a new code, as in `S8`.

## 4. Behavior

### Unpaired till

```text
+--------------------------------------------------+
|                    SudoSOS                       |
|              Pair this till                      |
|                                                  |
|     [ QR code ]        1. Scan the QR code       |
|                        2. Choose a POS           |
|                        3. Enter this code        |
|                                                  |
|                             K 7 M - 4 P X        |
|                                                  |
|     Can't scan? Open sudosos.gewis.nl/pair       |
+--------------------------------------------------+
```

- The QR code opens `/pair?session=<id>` in the wallet. The code itself is **never** in the QR code, the link or an API response to the phone, so a forwarded link alone pairs nothing.
- The address below the QR code is a link. It opens the same page as the QR code, including the session, in a new tab. The till page stays open and keeps polling.
- **The code does not stop every trick.** Anyone can start a session on their own device and send a member both the link and the code. `/pair` therefore says "Only enter a code from a till in front of you" above the code field, and every pairing is in the audit log (`N4`). It cannot show when the session started, because no endpoint tells the phone.
- The code has six characters without look-alikes (no `0`, `O`, `1`, `I`, `L`), in two groups of three. Input ignores case and the dash.
- Pressing the code copies it, with the dash, to the clipboard of the till. Hovering it shows a pointer and a "Copy code" tooltip. The screen does not confirm the copy.
- A session lasts 10 minutes. The till then asks for a new one by itself. A short outage keeps the same code, because someone may already have approved it.

### Pairing on the phone

1. The wallet asks for sign-in and ToS first if needed, then returns to `/pair`.
2. It shows the tills this person may pair in a grid, grouped by owner, with the till name and a mode icon (with a short legend for self-service vs cashier mode, and the full mode description for assistive technology). When more than six tills are available, a search box filters by till or owner name. With exactly one till, that till is preselected but still needs confirmation.
3. The person types the code and presses "Pair till". Without `session` in the address, the code alone finds the session. After a session ends, the next attempt also uses the code alone. If the till was reloaded in the meantime, the link still points at the old session, so its new code counts as wrong; scanning the new QR code solves that.
4. The phone shows "Bar is approved. Check that the till shows it." It does not claim success for the till, because the till still has to collect its token. The till changes by itself within three seconds.

### Paired till

- **At startup** the till calls `GET /authentication/refresh-token`, then loads its point of sale. It repeats the refresh every 12 hours and when the browser reports that its network is back. A renewal never clears cached data, so it cannot empty the screen during a sale.
- **Every minute** it reloads its point of sale. That picks up changes, and it is how an idle till notices that it was deleted.
- **Only two things unpair a till:** the server rejects the current token (`401 INVALID_TOKEN`), or the stored token has expired. A `404 USER_NOT_FOUND` on refresh is only possible in a race with a deletion; the next try gets the `401`. A network failure, `403`, `500`, `503` or any other error keeps the token.
- **Offline or maintenance:** a full-screen notice with the reason. The till checks `GET /ping` every 10 seconds, so it notices an outage and its end by itself. No answer within 5 seconds counts as a failed check, and three failed checks in a row are an outage. It also checks at once when the browser reports that its network is back. If SudoSOS answers but the till cannot load, it says "Something went wrong" and also tries every 10 seconds.
- **Started or reloaded without a network,** the till shows the same notice from a copy of its page on the device, and goes on by itself. The network comes first: the copy is used after a failure, a `5xx` or 3 seconds without an answer. It holds only the page, never anything from the API.
- **After losing its pairing** the unpaired screen says "This till is no longer paired". The server answers the same `401` for a deleted point of sale and a bad token, so the till does not guess the reason.

## 5. Acceptance Scenarios

Tests live in `e2e/specs/pos/till-pairing.spec.ts` and run in both POS profiles. The phone is a second browser context at 390 x 844.

### Story S1: an organ member pairs a new till with their phone
- **Actor:** committee member
- **Precondition (Scenario CLI):** Anna is a member of the committee "Borrelcommissie", which owns the staffed till "Borrel". The till browser has no token.
- **Action:** Anna opens the link from the QR code on her phone, picks "Borrel", types the code shown on the till and confirms.
- **Visible outcome:** Her phone says the till is approved. The till shows "Borrel" within three seconds, without a reload.
- **Backend side effect:** The till holds a token of the `POINT_OF_SALE` account of "Borrel" in `pos_jwt_token`. `jwt_token` is empty on the till, and Anna's token was in no response the till received. The audit log names Anna and the till.

### Story S2: people only see the tills they may pair
- **Actor:** committee member, then admin
- **Precondition (Scenario CLI):** A second committee owns the till "Terrace". Anna is not in it. An admin may authenticate every till.
- **Action:** Both open `/pair`.
- **Visible outcome:** Anna sees "Borrel" and not "Terrace". The admin sees both, grouped by owner. A member who is in no organ sees "You have no POS to pair with" and who to ask, and no request answers `403`.
- **Backend side effect:** A direct confirm by Anna for "Terrace" answers `403` and leaves the session pending.

### Story S3: a pairing link without the code on the screen pairs nothing
- **Actor:** committee member who got the link from someone else
- **Precondition:** A pending session on a device Anna cannot see.
- **Action:** Anna opens the link and enters a wrong code five times.
- **Visible outcome:** The first four attempts say the code is wrong. The fifth says that this session is closed and that she needs the new code on the till.
- **Backend side effect:** Attempts one to four answer `400`, the fifth and later ones `410`, also with the correct code. No token was issued. Five parallel attempts count as five.

### Story S4: a till replaces an expired code by itself
- **Actor:** unpaired till
- **Precondition (Scenario CLI):** The current session is moved past its 10 minutes in the database. The till notices through the `410` on its next poll, not through its own clock.
- **Action:** Nobody touches the till. Anna then submits the old code.
- **Visible outcome:** The till shows a new QR code and code. Anna's phone says the code has expired and lets her enter the new one.
- **Backend side effect:** The old session answers `410` and issues nothing.

### Story S5: a paired till survives a restart
- **Actor:** paired till
- **Precondition (Scenario CLI):** "Borrel" is paired with a token that expires in two days.
- **Action:** The browser is closed and opened again.
- **Visible outcome:** "Borrel" appears again, without the unpaired screen in between.
- **Backend side effect:** The stored token now has the full configured lifetime.

### Story S6: a till that starts while the API is unreachable stays paired
- **Actor:** paired till
- **Precondition:** The page loads, but every API request fails. This matters because the old POS lost its pairing here. Loading the page itself without a network is covered by `e2e/specs/pos/bad-connection.spec.ts`.
- **Action:** The API becomes reachable again.
- **Visible outcome:** The till says it has no connection, then shows "Borrel" by itself.
- **Backend side effect:** `pos_jwt_token` was never removed.

### Story S7: maintenance pauses a till without unpairing it
- **Actor:** paired till, then an unpaired one
- **Precondition:** Maintenance is turned on through the `setMaintenance` helper in `e2e/fixtures/scenario.ts`, which uses the API. The CLI command runs in another process, and `GET /ping` answers from the server's memory.
- **Action:** Both tills load. Maintenance is then turned off.
- **Visible outcome:** Both show the maintenance notice. Afterwards the first shows "Borrel" and the second a pairing code.
- **Backend side effect:** The first till's token was never removed.

### Story S8: a till whose point of sale was deleted goes back to pairing
- **Actor:** paired till
- **Precondition (Scenario CLI):** "Borrel" is deleted with `delete-pos` while the till shows it.
- **Action:** Nobody touches the till. It reloads its point of sale within a minute; the test moves the page clock forward.
- **Visible outcome:** It says it is no longer paired and shows a new code.
- **Backend side effect:** The request answered `401 INVALID_TOKEN`; `pos_jwt_token` is removed.

### Story S9: a till that was off for longer than its token lasts asks to be paired again
- **Actor:** till with an expired token
- **Precondition:** The stored token expired yesterday.
- **Action:** The page loads.
- **Visible outcome:** It says it is no longer paired and shows a new code.
- **Backend side effect:** The expired token is removed and not sent.

### Story S10: a till still gets its token when the first answer is lost
- **Actor:** unpaired till with an approved session
- **Precondition:** Anna has approved "Borrel", and the network drops the first successful answer to the till.
- **Action:** The till asks again. This matters because her phone already says the till is approved.
- **Visible outcome:** The till shows "Borrel".
- **Backend side effect:** The second claim with the same secret answers `200`. A claim with another secret answers `403` and does not close the session.

## 6. API & Data Contract

### Backend contract (`BE-till-pairing-session`, #708)

| Endpoint | Mounted | Result |
|---|---|---|
| `POST /v1/authentication/till-pairing/sessions` | Before `TokenMiddleware` | `201 { sessionId, deviceSecret, code, pairUrl, expiresAt }` |
| `POST /v1/authentication/till-pairing/sessions/:sessionId/claim` | Before `TokenMiddleware`, `deviceSecret` in the body | `202` waiting, `200` with the till's `AuthenticationResponse`, `403 INVALID_DEVICE_SECRET`, `404 SESSION_NOT_FOUND`, `410` expired, closed or point of sale deleted |
| `POST /v1/authentication/till-pairing/confirm` | After `TokenMiddleware`; full token, ToS accepted | Body `{ code, pointOfSaleId, sessionId? }`. `204`, or `400 INVALID_CODE`, `403`, `404` unknown till or session, `409` already approved, `410` expired or closed (also the fifth wrong code) |

- **Keep the public paths under `/sessions`.** Every `BaseController` answers `405` for anything below its own routes (`base-controller.ts:154-156`), so a public `/till-pairing` route would catch `/till-pairing/confirm` before the secure controller sees it.
- **Compute the relation from the validated body id.** Do not reuse `PointOfSaleController.getRelation(req)`: it reads `req.params.id` (`point-of-sale-controller.ts:578-595`), which is undefined here, and TypeORM ignores undefined filters (`database.ts:216`). The check would then run against an arbitrary till. Read organ membership from the database, not from the token, so someone who just left the organ cannot pair. Backend tests cover another organ's till (`403`) and an unknown till (`404`).
- **Approval happens once; collecting may repeat.** Confirm uses a conditional update like `QRService.confirm`. The 10 minutes limit confirming only. After approval the till has 10 more minutes to claim, and may repeat a claim with the same secret in that time, so a lost answer or short maintenance does not strand it. The till claims once more before it asks for a new session.
- **Claim checks the point of sale again** and answers `410` if it was deleted after approval.
- `deviceSecret` is random, stored as a hash and never in a URL. `code` is never returned after creation and is unique among open sessions.
- **Limits:** the wrong-code counter is one atomic update. There is no limit per person for confirming without `sessionId`, and none per address for creating sessions. Both wait for `BE-06`.
- The till never receives the operator's token or name.
- `pairUrl` is built from `config.app.frontendUrl`, like `QRService.asQRCodeResponse` (`qr-service.ts:36-43`), because the POS runs on its own origin.
- Confirming writes a new audit action `point_of_sale.pair` with the person and the point of sale.
- The till polls `claim` every two seconds. A WebSocket would need its own unauthenticated room, which #260 removed on purpose.

### Frontend

- **`packages/api/src/domains/till-pairing.ts`:** `useTillPairingSession()` (create, poll and claim), `usePairTill()` (confirm), `usePairableTills()` (all pages of `GET /points-of-sale`, filtered by the person's organs or `authenticate:all:User:pointOfSale`; without `get:all:PointOfSale` it skips the request and returns an empty list).
- **`packages/api/src/domains/pos-session.ts`:** `usePosSession()` tells the till what to show. The pure `resolvePosSession()` picks `unpaired`, `checking`, `paired`, `offline`, `maintenance` or `failed`. It also renews the token through `updateSessionClaims`, which keeps cached data.
- **`apps/pos`:** `SudososApiProvider` gets `tokenKey="pos_jwt_token"`. The till does not use `restoreSession`, which clears the token on every `401` and `403`.
- **`deviceSecret`** lives in memory only. A reload starts a new session.
- **Form:** a Zod schema for the code, which ignores case, spaces and the dash. The field does not add the dash while someone types, because that moves the cursor.
- **New `@sudosos/ui` primitive:** `QrCode`, always black on white, so phones can also read it in dark mode.
- **Scenario CLI:** `backend/cli/scenario/pos-till-pairing.ts` with `expire-till-pairing`, `inspect-till-pairing`, `arrange-till-token` and `delete-pos`.

## 7. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | An unpaired till cannot ask to be paired. Today an API key in the page URL solves that, but it is a permanent secret on a shared screen. Signing in on the till itself would put a full personal session and a password there. | Pair by phone and add `BE-till-pairing-session` first. | Approved (2026-12-24): by phone. |
| `N2` | Every organ member may pair their organ's tills, through the `User` role (`default-roles.ts:79-82`). | Keep it. A committee sets up its own till without an admin. | Approved (2026-12-24). |
| `N3` | A till token renews itself for as long as the device is used, and only deleting the point of sale stops it. Pairing a second device also leaves the first one paired. A stolen tablet therefore stays paired. | One point of sale may run on several devices. An "Unpair all devices" button in the backoffice ends every token of that point of sale and keeps the point of sale itself (`BE-till-unpair-all`). It does not block this slice, but the new POS does not go live without it. | Approved (2026-12-24) |
| `N4` | Someone can start a session on their own device and send a member the link and the code. The result is a till token that reads every user's name and balance (`default-roles.ts:180-186`). | A warning on `/pair`, plus the audit entry. Emailing the owning organ about each new pairing is possible later. | Approved (2026-12-24). |
| `N5` | Tills in use pair with an API key URL, which also repairs them after every restart. Phone pairing has no such fallback: a till that was off for longer than its token lasts (14 days by default), for example over the summer, needs someone with a phone (`S9`). | Accept. At cutover, pair each till once by phone, open the POS without the key in its URL, and delete the till's API key. | Approved (2026-12-24). Still check the start URL on a real till before cutover. |
| `N6` | A till that boots without any network cannot load the page and shows the browser's own error. | The till keeps a copy of its own page on the device and shows the "No connection" notice. It needs one earlier visit over HTTPS. | Approved (2026-12-30). |
| `N7` | A PIN, NFC or EAN session may fetch a till token through the existing exchange, on purpose, for switching tills (`authentication-secure-controller.ts:89-95`). A four-digit PIN is then enough for a self-renewing token, and nothing is logged. | Keep it for switching, but add the same audit entry (`BE-till-token-exchange-audit`). `pos/operator-unlock` decides whether switching needs more than a PIN. | Approved (2026-12-24). |

## 8. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-24).
- [x] All `N*` questions are resolved (2026-12-24).
- [x] This spec is merged on `next`.
- [x] `BE-till-pairing-session` shipped on `develop`, synced to `next`, and `@sudosos/api` regenerated.
- [x] `BE-till-claim-token-pos` (#710) merged on `develop` and synced to `next`.
- [x] `backend/docs/content/general/2-key-workflows.md` describes till pairing next to QR sign-in.
- [x] `e2e/specs/pos/till-pairing.spec.ts` covers `S1` to `S10` under `pos-screen` and `pos-tablet`.
- [x] Unit tests cover `resolvePosSession` and the code format.
- [x] Stories cover every state of the unpaired screen and of `/pair`: loading, empty, failed, expired and done.
- [x] `pnpm check` and `pnpm verify pos/till-pairing` pass, with proof screenshots.
- [x] [Project #14](https://github.com/orgs/GEWIS/projects/14) lists this slice as `Verified`.

**Before the new POS goes live:** "Unpair all devices" works in the backoffice (`N3`). Shipped in #713.

## 9. Backend Defects Observed

| ID | Tier | Defect & Evidence | Action |
|---|---|---|---|
| `BE-till-pairing-session` | Blocker | A till without a token could not start a pairing. | Shipped in #708. |
| `BE-till-claim-token-pos` | Blocker | The claimed token did not name its point of sale, so the POS refused it. | Shipped in #710. |
| `BE-till-unpair-all` | Hardening, required before go-live | No endpoint revoked the tokens of one point of sale. | Endpoint shipped in #706, the button in `backoffice/points-of-sale` in #713. |
| `BE-till-token-exchange-audit` | Hardening | `GET /authentication/points-of-sale/:id` handed out a till token without an audit entry. | Shipped in #705. |
| `BE-06` | Hardening | No rate limiting on authentication endpoints. | Existing row; the new public endpoint needs it. |
