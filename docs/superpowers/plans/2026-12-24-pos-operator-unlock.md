# POS Operator Unlock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People unlock a paired till with a PIN or card, it locks itself after 30 seconds, and organ members can switch or unpair it.

**Architecture:** `@sudosos/api` owns everything about the signed-in person: the calls, the in-memory token, the idle lock and the renewal, exposed by one `TillProvider`. `apps/pos/src/features/operator-unlock` holds the screens and pure logic. `apps/pos/src/layouts/TillLayout.tsx` puts the pairing gate around the unlock screens, and finds the gate with a glob because features may not import each other.

**Tech Stack:** React 19, TanStack Router/Query, generated SDK in `packages/api/src/generated`, Tailwind v4, Radix through `@sudosos/ui`, Storybook, vitest, Playwright, Scenario CLI (commander).

**Spec:** `specs/pos/operator-unlock.md`. Section 4 is the source of truth for behavior and copy, section 5 for scenarios. Positions: `docs/design/pos-layout.md`.

## Global Constraints

- Never read, copy or import anything under legacy `frontend/`. No change in `backend/src/`.
- No code comments in `apps/`, `packages/`, `e2e/`. Reasons go in `docs/frontend-decisions.md`.
- `apps/` has no `useEffect`, `setTimeout`, `setInterval`, `fetch`, raw `useQuery`/`useMutation`, `radix-ui` or module-level `let`. Hook files are `use*.ts` or `*.pure.ts`.
- A person's token, PIN and card code are never stored, logged or put in an address. `pos_jwt_token` stays the till's.
- Idle time: 30 seconds. Card timeout: 1 second. Renewal: every 30 minutes, retried every minute.
- Locked controls stay within 8 px of the layout contract on 1280 x 1024, in every state and language. The 1333 x 800 tablet must work, but its positions are free.
- EN and NL locale files have the same keys. English copy is verbatim from the spec. Dutch is natural Dutch.
- Every screen has a story per state. Test names equal the spec's scenario titles.
- Semantic commits with a body line limit of 100 characters, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. A later fix goes into the commit it belongs to.

## Differences from the spec's file list

The behavior is the same. The spec's section 6 is updated in Task 8.

- `idle.pure.ts` lives in `packages/api/src/till/`, because the person's token and its lock live there and a package cannot import from an app.
- The Scenario CLI gets only two new commands. `arrange-user`, `profile-member`, `profile-nfc`, `arrange-pos` and `arrange-till-token` already make the members, cards and tills.

## Review Focus

1. **A card tap while a button has focus.** The reader ends with Enter, which would click the focused button, such as "Sign out" or the last key. Nothing may be clicked. Tests in Tasks 1, 4 and 5.
2. **A till that slept past the deadline.** The first touch must lock it, not extend the session or press what is under the finger. Test in Task 1.
3. **A till changed between staffed and self-service in the backoffice while someone is signed in.** The person is signed out. Otherwise a cashier's account stays open to everyone. Test in Task 3.
4. **A sign-in answer that arrives after the lock.** It is dropped and nobody is signed in. Test in Task 4.
5. **The person who opened a staffed till becomes inactive.** The next renewal closes the till instead of leaving it open with an account that cannot sell. Test in Task 3.

---

### Task 1: Idle timer, window keys and card reader

**Files:**
- Create: `packages/api/src/till/idle.pure.ts`, `packages/api/src/till/use-idle-timer.ts`, `packages/api/src/till/idle.test.tsx`
- Create: `packages/ui/src/lib/use-window-keys.ts`, `packages/ui/src/lib/use-window-keys.test.tsx`
- Create: `apps/pos/src/features/operator-unlock/hooks/card-reader.pure.ts`, `card-reader.pure.test.ts`
- Modify: `packages/api/src/index.ts`, `packages/ui/src/index.ts`

**Interfaces:**
- Produces, `@sudosos/api`:
  - `TILL_IDLE_MS = 30_000`
  - `idleDeadline(input: { lastActivityAt: number; idleMs: number; endsAt?: number }): number`, the earlier of the two
  - `useIdleTimer(input: { enabled: boolean; idleMs?: number; endsAt?: number; onIdle: () => void }): void`
- Produces, `@sudosos/ui`: `useWindowKeys(onKey: (event: KeyboardEvent) => void): void`, a capture listener on `window` for `keydown`
- Produces, app: `readCard(state: CardReaderState, key: string, now: number): { state: CardReaderState; handled: boolean; code?: string }`, with `idleCardReader: CardReaderState`

