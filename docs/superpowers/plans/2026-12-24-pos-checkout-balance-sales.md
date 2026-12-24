# POS Checkout, PR 1: Balance Sales Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members and cashiers record balance sales on the new till, and two tills on one point of sale show each other's sales live.

**Architecture:** `@sudosos/api` owns the WebSocket client, the sales list and the sale request. `apps/pos/src/features/checkout` holds pure order logic and the screen. The screen is a workspace that `operator-unlock` finds with a glob, because features may not import each other. It stays mounted through an outage or a lost sign-in, so an order survives both.

**Tech Stack:** React 19, TanStack Query, `socket.io-client` 4.8.4, generated SDK, Tailwind v4, `@sudosos/ui`, Storybook, vitest, Playwright, Scenario CLI.

**Spec:** `specs/pos/checkout.md`. Section 4 is the source of truth for behavior and copy, section 5 for scenarios. Positions: `docs/design/pos-layout.md`.

**Scope:** `S1` to `S12`, `S15`, `S16`. Not in this PR: `S13` (charging someone else on a self-service till) and `S14` (card payments). Neither button is shown. Banners shipped with `pos/operator-unlock`.

## Global Constraints

- Never read, copy or import anything under legacy `frontend/`. The one exception is `N1`: `rct-cash.wav` and `sad-trombone.wav` from `frontend/apps/point-of-sale/public/sounds/`.
- No change in `backend/src/`. A backend defect goes in `specs/BACKEND_ISSUES.md`.
- No code comments in `apps/`, `packages/`, `e2e/`. Reasons go in `docs/frontend-decisions.md`.
- `apps/` has no `useEffect`, `setTimeout`, `setInterval`, `fetch`, raw `useQuery`/`useMutation`, `socket.io-client` or module-level `let`.
- Money is whole cents. The total sent is computed from the revision the order started with.
- Every sales, buyer and balance query has `staleTime: 0`. Queries for a person sit under `tillUserKey(userId)`.
- Live connection: path `/ws/socket.io`, same origin. Test and production already serve it there.
- Countdown 3 seconds. Recheck every 3 seconds. Self-service gives up after 15 seconds. "Not live" reload every 10 seconds. Flight at most 300 ms. A sale of the last 10 minutes stands out.
- Locked controls stay within 8 px of the layout contract on 1280 x 1024, in every state and language. The 1333 x 800 tablet must work, but its positions are free.
- EN and NL locale files have the same keys. English copy is verbatim from the spec. Visible text says "website", never "wallet".
- Test names equal the spec's scenario titles.
- Commits are semantic, with lines up to 100 characters, and end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. A later fix goes into the commit it belongs to.

## Review Focus

1. **The network drops while a sale is being checked.** `GET /ping` fails too, and today the "No connection" screen would unmount the order and its key. The till keeps checking with the same key. Test in Task 4.
2. **A delete that arrives before its create, or an old list answer after a newer event.** The sale must not come back or go back to an older version. Test in Task 2.
3. **The person who opened a staffed till loses their session with products in the order.** The keypad covers the order, and the order is still there after the next sign-in. Test in Task 4.
4. **The till switches between staffed and self-service during a sale.** Nobody is signed out until the answer is in and the order is empty. Test in Task 4.
5. **Typing `nfc` or pressing Enter in a search field.** The card reader must not swallow letters, and Enter must not press a button. Tests in Tasks 6 and 7.

## File Structure