- [ ] **Step 1: Write the failing tests**

`idle.test.tsx`, with fake timers:

| Test | Assertion |
|---|---|
| locks 30 seconds after the last activity | activity at 29 s: not called at 58.9 s, called once at 59 s |
| counts every kind of activity | `pointerdown`, `pointermove`, `wheel`, `scroll` in an inner element, `keydown`, `touchstart` each extend it |
| locks at `endsAt`, also while someone is active | `endsAt` 10 s ahead with activity every second: called at 10 s |
| a touch after the deadline locks and does not extend | move only `Date.now()` 40 s on, dispatch `pointerdown` on a button: `onIdle` called once, the button's `click` handler not called when `onIdle` unmounts it |
| does nothing while disabled, and starts fresh when enabled | no call after 60 s disabled; 30 s after enabling: called |

`card-reader.pure.test.ts`:

```ts
expect(type(['n', 'f', 'c', '0', '4', 'e', '1', 'Enter'])).toMatchObject({ code: '04e1' });
expect(type(['n', 'f', 'c', 'Shift', 'A', 'b', 'NumpadEnter'])).toMatchObject({ code: 'Ab' });
expect(type(['5']).handled).toBe(false);
expect(type(['n', '5']).handled).toBe(true);
expect(type(['n', 'f', 'c', 'Enter']).code).toBeUndefined();
expect(type(['n', 'x', '1', 'Enter']).code).toBeUndefined();
```

Also: `n` at 0 ms and `5` at 1001 ms gives `handled: false`; a full card typed after a stray `n` 1001 ms earlier gives its code. `type` is a test helper that feeds keys 5 ms apart and returns the last result.

`use-window-keys.test.tsx`: a handler that calls `preventDefault()` on Enter keeps a focused button from being clicked, and the listener is gone after unmount.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @sudosos/api exec vitest run src/till`, `pnpm --filter @sudosos/ui exec vitest run src/lib/use-window-keys.test.tsx`, `pnpm --filter @sudosos/pos exec vitest run card-reader`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

- `useIdleTimer`: one timeout for the time that is left, compared with `Date.now()` when it fires and on every activity event. Activity past the deadline calls `onIdle` inside `flushSync`, so the element under the finger is gone before `click`. Listen on `window` with `{ capture: true, passive: true }`.
- `readCard`: `event.key` of the number pad is also `Enter`; accept both names. Printable means `key.length === 1`. The prefix is exactly `nfc`; the code is not changed in any way. The timeout is checked on the next key, so it needs no timer.

- [ ] **Step 4: Run the same commands.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): add the idle timer and card reading for a till`

### Task 2: Calls for signing in and managing a till

**Files:**
- Create: `packages/api/src/domains/till-user.ts`, `packages/api/src/domains/till-user.test.tsx`
- Modify: `packages/api/src/index.ts`

**Interfaces:**
- Consumes: `sessionFromAuthResponse`, `SessionState`, `refreshSessionToken`, `mayPairTill`, `activeOrgans`, `fetchAllPages`, `can` from `rbac.ts`
- Produces:

```ts
export type TillCredentials =
  | { method: 'member-pin'; memberId: number; pin: string }
  | { method: 'user-pin'; userId: number; pin: string }
  | { method: 'card'; code: string };

export type TillPerson = SessionState & {
  token: string;
  user: SessionUser;
  endsAt: number;
};

export type TillSignInFailure = 'wrong' | 'network' | 'maintenance' | 'unknown';
export type TillRefusal = 'inactive' | 'terms';

export function tillPersonFrom(response: AuthenticationResponse, now: number): TillPerson;
export function tillRefusal(person: TillPerson): TillRefusal | null;
export function tillSignInFailure(error: unknown): TillSignInFailure;
export function isTillAdmin(person: TillPerson): boolean;
export function mayUnpairTill(person: TillPerson, ownerId: number): boolean;
export function tillUserKey(userId: number): readonly ['till-user', number];

export function useTillSignIn(posId: number): {
  signIn: (credentials: TillCredentials) => Promise<TillPerson>;
};
export function useTillAssociates(posId: number): { load: () => Promise<PointOfSaleAssociateUsersResponse> };
export function useOwnTills(person: TillPerson): {
  tills: PointOfSaleResponse[] | undefined;
  isError: boolean;
  refetch: () => void;
};
export function useSwitchTill(person: TillPerson): UseMutationResult<void, ApiError, number>;
export type LinkCardFailure = 'in-use' | 'network' | 'unknown';
export function linkCardFailure(error: unknown): LinkCardFailure;
export function useLinkCard(person: TillPerson): UseMutationResult<void, ApiError, string>;
```

- [ ] **Step 1: Write the failing tests** in `till-user.test.tsx`, with the `fetch` stub and token helpers from `till-pairing.test.tsx`

| Test | Assertion |
|---|---|
| each method calls its endpoint with the till token | `POST /authentication/member/pin` `{ memberId: 12345, pin: '2468', posId: 5 }`; `/authentication/pin` `{ userId: 12, pin, posId }`; `/authentication/nfc` `{ nfcCode, posId }`; `Authorization` is the till's |
| a sign-in leaves nothing behind | after success and after `401`, no mutation in `queryClient.getMutationCache()` and no storage value contains the PIN or the person's token |
| an offline sign-in fails at once | `fetch` rejects: `'network'`; going online sends no second request |
| failures | `401 INVALID_CREDENTIALS` and `401 USER_NOT_FOUND` give `'wrong'`; `401 INVALID_TOKEN` gives `'unknown'`; `503` gives `'maintenance'` |
| refusals | `active: false` gives `'inactive'`, also without accepted terms; `NOT_ACCEPTED` gives `'terms'`; `NOT_REQUIRED` gives `null` |
| `endsAt` ignores a wrong till clock | token with `iat` an hour behind `now` and `exp = iat + 3600`: `endsAt === now + 3_600_000` |
| own tills | sends the person's token, loads the second page of 501 tills, key starts with `['till-user', id]`; someone in no organ sends nothing and gets `[]` |
| switching stores the new till token | `GET /authentication/points-of-sale/7` with the person's token; `pos_jwt_token` becomes the answer's token; cached queries of the old till are gone; a `403` changes nothing |
| linking | `PUT /users/9/authenticators/nfc` `{ nfcCode }` with the person's token; `400 { valid: false }` gives `'in-use'` |
| a rotated person token is ignored | an answer with `Set-Authorization` leaves `pos_jwt_token` unchanged |

- [ ] **Step 2: Run and see them fail.** `pnpm --filter @sudosos/api exec vitest run src/domains/till-user.test.tsx`
- [ ] **Step 3: Implement.** Every request for a person passes `headers: { Authorization: 'Bearer ' + person.token }`. Sign-in uses `gcTime: 0`, `networkMode: 'always'` and `reset()` when it settles. `endsAt = now + (exp - iat) * 1000`. `isTillAdmin` is `can('authenticate', 'all', 'User', 'pointOfSale')`; do not use `create:all:Transaction`, because every authorized buyer has it. `useSwitchTill` stores the answer with `setSession`, which already clears the cached queries.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): sign people in at a till and manage it for them`

### Task 3: `TillProvider`, the person's lifetime

**Files:**
- Create: `packages/api/src/till/till-provider.tsx`, `packages/api/src/till/use-till-person.ts`, `packages/api/src/till/till-provider.test.tsx`
- Modify: `packages/api/src/domains/pos-session.ts`, `packages/api/src/domains/till-pairing.test.tsx`, `packages/api/src/index.ts`

**Interfaces:**
- Consumes: Task 1 `useIdleTimer`, Task 2 `TillPerson`, `tillRefusal`, `tillUserKey`
- Produces:

```ts
export function usePosSession(): { posSession: PosSession; unpair: () => void };

export function useTillPerson(input: { lifetime: 'idle' | 'renewed' }): {
  person: TillPerson | null;
  enter: (person: TillPerson) => void;
  leave: () => void;
};