| File | Responsibility |
|---|---|
| `packages/api/src/live/live-client.ts` | One Socket.IO connection: join, leave, rejoin, status |
| `packages/api/src/live/live-provider.tsx` | `LiveProvider`, `useLiveRoom` |
| `packages/api/src/domains/pos-sales.pure.ts` | `PosSale`, merging events and lists |
| `packages/api/src/domains/pos-sales.ts` | Queries for sales, buyer search, buyer, cashiers |
| `packages/api/src/domains/record-sale.ts` | Sending a sale and naming its outcome |
| `packages/api/src/till/till-provider.tsx` | Gains `work` and `pointOfSale` that outlives an outage |
| `packages/ui/src/lib/use-countdown.ts`, `use-sound.ts`, `use-flight.tsx` | Timers, sound, flight |
| `apps/pos/src/layouts/workspace.tsx` | Finds the checkout workspace for `operator-unlock` |
| `apps/pos/src/features/checkout/hooks/*.pure.ts` | Order, panel, request, cashier places, sale state, affordability |
| `apps/pos/src/features/checkout/hooks/useCheckout.ts` | Binds the pure logic to the API hooks |
| `apps/pos/src/features/checkout/components/` | `ProductGrid`, `OrderRail`, `SalesHistory`, `BuyerPicker`, `CashierPicker`, `CheckoutButton`, `SaleNotice` |
| `apps/pos/src/features/checkout/workspace.tsx` | Exports `TillWorkspace` |

---

### Task 1: Live rooms

**Files:**
- Create: `packages/api/src/live/live-client.ts`, `live-client.test.ts`, `live-provider.tsx`, `live-provider.test.tsx`
- Modify: `pnpm-workspace.yaml` (catalog `socket.io-client: 4.8.4`), `packages/api/package.json`, `packages/api/src/index.ts`, `apps/pos/vite.config.ts`, `scripts/verify-app-server.mjs` and its test, `scripts/verify.mjs`, `packages/eslint-config/src/index.js` and `rules.test.ts`

**Interfaces, produced:**

```ts
export type PosRoom = `pos:${number}:transactions`;
export interface LiveEvents {
  'transaction:created': TransactionResponse;
  'transaction:updated': TransactionResponse;
  'transaction:deleted': { id: number; version: number; pointOfSale: { id: number }; from: { id: number } };
}
export type LiveHandlers = { [E in keyof LiveEvents]?: (event: LiveEvents[E]) => void };
export type LiveStatus = 'joining' | 'live' | 'lost';
export function LiveProvider(props: { token: string | null; children: ReactNode }): ReactElement;
export function useLiveRoom(room: PosRoom | null, handlers: LiveHandlers): { status: LiveStatus; joins: number };
```

`joins` goes up on every confirmed join, so a query can load again after it.

- [ ] **Step 1: Write the failing tests** against a fake socket that records `emit` and lets the test answer an acknowledgement.

| Test | Assertion |
|---|---|
| is live only after the server confirms | after `connect`: `joining`; after ack `{ ok: true, room }`: `live`, `joins` 1 |
| a refused join is lost and tries again | ack `{ ok: false, code: 'FORBIDDEN' }`: `lost`; a second `subscribe` after 10 s |
| an ack that never comes is lost after 5 seconds | status `lost` |
| joins again after every reconnect | `disconnect`, `connect`, ack: `joins` 2 |
| being removed from the room is lost and joins again | `room:removed` with this room: `lost`, then a new `subscribe` |
| a new token makes a new connection | rerender with another token: old socket closed, new one has `auth.token` of the new token |
| events of an old connection are ignored | event on the closed socket: no handler call |
| leaves on unmount | `unsubscribe` emitted, socket closed when no room is left |

In `verify-app-server.test.mjs`: a WebSocket upgrade to `/ws/socket.io/` reaches the `wsTarget` as `/socket.io/`, and an upgrade to any other path is closed. In `rules.test.ts`: importing `socket.io-client` in `apps/` is an error.

- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/api exec vitest run src/live`, `node --test scripts/verify-app-server.test.mjs`
- [ ] **Step 3: Implement.** Connect with `io({ path: '/ws/socket.io', auth: { token }, transports: ['websocket'] })`. `vite.config.ts` proxies `/ws` with `ws: true` to `VITE_WS_TARGET ?? 'http://localhost:8080'` and strips `/ws`. `startAppPreviewServer` gets `wsTarget`, handles `upgrade`, and `verify.mjs` passes `http://127.0.0.1:${wsPort}` to the POS server.
- [ ] **Step 4: Run them again.** Expected: PASS. Also `pnpm --filter @sudosos/eslint-config test`.
- [ ] **Step 5: Commit** `feat(api): add live rooms over one WebSocket connection`