export interface TillContextValue {
  posSession: PosSession;
  unpair: () => void;
  person: TillPerson | null;
  enter: (person: TillPerson) => void;
  leave: () => void;
}
export function TillProvider({ children }: { children: ReactNode }): ReactElement;
export function useTill(): TillContextValue;
```

`useTillPerson` is separate because Settings on a staffed till needs a second, short-lived person next to the one who opened it.

- [ ] **Step 1: Write the failing tests**

| Test | Assertion |
|---|---|
| a self-service till forgets the person after 30 seconds | `person` is null at 30 s; no query left under `['till-user', id]`; a request in flight is aborted |
| a staffed till stays open | still there after two hours; one `GET /authentication/refresh-token` with the person's token per 30 minutes; `person.token` is the newest |
| a failed renewal is tried again every minute | `500`, then success 60 s later; the person stays |
| a rejected token ends it, not the pairing | `401 INVALID_TOKEN` for the person's token: `person` null, `pos_jwt_token` unchanged |
| an inactive opener closes the till | a renewal with `active: false`: `person` null |
| a late renewal does not bring someone back | `leave()` while the renewal is open: `person` stays null |
| changing the kind of till signs the person out | the till reloads with the other `useAuthentication`: `person` null |
| another till or a lost pairing signs the person out | after `setSession` for till 7, and after a rejected till token |
| offline keeps the clock running | failed ping at 10 s: the self-service person is gone at 30 s, the staffed person stays |
| unpairing on purpose is not a lost pairing | `unpair()`: `{ state: 'unpaired', lostPairing: false }` and no `pos_jwt_token`; a rejected till token still gives `lostPairing: true` |

- [ ] **Step 2: Run and see them fail.** `pnpm --filter @sudosos/api exec vitest run src/till src/domains/till-pairing.test.tsx`
- [ ] **Step 3: Implement**
  - `TillProvider` calls `usePosSession()` once and remembers the last paired `{ id, useAuthentication }`, because `offline` and `maintenance` carry no till. `lifetime` is `'idle'` when `useAuthentication` is true. A change of either value calls `leave()`.
  - The renewal is a query under `[...tillUserKey(id), 'renew']` with `networkMode: 'always'` and `gcTime: 0`. It applies its answer only if the person still holds the token it sent, and calls `leave()` when `tillRefusal` is not null.
  - `useTillPerson` listens to `onInvalidToken` and compares the rejected token with the person's. `leave()` cancels and removes `tillUserKey(id)`. Unmounting does the same.
  - `endsAt` is only used for `'idle'`.
  - `unpair` calls `logout()` and then sets `hadToken` to false.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): keep the person at a till in memory and lock it when idle`

### Task 4: The locked screen

**Files, in `apps/pos/src/features/operator-unlock/`:**
- Create: `hooks/keypad.pure.ts`, `hooks/keypad.pure.test.ts`, `hooks/may-open-till.pure.ts`, `hooks/may-open-till.pure.test.ts`, `hooks/useUnlock.ts`, `hooks/useTillKeys.ts`
- Create: `components/Keypad.tsx`, `components/UnlockPad.tsx`, `components/LockedScreen.tsx`, `components/RefusalNotice.tsx`, `components/unlock.stories.tsx`
- Create: `views/LockedView.tsx`, `views/LockedView.test.tsx`, `locales/en.json`, `locales/nl.json`
- Move: `features/till-pairing/components/TillFrame.tsx` to `apps/pos/src/layouts/TillFrame.tsx`, and update its imports

**Interfaces:**
- Consumes: Tasks 1 to 3
- Produces:

```ts
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'E' | 'back' | 'next';
export interface KeypadState { field: 'number' | 'pin'; number: string; pin: string }
export const emptyKeypad: KeypadState;
export function pressKey(state: KeypadState, key: KeypadKey): { state: KeypadState; submit?: TillCredentials };
export function keypadKeyOf(eventKey: string): KeypadKey | null;

export function mayOpenTill(person: TillPerson, associates: PointOfSaleAssociateUsersResponse): boolean;

export type UnlockStatus = 'typing' | 'checking' | TillSignInFailure | 'unknown-card';
export type Refusal = TillRefusal | 'not-a-cashier';
export function useUnlock(input: {
  posId: number;
  purpose: 'buy' | 'open' | 'settings';
  onEnter: (person: TillPerson) => void;
}): {
  keypad: KeypadState;
  status: UnlockStatus;
  refusal: Refusal | null;
  press: (key: KeypadKey) => void;
  selectField: (field: KeypadState['field']) => void;
  closeRefusal: () => void;
  submitCard: (code: string) => void;
};

export function useTillKeys(input: {
  onCard: (code: string) => void;
  onKey?: (key: KeypadKey) => void;
}): void;
```

`useTillKeys` is the only caller of `useWindowKeys`. Each screen or dialog that is open calls it for itself, and it calls `preventDefault()` for every key that `readCard` handles, also when the card does nothing.

`<UnlockPad>` draws the fields, the message and the keypad from that result. `LockedView` and the Settings dialog both use it.

- [ ] **Step 1: Write the failing keypad tests**

```ts
expect(typed('12345')).toMatchObject({ field: 'pin', number: '12345' });
expect(submitted('123452468')).toEqual({ method: 'member-pin', memberId: 12345, pin: '2468' });
expect(submitted('E12>2468')).toEqual({ method: 'user-pin', userId: 12, pin: '2468' });
expect(submitted('123>2468')).toEqual({ method: 'member-pin', memberId: 123, pin: '2468' });
expect(typed('E12345')).toMatchObject({ field: 'number', number: 'E12345' });
expect(typed('1E2')).toMatchObject({ number: '12' });
expect(typed('E>')).toMatchObject({ field: 'number', number: 'E' });
expect(typed('>')).toMatchObject({ field: 'number', number: '' });
expect(typed('12345<')).toMatchObject({ field: 'number', number: '12345' });
expect(typed('12345<<')).toMatchObject({ field: 'number', number: '1234' });
expect(typed('12345<9')).toMatchObject({ field: 'number', number: '12345' });
```

`>` is `next` and `<` is `back` in the test helpers. A number with `E` stops at nine digits. `keypadKeyOf` maps `e` and `E` to `'E'`, `Backspace` to `'back'`, `Enter` to `'next'` and everything else but digits to `null`.

`may-open-till.pure.test.ts`: true for the owner, an owner member, a cashier and a till admin; false for a stranger and for an authorized buyer with `create:all:Transaction`.

- [ ] **Step 2: Write the failing view tests** in `LockedView.test.tsx`, with the calls of `@sudosos/api` mocked as in `TillView.test.tsx`

| Test | Assertion |
|---|---|
| nine taps sign a member in | one call, `enter` gets the person |
| a wrong PIN keeps the number | text "Number or PIN is wrong", `keypad.number` `12345`, PIN empty; four more taps submit again |
| taps while checking are ignored | a fifth PIN tap does not show up after a failure |
| a late answer is dropped | 30 s idle during the request, then success: `enter` not called |
| a half-typed number disappears | after 30 s the field is empty |
| a card signs in without a digit in the field | code sent unchanged; `401` shows the linking text for this kind of till |
| inactive and unaccepted terms | the text from the spec, `enter` not called, gone after "Close" and after 30 s |
| a stranger cannot open a staffed till | "You cannot ring up sales on this till.", `enter` not called |
| a failed associates request | the network message, `enter` not called |
| a card does not press the last key | after a tap on `5`, a card that ends with Enter adds no second `5` |
| the PIN is not in the page | the DOM holds four dots, never `2468` |

- [ ] **Step 3: Run and see them fail.** `pnpm --filter @sudosos/pos exec vitest run operator-unlock`
- [ ] **Step 4: Implement**
  - Keys follow the layout contract: 95 x 95, x 485 / 592 / 699, y 252 / 359 / 466 / 573 on 1280 x 1024. Position the pad from the screen's top, not from the fields, and reserve the message's space.
  - Keys call `preventDefault()` on `pointerdown`, so they never take focus and a later Enter cannot press them again. They still work from a keyboard.
  - `useUnlock` counts attempts and ignores an answer from an older one. Idle, unmount and `closeRefusal` start a new attempt.
  - Purpose `'open'` also loads the associates and checks `mayOpenTill`. Purpose `'settings'` only checks `tillRefusal`.
  - `LockedView` reads the till from `useTill()`. A staffed till has the title "Sign in to open this till".
  - Copy: spec section 4, "Locked till", "Card" and "Refused at sign-in". Network: "No connection. Try again." Maintenance: "SudoSOS is in maintenance. Try again later." Unknown: "Something went wrong. Try again."