### Task 2: The sales of a till

**Files:**
- Create: `packages/api/src/domains/pos-sales.pure.ts`, `pos-sales.pure.test.ts`, `pos-sales.ts`, `pos-sales.test.tsx`
- Modify: `packages/api/src/index.ts`

**Interfaces**
- Consumes: `useLiveRoom` (Task 1), `tillUserKey`, `TillPerson`.
- Produces:

```ts
export interface PosSale {
  id: number; version: number; createdAt: string;
  buyer: { id: number; name: string }; cashier: { id: number; name: string } | null;
  totalCents: number; products: { name: string; amount: number }[];
}
export interface SalesList { sales: PosSale[]; gone: Record<number, number> }
export type SaleEvent = { type: 'saved'; sale: PosSale } | { type: 'deleted'; id: number; version: number };
export function posSaleOf(response: TransactionResponse | BaseTransactionResponse): PosSale;
export function applySaleEvent(list: SalesList, event: SaleEvent): SalesList;
export function mergeLoadedSales(list: SalesList, loaded: readonly PosSale[]): SalesList;
export function usePosSales(posId: number): { sales: PosSale[] | undefined; failed: boolean; live: boolean; updatedAt: number; add: (sale: PosSale) => void };
export function useBuyerSales(input: { posId: number; buyerId: number | null; person: TillPerson | null }): { sales: PosSale[] | undefined; failed: boolean };
export function useBuyerSearch(posId: number, search: string): { buyers: UserSearchResponse[] | undefined; failed: boolean };
export function useTillBuyer(userId: number | null): { ofAge?: boolean; canGoIntoDebt?: boolean; balanceCents?: number; failed: boolean; reload: () => void };
export function useCashiers(posId: number): { associates: PointOfSaleAssociateUsersResponse | undefined; failed: boolean; reload: () => void };
```

- [ ] **Step 1: Write the failing tests**

| Test | Assertion |
|---|---|
| a sale that arrives twice shows once | two `saved` with the same id and version: one entry |
| a newer version replaces, an older one does not | versions 2 then 1: version 2 stays |
| a deleted sale stays away when its create arrives late | `deleted` v2, then `saved` v1: empty |
| a slow list answer does not undo a newer event | event v3, then loaded list with v2: v3 stays |
| a loaded list removes what the server no longer has | sale known before the request and missing from the answer within its time range: gone |
| a sale that arrived during the request stays | event newer than the newest loaded sale: kept |
| the newest is on top, equal times by id | descending `createdAt`, then descending `id` |
| loads after joining and after every reconnect | no request before the first join; one more request per `joins` |
| loads every 10 seconds while not live | fake timers, status `lost`: a request each 10 s, and selling is not blocked |
| an answer to an older search never replaces a newer one | "eli" answers after "elis": rows of "elis" |
| a member's own history asks with `fromId` and their token | path `/users/:id/transactions`, `fromId=:id`, `includeProducts=true` |
| a staffed buyer's history asks this point of sale | path `/points-of-sale/:id/transactions`, `fromId` |
| money queries are never cached as fresh | `staleTime` is 0 on every options object |

- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/api exec vitest run src/domains/pos-sales`
- [ ] **Step 3: Implement.** Load 50 sales with `includeProducts: true`. The search keeps the rows of the previous text until the new answer is there and passes `signal`. Live events also patch the buyer's list and the `latestTransaction` text of picker rows, never the order of those rows.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): follow the sales of a till live`

### Task 3: Recording a sale

**Files:**
- Create: `packages/api/src/domains/record-sale.ts`, `record-sale.test.tsx`
- Modify: `packages/api/src/index.ts`

**Interfaces, produced:**