- [ ] **Step 5: Add stories:** `Empty`, `TypingNumber`, `TypingPin`, `Checking`, `Wrong`, `UnknownCard`, `Inactive`, `TermsNotAccepted`, `StaffedTill`, `NotACashier`, `EmptyOnTablet`. A play function checks that the boxes of all twelve keys are the same in `Empty`, `Checking` and `Wrong`.
- [ ] **Step 6: Run** the command from Step 3 and `pnpm check`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(pos): unlock a till with a PIN or a card`

### Task 5: Compose the till and its signed-in screens

**Files:**
- Create: `apps/pos/src/layouts/TillLayout.tsx`, `apps/pos/src/layouts/TillLayout.test.tsx`
- Create: `apps/pos/src/features/till-pairing/gate.tsx`
- Create, in `features/operator-unlock/`: `routes.tsx`, `views/TillHomeView.tsx`, `views/TillHomeView.test.tsx`, `components/SignedInScreen.tsx`, `components/OpenTillScreen.tsx`, and stories for both screens
- Modify: `apps/pos/src/router.tsx`, `apps/pos/src/features/till-pairing/views/TillView.tsx` and its test, its locale files and `screens.stories.tsx`
- Delete: `features/till-pairing/routes.tsx`, `components/PairedScreen.tsx`

**Interfaces:**
- Consumes: `TillProvider`, `useTill`, `LockedView`, `useTillKeys`
- Produces:
  - `gate.tsx` exports `TillGate({ children }: { children: ReactNode })`: the pairing screen or a notice, or `children` once paired
  - `SignedInScreen({ name, onSignOut, onOpenSettings, onLinkCard })`, `OpenTillScreen({ tillName, onOpenSettings })`

- [ ] **Step 1: Write the failing tests**
  - `TillLayout`: unpaired shows the pairing code and not its children; paired shows them; a notice covers a signed-in person, who is still signed in when it goes away within 30 s.
  - `TillHomeView`: self-service without a person shows the keypad, with one shows the name and "Sign out"; staffed with a person shows the open screen without "Sign out" and without a card icon.
  - Typing a whole card, ending with Enter, while "Sign out" has focus: still signed in, `signIn` not called.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @sudosos/pos exec vitest run`
- [ ] **Step 3: Implement**
  - `TillLayout` is the root route's component: `TillProvider`, then the gate from `import.meta.glob('../features/*/gate.tsx', { eager: true })`, then `Outlet`. `operator-unlock` owns the path `/`.
  - `TillView` becomes the gate's body and reads `useTill()`. It keeps the pairing hook mounted during an outage, as its test requires.
  - `SignedInScreen` and `OpenTillScreen` call `useTillKeys` with an `onCard` that does nothing.
  - Boxes: sign out 1169, 844, 64 x 64. Settings centered on 44, 977. Card icon centered on 132, 977. Touch areas at least 44 px.
- [ ] **Step 4: Run again, plus `pnpm check`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(pos): show who is signed in at the till and sign them out`

### Task 6: Settings and linking a card

**Files, in `features/operator-unlock/`:**
- Create: `components/SettingsDialog.tsx`, `components/LinkCardDialog.tsx`, `components/dialogs.stories.tsx`, `views/TillSettings.tsx`, `views/TillSettings.test.tsx`
- Modify: `views/TillHomeView.tsx`, `locales/en.json`, `locales/nl.json`

**Interfaces:**
- Consumes: `useOwnTills`, `useSwitchTill`, `mayUnpairTill`, `useLinkCard`, `linkCardFailure`, `useTillPerson({ lifetime: 'idle' })`, `useTill().unpair`, `UnlockPad`, `useUnlock` with purpose `'settings'`
- Produces: `TillSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`

- [ ] **Step 1: Write the failing tests**

| Test | Assertion |
|---|---|
| settings on a self-service till | the person's tills, "Bar" marked as current and not selectable |
| choosing a till | one switch call, no confirmation; a second tap during the call does nothing; a failure shows a message and keeps the dialog |
| someone in no organ | "You have no tills to manage", no list request |
| an admin in no organ | only "Unpair this till" |
| unpairing | asks first with the spec's text; "Cancel" does nothing; confirming calls `unpair` |
| the list fails | a message with "Try again", and unpairing still offered |
| settings on a staffed till | asks for a sign-in first; closing it or 30 s idle ends that person only, and the till stays open |
| linking a card | the warning first, "Card linked" after `204`, "This card is already in use." after `400`; the dialog then accepts another card |
| a lock closes every dialog | after 30 s the keypad shows and no dialog is open |

- [ ] **Step 2: Run and see them fail.** `pnpm --filter @sudosos/pos exec vitest run TillSettings`
- [ ] **Step 3: Implement** with `Dialog` from `@sudosos/ui`. After a switch, call `leave()` for the person who did it. The new till shows its own locked screen.
- [ ] **Step 4: Add stories:** settings loading, loaded, empty, failed, staffed sign-in, confirm unpairing; link card waiting, linked and in use. Loading and loaded have the same dialog size.
- [ ] **Step 5: Run again, plus `pnpm check`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(pos): switch or unpair a till and link a card at it`

### Task 7: Tell the phone that a staffed till needs a sign-in

**Files, in `apps/wallet/src/features/pair/`:**
- Modify: `hooks/useTillApproval.ts`, `views/PairView.tsx`, `views/PairView.test.tsx`, `views/PairView.stories.tsx`, `locales/en.json`, `locales/nl.json`

**Interfaces:**
- Produces: `approvedTill: { name: string; selfService: boolean } | null`

- [ ] **Step 1: Write the failing test.** A staffed "Bar" ends with "Bar is approved. Now sign in on the till to open it." A self-service "Bar" ends with "Bar is approved. Check that the till shows it."
- [ ] **Step 2: Run and see it fail.** `pnpm --filter @sudosos/wallet exec vitest run PairView`
- [ ] **Step 3: Implement** with a second locale key, `approvedStaffed`, and a story for it.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(wallet): say that a staffed till still needs a sign-in`

### Task 8: Prove it end to end and record the decisions

**Files:**
- Create: `backend/cli/scenario/pos-operator-unlock.ts`, `e2e/drivers/operator-unlock-driver.ts`, `e2e/specs/pos/operator-unlock.spec.ts`, `e2e/specs/pos/layout.spec.ts`
- Modify: `e2e/fixtures/scenario.ts`, `e2e/specs/pos/till-pairing.spec.ts`, `e2e/playwright.config.ts`, `docs/frontend-decisions.md`, `docs/frontend-architecture.md`, `specs/pos/operator-unlock.md`

**Interfaces:**
- Produces, Scenario CLI: `unpair-pos --pos-id <id>` through `PointOfSaleService`, as the API does; `inspect-till-pair-audit --pos-id <id>`, the `point_of_sale.pair` entries with actor id and the till they came from. Both need `NODE_ENV=test`.
- `e2e/fixtures/scenario.ts` gets a wrapper for both. `profile-nfc` gives Anna her card; add its wrapper if there is none.
- Produces: `UnlockDriver` with `tap(keys: string)`, `tapCard(code: string)`, `expectLocked()`, `expectSignedIn(name: string)` and `keyBoxes()`

- [ ] **Step 1: Write `S1` to `S11`** with the titles, steps and backend side effects from section 5 of the spec. Use `page.clock.install()` before the page opens and `fastForward` instead of waiting. `recordTraffic` proves which token each request sent. Check `localStorage`, `sessionStorage` and the address for the person's token and PIN in `S1` and `S10`.
- [ ] **Step 2: Write `layout.spec.ts`:** all twelve keys while empty, with a wrong PIN and while checking; sign out, Settings and the card icon on a self-service till; Settings on a staffed till; in English and Dutch. Tolerance 8 px. Run it in `pos-screen` only, with `testIgnore` for `pos-tablet`.
- [ ] **Step 3: Update `till-pairing.spec.ts`.** After pairing, a till now shows its locked screen, so the checks for `PairedScreen` become checks for the till's name on the keypad screen, and `S1` expects the new text on the phone for its staffed till.
- [ ] **Step 4: Run** `CI=1 pnpm verify pos/operator-unlock`, then `CI=1 pnpm verify pos/layout pos/till-pairing`, one after the other: two runs in one checkout share the compiled backend and the built apps. Expected: all pass in both profiles. Look at every proof screenshot.
- [ ] **Step 5: Record the decisions** in `docs/frontend-decisions.md` under "Unlocking a till": why the token lives in memory, why a card is swallowed even when it does nothing, why the keys take no focus, why the lock compares clock times, why `endsAt` uses the token's length, and why an admin is recognised by the pairing right. Note for `pos/checkout`: a search field must not lose the letter `n` to the card reader.
- [ ] **Step 6: Update the spec:** the two file changes above, the checklist, status `Implemented`. Update the roadmap row in `docs/frontend-architecture.md`.
- [ ] **Step 7: Run the full gates:** `pnpm check`, `pnpm build:apps`, `CI=1 pnpm verify`, `node scripts/check-backend-issues.mjs`. Expected: all pass.
- [ ] **Step 8: Commit** `test(pos): prove the till unlock scenarios end to end` and `docs(spec): record till unlock as implemented`

---

## After the build

- One review of the whole branch, then a PR to `next`.
- **Before the new POS goes live:** tap one linked card on a real till (`N3`).