```ts
export interface SaleAttempt { key: string; request: TransactionRequest }
export type SaleRefusal =
  | 'insufficient-balance' | 'not-cashier' | 'terms' | 'invalid' | 'sign-in' | 'maintenance' | 'deleted';
export type SaleOutcome =
  | { kind: 'recorded'; sale: PosSale }
  | { kind: 'refused'; reason: SaleRefusal }
  | { kind: 'no-answer' };
export function saleRefusalOf(error: ApiError): SaleRefusal | null;
export function useRecordSale(): (attempt: SaleAttempt, person: TillPerson) => Promise<SaleOutcome>;
```

- [ ] **Step 1: Write the failing tests**

| Answer | Outcome |
|---|---|
| `201` | `recorded` with the sale |
| `409 INSUFFICIENT_BALANCE` | `insufficient-balance` |
| `403 NOT_POS_CASHIER` | `not-cashier` |
| `403 TOS_NOT_ACCEPTED` | `terms` |
| `400 INVALID_TRANSACTION`, any other `400`, `409 IDEMPOTENCY_KEY_REUSED` | `invalid` |
| `403 INVALID_POS_TOKEN`, `403 POS_REQUIRES_AUTHENTICATION`, another `403`, `401` | `sign-in` |
| `503` | `maintenance` |
| `409 TRANSACTION_DELETED` | `deleted` |
| network failure, no answer in 10 s, `500`, `502`, `504` | `no-answer` |

Also: the header `Idempotency-Key` equals `attempt.key`; `Authorization` is the person's token; one call sends one request; nothing about the person stays in the mutation cache.

- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/api exec vitest run src/domains/record-sale`
- [ ] **Step 3: Implement** with `createTransaction`, `gcTime: 0`, `retry: false`, `networkMode: 'always'`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): record a sale and name why it was refused`

### Task 4: A workspace that survives an outage

**Files:**
- Create: `apps/pos/src/layouts/workspace.tsx`, `workspace.test.tsx`
- Modify: `packages/api/src/till/till-provider.tsx`, `use-till-person.ts`, `till-provider.test.tsx`, `apps/pos/src/features/till-pairing/views/TillView.tsx` and test, `apps/pos/src/features/operator-unlock/views/TillHomeView.tsx` and test, `apps/pos/src/main.tsx`
- Delete once Task 6 replaces them: `SignedInScreen.tsx`, `OpenTillScreen.tsx`, their stories

**Interfaces, produced:**

```ts
export type TillWork = 'none' | 'order' | 'sale';
interface TillContextValue {
  pointOfSale: PointOfSaleWithContainersResponse | null;
  setWork: (work: TillWork) => void;
}
export interface TillWorkspaceProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  person: TillPerson | null;
  requestSignIn: () => void;
  leave: () => void;
  openSettings: () => void;
  openLinkCard: () => void;
}
```

`pointOfSale` is the last one loaded for this till's token. `requestSignIn` is `leave` on a staffed till with the order kept.

- [ ] **Step 1: Write the failing tests**

| Test | Assertion |
|---|---|
| the idle lock waits for the answer to a sale | `setWork('sale')`, 40 s idle: still signed in; `setWork('none')`: locks at once |
| a change of mode waits for the order | `useAuthentication` flips with `'order'`: person stays, and `'none'` signs them out |
| a change of till never waits | till id changes with `'order'`: signed out |
| an outage hides an order and keeps it | state `offline` with `'order'`: notice visible, workspace mounted and `inert`; back to `paired`: same order |
| a sale being checked stays on screen without a connection | state `offline` with `'sale'`: no notice |
| a staffed order survives a lost sign-in | person becomes null: keypad visible, workspace mounted and `inert`; next person: same order |
| a self-service order ends with its member | person leaves: workspace unmounted |
| losing the pairing drops everything | state `unpaired`: workspace unmounted |

- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/api exec vitest run src/till`, `pnpm --filter @sudosos/pos exec vitest run`
- [ ] **Step 3: Implement.** `workspace.tsx` globs `../features/*/workspace.tsx` the way `TillLayout.tsx` globs `gate.tsx`. `LiveProvider` wraps the shell with the till's own token. A staffed workspace is keyed by till id, a self-service one by till id and visit.
- [ ] **Step 4: Run again,** and `pnpm verify pos/operator-unlock pos/till-pairing`. Expected: PASS, no scenario changed.
- [ ] **Step 5: Commit** `feat(pos): keep an open order through an outage or a lost sign-in`

### Task 5: Order logic

**Files:** Create in `apps/pos/src/features/checkout/hooks/`, each with a `*.pure.test.ts`: `order.pure.ts`, `order-panel.pure.ts`, `sale-request.pure.ts`, `cashier-slots.pure.ts`, `sale-state.pure.ts`, `products.pure.ts`. Modify `cart.pure.ts` (drop `alcoholPercentage`, `hasAlcoholicItem`, `violatesDebtLimit`; add `name`, `sellerId`, `containerRevision`).

**Interfaces, produced:**

```ts
export interface Order { pointOfSale: PointOfSaleWithContainersResponse | null; lines: CartLine[] }
export function addProduct(order: Order, current: PointOfSaleWithContainersResponse, containerId: number, productId: number): Order;
export function removeGone(order: Order, current: PointOfSaleWithContainersResponse): { order: Order; removed: string[] };
export function visibleProducts(pos: PointOfSaleWithContainersResponse, filter: { categoryId: number | null; search: string }): Tile[];
export function leftToSpendCents(input: { balanceCents?: number; canGoIntoDebt?: boolean; orderCents: number }): number | null;
export function panelOf(input: { hasProducts: boolean; buyerId: number | null }): 'till-sales' | 'buyer-sales' | 'order';
export function saleRequestOf(order: Order, buyerId: number, cashierId: number): TransactionRequest;
export function attemptFor(previous: SaleAttempt | null, request: TransactionRequest, newKey: string): SaleAttempt;
export interface CashierPlace { id: number; name: string; slot: number | null }
export function cashierPlaces(associates: PointOfSaleAssociateUsersResponse): CashierPlace[];
export function slotBox(index: number): { x: number; y: number };
export type SaleState =
  | { at: 'ordering' } | { at: 'countdown'; left: 1 | 2 | 3 } | { at: 'picking-cashier' }
  | { at: 'recording'; attempt: SaleAttempt } | { at: 'checking'; attempt: SaleAttempt; since: number; signIn: boolean }
  | { at: 'recorded'; sale: PosSale } | { at: 'refused'; reason: SaleRefusal } | { at: 'unconfirmed' };
export function nextSaleState(state: SaleState, event: SaleStateEvent, selfService: boolean): SaleState;
```

- [ ] **Step 1: Write the failing tests**

| Function | Assertions |
|---|---|
| `addProduct` | two containers with the same product: two lines. A new revision while the order has products: the line keeps the old price. First product of an empty order: takes the current revision |
| `visibleProducts` | `preferred` first, then name; `Ä` sorts beside `A`; same order whatever is in the order |
| `leftToSpendCents` | 260, may not go into debt, order 220: 40. Unknown balance or `canGoIntoDebt: true`: null |
| `panelOf` | the three rows of the spec's table |
| `saleRequestOf` | one sub-transaction per container with `to` the container owner; totals 3 x 110 + 155 = 485; `createdBy` is the cashier |
| `attemptFor` | same request: same key. Other product, buyer or cashier: new key |
| `cashierPlaces` | member and cashier once, at the member place; `owner` absent; slot 0 empty stays empty; cashiers without index have `slot: null`, by name |
| `slotBox` | index 0: 67, 147. Index 4: 340.5, 243. Index 16: 340.5, 627 |
| `nextSaleState` | see below |

`nextSaleState`: a second cashier tap while `recording` or `checking` changes nothing. A tap during the countdown gives `ordering`. `no-answer` gives `checking` with the same attempt, and again `no-answer` or `maintenance` stays there with the same `since`. `sign-in` while checking gives `signIn: true` on a staffed till. 15 s of checking gives `unconfirmed` on self-service only. `recorded` from any attempt other than the current one changes nothing.

- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/pos exec vitest run checkout`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(pos): add the order and sale logic of the till`

### Task 6: The checkout screen and its history

**Files:**
- Create: `workspace.tsx`, `views/CheckoutView.tsx`, `hooks/useCheckout.ts`, `components/ProductGrid.tsx`, `OrderRail.tsx`, `SalesHistory.tsx`, `CheckoutButton.tsx`, `checkout.stories.tsx`, `locales/{en,nl}.json` in `apps/pos/src/features/checkout/`; `backend/cli/scenario/pos-checkout.ts`; `e2e/drivers/checkout-driver.ts`; `e2e/specs/pos/checkout.spec.ts`
- Modify: `apps/pos/src/features/operator-unlock/hooks/useTillKeys.ts` moves to `apps/pos/src/layouts/`, `e2e/fixtures/scenario.ts`, `e2e/specs/pos/layout.spec.ts`

**Interfaces**
- Consumes: Tasks 2, 4 and 5.
- Produces: `useCheckout(props: TillWorkspaceProps)` returning `{ order, buyer, sale, panel, tiles, left, add, remove, pickBuyer, lockBuyer, checkout, stop, chargeAs, stopChecking }`; Scenario command `arrange-checkout --self-service` that returns the point of sale, products, buyers and cashiers of section 5; `CheckoutDriver`.

- [ ] **Step 1: Write the failing tests**
  - Stories per state: products loading, failed, empty search; the three panels; "Not live"; a 40-character buyer name; lock button visible. Loading and loaded have the same size.
  - Component: ten fast taps add ten; a tile that cannot be afforded adds nothing and says "€0.40 left, Cola costs €1.10"; a new sale while scrolled down keeps the place and shows "1 new sale"; typing `nfc` in the product search puts `nfc` in the field; Enter in the search presses no button.
  - Playwright: `S4: two tills on one point of sale show each other's sales`, `S5: a till that lost its connection catches up`, `S6: a corrected or deleted sale changes on both tills`, `S9: the order panel goes from the till's sales, to the buyer's, to the order`.
  - Layout: every box of "Checkout", in English and Dutch.
- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/pos exec vitest run checkout`, `pnpm verify pos/checkout`
- [ ] **Step 3: Implement.** Sales, corrections and deletions during a test go through the HTTP API, because the Scenario CLI is another process and its changes reach no socket. `S5` cuts the connection with `page.routeWebSocket`.
- [ ] **Step 4: Run again.** `S9` waits for Task 7's picker and is enabled there. Expected: the others PASS.
- [ ] **Step 5: Commit** `feat(pos): show products, the order and the live sales of a till`

### Task 7: The buyer picker

**Files:** Create `components/BuyerPicker.tsx`, `buyer-picker.stories.tsx`, `BuyerPicker.test.tsx`. Modify `OrderRail.tsx`, `useCheckout.ts`, locales, e2e files.

**Interfaces, consumed:** `useBuyerSearch`, `useTillBuyer`, `leftToSpendCents`.

- [ ] **Step 1: Write the failing tests**
  - Component: focus is in the search field on open; a live sale changes the text of a row and not the order; someone with `NOT_ACCEPTED` is dimmed, says "Cannot buy: terms not accepted" and cannot be picked; "-18" has the accessible name "Under 18"; no balance in any row; closing keeps the order and the buyer; picking another buyer releases the lock.
  - Playwright: `S7: the cashier sees that a round was already entered`, `S8: the most likely buyer comes first, despite a typo`, `S9`, `S11: a cashier sees that a buyer is under 18 and can still sell alcohol` up to picking.
  - Layout: every box of "Buyer picker", and the order header with no buyer, a short name, 40 characters and the lock button.
- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/pos exec vitest run BuyerPicker`
- [ ] **Step 3: Implement.** On a self-service till the buyer is the member and the button does nothing.
- [ ] **Step 4: Run again,** and `pnpm verify pos/checkout`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pos): find a buyer and see what they last bought`

### Task 8: Staffed checkout, failures and sounds

**Files:**
- Create: `components/CashierPicker.tsx`, `SaleNotice.tsx`, their stories and tests; `packages/ui/src/lib/use-sound.ts`, `use-countdown.ts` and tests; `apps/pos/public/sounds/sale-recorded.wav` (from `rct-cash.wav`), `sale-failed.wav` (from `sad-trombone.wav`)
- Modify: `useCheckout.ts`, locales, e2e files

**Interfaces, produced, `@sudosos/ui`:**

```ts
export function useSound(url: string): { play: () => void };
export function useCountdown(input: { running: boolean; from: number; onZero: () => void }): number;
export function useRepeat(delayMs: number | null, onTick: () => void): void;
```

- [ ] **Step 1: Write the failing tests**
  - Component: one test per row of the spec's "When a sale fails" table, asserting the copy, whether the order is kept and where the till goes. `invalid` with a removed product names the lines. `deleted` clears the order and says the sale was recorded and deleted since. A sound that rejects changes nothing.
  - Playwright: `S3: a cashier's tap records the sale at once, and only once`, `S10: a lost answer does not charge anyone twice`, `S11`, `S12: someone who may not go into debt cannot spend more than they have`, `S15: a sale can be heard`, the cashier half of `S16: someone who may not go into debt cannot add what they cannot pay`.
  - Layout: the cashier picker with 15 members on indexes 0 to 16 without 4 and 9, with slot 0 empty, with two members, with 30 members.
- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/pos exec vitest run checkout`, `pnpm --filter @sudosos/ui exec vitest run use-sound use-countdown`
- [ ] **Step 3: Implement.** `S10` lets the request reach the server with `route.fetch()` and then aborts the answer. `S15` counts calls to `HTMLMediaElement.prototype.play`.
- [ ] **Step 4: Run again,** and `pnpm verify pos/checkout`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pos): record a sale on a staffed till`

### Task 9: Self-service checkout

**Files:** Create `packages/ui/src/lib/use-flight.tsx` and test. Modify `CheckoutButton.tsx`, `ProductGrid.tsx`, `useCheckout.ts`, locales, e2e files.

**Interfaces, produced, `@sudosos/ui`:** `useFlight(): { layer: ReactNode; fly: (from: Element, to: Element, image: string | null) => void }`

- [ ] **Step 1: Write the failing tests**
  - Component: the total changes at the tap, before the flight ends; the flight layer has `pointer-events: none`; no flight on a staffed till or with reduced motion; signing out during the countdown sends nothing; after 15 seconds without an answer the till locks and says "We could not confirm your purchase. Look on the website before you try again."
  - Playwright: `S1: a member buys products and the till locks behind them`, `S2: stopping the countdown records nothing`, the member half of `S16`.
- [ ] **Step 2: Run and see them fail:** `pnpm --filter @sudosos/ui exec vitest run use-flight`, `pnpm --filter @sudosos/pos exec vitest run checkout`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again,** and `pnpm verify pos/checkout`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pos): let a member buy on a self-service till`

### Task 10: Whole-slice proof

**Files:** Modify `docs/frontend-decisions.md`, `docs/frontend-architecture.md`, `docs/design/pos-layout.md` (tests section), `specs/pos/checkout.md` (file list, "website" copy, ticked boxes for PR 1).

- [ ] **Step 1:** `pnpm check`, `pnpm build:apps`, `pnpm verify pos/checkout pos/operator-unlock pos/till-pairing pos/layout`. Expected: PASS in `pos-screen` and `pos-tablet`.
- [ ] **Step 2:** Look at every proof screenshot in both sizes, light and dark, English and Dutch.
- [ ] **Step 3:** Write the decisions: why the workspace stays mounted, why deletions are remembered, why the key depends on the request, why tests change sales over HTTP.
- [ ] **Step 4: Commit** `docs(pos): record balance sales as implemented`
