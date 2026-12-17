# Why the v2 frontend code looks this way

The code in `apps/`, `packages/` and `e2e/` has no comments (`sudosos/no-comments`). Reasons that the code, its names and its tests cannot show live here, by area. Each one names the file to look at. Update an entry when you change the code it explains, and delete it when the code is gone.

## Tokens (`packages/api`)

- **Claims are a snapshot.** SudoSOS signs user, ToS status, `overrideMaintenance` and `posId` into the JWT. The sliding `Set-Authorization` refresh re-signs those claims unchanged. Only a login or `GET /authentication/refreshToken` changes them, so the app calls refresh explicitly after accepting the terms (`token.ts`, `domains/auth.ts`).
- **A rotated token replaces the stored one only if it is the same session:** same `user.id`, `posId`, `acceptedToS` and `overrideMaintenance`. A response never replaces the token with another login's (`token.ts`, `domains/auth.ts`).
- **An explicit refresh ignores sliding rotation.** Otherwise the rotation would store a token with the old claims before the caller stores the fresh response (`client-setup.ts`).
- **Each tab sends its own token.** The request interceptor attaches the token of the tab's mounted `SessionProvider`, never a token another tab stored. Without a provider (boot restore, tests) it uses the stored token (`auth-events.ts`).
- **A rejected token.** `403 Invalid token supplied.` rejects the token the request sent: a bad signature, an expired token or a deleted user (`backend/src/middleware/token-middleware.ts`). A `401` means no token was sent, for example because another tab signed out. Either signs this tab out only if the rejected token is still the stored one (`auth-events.ts`).

## Session (`packages/api`)

- **Boot restore.** The stored token is refreshed once per page load, before the first render, because stored claims carry no permissions. A sign-out or new login in another tab during that refresh wins (`restore-session.ts`).
- **Late hydration.** If the boot refresh fails with a 503 or a network error, the session hydrates again on reconnect, focus or the end of maintenance, so `can()` does not stay false until a reload. A hydration response is applied only if the session has not changed since it started. That discards a stale answer after accepting the terms or switching account (`session-state.ts`, `session.tsx`).
- **Cross-tab sync.** A tab reconciles with storage on `storage` events, on focus and when a request detects drift. The focus listener runs in the capture phase on `window`, so it runs before TanStack Query refetches on focus, and it ignores focus events on inner elements (`session.tsx`).
- **Signing out never clears another tab's work.** Logout removes the stored token only if it is still this tab's. The tab removes only an expired token it just read (`session-state.ts`).
- **Order on account switch and logout.** Unmount the previous user's screens first, then clear session queries, then mount the new user. Old screens can then not refetch with the new token, and the clearing does not cancel the new user's hydration. Public queries such as `GET /ping` stay cached (`session.tsx`, `session-state.ts`).
- **ToS status.** A token without a known ToS status counts as not accepted; the backend rejects it anyway. In a login or refresh response, the top-level `acceptedToS` is authoritative, because the backend never sets `user.acceptedToS` (`session-state.ts`).
- **`active: false` users** get the signed-in app: they may sign in and read their history (`session-state.ts`).

## Terms of Service (`packages/api`, `packages/auth`)

- **Accepting** updates the database and returns no token. The refresh afterwards updates the claims (`TermsOfServiceGate.tsx`, `domains/auth.ts`).
- **A retried accept** may start with a token the first POST already rotated. The submission is pinned to the stored pre-ToS token of the member whose form is on screen (`domains/auth.ts`).
- **After a `400`,** `GET /users/:id/tos` decides: already accepted (a retry) refreshes, and a newer version asks again (`domains/auth.ts`).
- **The version** comes from the loaded terms, never from input (`schemas.ts`).
- **The consent box** starts at the user's stored choice, so accepting a new version never silently withdraws earlier consent (`TermsOfServiceGate.tsx`).
- **The pre-ToS layout** renders only `/tos` and nothing that reads data a pre-ToS token may not read (`PreTosLayout.tsx`).

## Maintenance (`packages/api`, `apps/wallet`)

- **Logins work during maintenance,** but only tokens with `overrideMaintenance` can use them. Other tokens are refused with `MaintenanceModeError` (`session.tsx`).
- **Probing and retries.** A `503` from any endpoint other than `GET /ping` rechecks maintenance. Queries do not retry a 4xx or a 503 (`query-client.ts`).
- **The public layout** waits for the first `GET /ping` on a cold visit, so no login form flashes and no request is sent that is sure to get a 503. If `/ping` itself fails, it fails open, so sign-in shows the real error (`PublicLayout.tsx`, `features/session/routes.tsx`).

## Routing (`apps/wallet`)

- **Guards read the stored token, not React state,** so they never see a stale render. `onSessionChange` re-runs them. The GEWIS Web callback loader redirects itself after entering the session; re-running the guards at that moment would abort its redirect (`layouts/guards.ts`, `main.tsx`).
- **Layouts render nothing** between a sign-out or ToS change and the guard's redirect (`AuthenticatedLayout.tsx`, `PreTosLayout.tsx`).
- **Search params are raw strings.** The router parses them without JSON coercion, so `token=1e5` stays `"1e5"`, and serializes them with `URLSearchParams` (`router.tsx`).
- **Stripe's return query** is removed before router history or a guard can keep it (`route-access.pure.ts`).
- **`next` redirects** accept same-origin paths only: they reject absolute and protocol-relative URLs, backslashes and control characters (`packages/auth/src/auth-redirect.ts`).
  - A `next` into the sign-in flow itself is refused, because it would loop.
  - Paths of another app on the origin need a document navigation.
  - Pre-ToS sessions always go to `/tos` first, keeping `next` (`route-access.pure.ts`).
- **Sign-in views load with their route,** so the forms stay out of the signed-in bundle. Stripe and the checkout load with the top-up route (`features/*/routes.tsx`).

## Sign-in (`packages/auth`)

- **GEWIS Web.** The app sends the member to `https://gewis.nl/user/token/<app>?nonce=<nonce>`, with a nonce of at most 128 characters.
  - The callback returns with `#token=` on `/auth/gewisweb/callback`, or with `?token=` on `/login`. GEWIS Web uses the second while one app registration serves both the Vue dashboard and the wallet on the same origin. Both guards pair the token with this tab's nonce and remove it from the address bar. There is no nonce if another tab started the login or the link is replayed (`features/session/routes.tsx`).
  - The loader signs in once: concurrent loader runs share the attempt, and the nonce is used at most once.
  - `GET /authentication/gewisweb` answers an empty body when GEWIS Web is not configured, which the client parses as `{}`. Then there is no GEWIS button (`gewisweb.ts`, `credential-handoff.ts`, `domains/auth.ts`).
- **Password reset.** The email links `/passwordreset?email=&token=` (`backend/src/mailer/password-reset-link.ts`).
  - The guard moves both into memory and out of history.
  - The mail sent after a user's type changes has no token; then only a new link helps.
  - The reset request always answers 204, and every local login failure is the same 403, so accounts cannot be enumerated. Setting a password answers `403 Token expired.` or `403 Invalid request.`
  - Password strength mirrors `validator.isStrongPassword` defaults, because the backend does not check it on reset (`credential-handoff.ts`, `errors.ts`, `schemas.ts`).
- **QR confirm.**
  - It never confirms on load.
  - The backend computes `EXPIRED`, so the client needs no clock, and a late confirm answers 410.
  - The status does not say who confirmed, so only this page's own confirm counts as success.
  - Only a `400` on confirm refetches the status.
  - The till gets a token scoped to itself, and the panel is keyed by session id so a second code starts fresh (`QrConfirmPanel.tsx`, `qr-view.ts`, `domains/auth.ts`).

## Top-up (`apps/wallet`, `packages/api`)

- **While the balance loads,** the top-up area keeps its real labels and a disabled "Top up" button, and only the amount input and projected balance are placeholders. The default amount depends on the balance, so nothing there is usable yet (`BalanceCard.tsx`).
- **The Stripe iframe** gets the resolved wallet colours, because it cannot read the page's CSS variables (`Checkout.tsx`).
- **A transport error** cannot tell whether Stripe accepted the payment, so the wallet never retries it by itself (`Checkout.tsx`).
- **A posted receipt** can arrive one render before the refreshed balance includes its transfer (`Payments.tsx`).
- **The recipient** is part of the cache key, never of the API path or query string (`domains/stripe.ts`).
- **The return view** owns one 60-second deadline; focus and refetches cannot extend it. The receipt it just fetched is authoritative, so it refreshes the other reads, not itself (`domains/stripe.ts`).

## Ledger (`packages/ledger`, `packages/api`)

- **Detail access.** The server answers 403 for a missing transaction, and organ members can read organ transfers. Both become "not found" unless the entry is the account's own (`domains/activity.ts`).
- **Card payments** are created by the till's own account, so a card-paid purchase never names who entered it (`describe.pure.ts`).
- **Payment requests.** The payment-request backfill keeps the original Stripe deposit link on older credits. A credit with both links is shown as a payment request, and its deposit link is ignored (`describe.pure.ts`).
- **Labels** never read a transfer's free-text `description` (`LedgerRow.tsx`). Details show it word for word only where a person or the fine service wrote it: the fine, transfers and balance corrections. Server templates are hidden (`detail/charges/ChargesDetail.tsx`, `detail/payments/server-text.pure.ts`).
- **The Recent activity card stays list-shaped while loading,** so "See all activity" keeps the place it has under the loaded list. With fewer than five entries the card shrinks at the bottom only (`balance-and-topup/components/Activity.tsx`).
- **`LedgerListSkeleton` mirrors `LedgerList`.** Its rows are 4 rem plus the 1 px divider, its label and time bars use `1lh` of the real lines' type, and its day groups hold 3, 4 and 2 rows, repeated, like a typical page. The placeholder rows are hidden from assistive tech; one status text announces the loading (`LedgerListSkeleton.tsx`).
- **The fine detail** explains the rule in translated text and shows the transfer's `description` word for word under "Details". That server text, in English, is the only place the fined balance and the check date exist; structured fields are `BE-ledger-fine-detail` "Details" sits in the when row beside "Fined on", because it is a fact about this fine, not part of the explanation (`detail/charges/ChargesDetail.tsx`).
- **Charges never show their transfer `description`** except the fine's. The others are fixed English server templates (`Waived fines`, `Write off`, `InactiveAdministrativeCost Transfer`, `Invoice Transfer`, `Deletion of Invoice`) with nothing for a member; the stories use those templates as fixtures to prove they stay hidden (`detail/charges/charges.fixtures.ts`).
- **Fines waived lists its fines without links.** `waivedFines.fines` carries the fine id but not its transfer id, and entries are keyed by transfer. "In full" means the waived amount covers the sum of those fines; anything less is "part". The fine amounts are inline `Money` without `data-cents`: they are not a second amount column, because a separate grid cannot share the header's column widths (`detail/charges/ChargesDetail.tsx`).
- **An invoice credit links to its invoice** through `creditInvoice.transfer.id`, which the transfer read loads. The reversed invoice cannot link to its reversal: the transfer read does not load `invoice.creditTransfer`, so it names the reversal entry instead (`detail/charges/ChargesDetail.tsx`).
- **Payment and transfer details hide server-written text.** Card payments, payment requests and invoice reversals from before the transfer links arrive as plain transfers or corrections, and their `description` is then a fixed English server template, a Stripe id or the external-fulfilment audit text. `writtenDescription` drops those, so they never read as an admin's note. It matches whole templates only, so an admin's note that merely mentions one still shows. A payment request never shows its transfer description, only the request's own (`detail/payments/server-text.pure.ts`, `detail/payments/PaymentsDetail.tsx`).
- **Payment and transfer details draw a From/To route** instead of a sentence. Each of these kinds moves money between the member's balance and one other place, so two labelled stops answer "where did it come from, where did it go" in the same spot for every kind. The other place is the frontend's own wording ("iDEAL or card", "Your bank account", "Balance correction"), never backend text. The payout's bank account number and name stay out, although the response carries them (`detail/payments/PaymentsDetail.tsx`).
- **Payments strings sit under `detail.payments`,** not flat under `detail`, so the three groups can add keys in parallel without colliding (`detail/payments/locales/`).
- **The entry detail frame lives in the ledger package** (`LedgerEntryDialog.tsx`), not in the wallet, so the back office gets the same sheet, close label and title fallback. While the dialog animates closed the entry is already gone, so the frame renders a hidden title then, which Radix requires.
- **Only transfers get the header amount row.** A purchase's amount is its receipt total, which the spec shows once below the products, so the shell leaves the row out when it renders a transaction (`detail/LedgerEntryDetail.tsx`).
- **Detail strings are split by kind group** and merged under `ledger.detail`, so `t('detail.…')` keys did not change when the files split. `mergeLocaleTrees` lets a later file overwrite a key silently, so `ledger.test.ts` fails when two files define the same key (`i18n.ts`).
- **Gallery stories set the `viewport` global.** `@storybook/addon-vitest` resizes the test page to it before the story runs, so the frame's geometry checks run at the real 390 px and 1280 px widths, not at the default 1200 x 900 (`detail/gallery-kit.tsx`, `packages/ui/.storybook/preview.ts`).
- **Receipt lines show the unit price only for a quantity above 1.** For one item the unit price equals the line total, and repeating it would double the height of a long receipt on a phone. The quantity column is as wide as the longest quantity on that receipt (`--receipt-quantity`), so names start at one edge and wrap under themselves (`detail/purchases/PurchaseLines.tsx`).
- **A card payment reads the purchase it paid** to name it and list its products, with the transfer's `to` as the buyer: a card payment credits the buyer, and `KindDetailProps` carries no account id. It is the same query the receipt uses, so opening the purchase from it is a cache hit. When the transfer has no transaction id (older card payments) there is nothing to read and no link (`detail/purchases/CardPaymentDetail.tsx`).
- **The purchase report email** keeps compact amounts (`€3.00`), while the dialog uses the ledger format with a non-breaking space (`apps/wallet/src/components/activity/purchase-report.pure.ts`, and `mailAmount` in `e2e/specs/wallet/activity.spec.ts`).
- **Day groups** use the `en-CA` locale to get `YYYY-MM-DD` in a time zone. The previous day is computed on the calendar, never by subtracting 24 hours. A dateless entry joins the group of the entry before it (`group.pure.ts`).

## Profile (`packages/api`)

- **The preference list relies on the default page of 25.** It holds all 18 types on the one EMAIL channel, and the generated query type has no `take` or `skip`; `BE-notification-preference-pagination` tracks the missing Swagger params (`domains/profile.ts`).
- **`isNoCardLinked`** requires both 403 and the message `No saved nfc`, because a missing grant is also a 403 and must not read as an empty card slot (`domains/profile.ts`).
- **Credential writes never retry** and run with `networkMode: 'always'`, so a PIN change is not replayed or parked while offline (`domains/profile.ts`).
- **`useEmailPreferences(id, { enabled })`** can be switched off, so a page that hides the Emails card does not request preferences it may not read (`domains/profile.ts`).
- **`useSetConsent` refreshes the session claims after the save,** so the ToS gate's consent default matches the database (spec 7). It reuses `refreshSessionToken` and the ToS acceptance's guard: it refreshes with the stored token and drops the answer if another sign-in replaced that token meanwhile. A failed refresh is swallowed, because the consent is already saved; the next hydration picks up the claim (`domains/profile.ts` `refreshSessionClaims`).
- **`updateSessionClaims` applies a refresh for the same user without clearing the private cache.** `setSession` clears every session query, which on the profile would swap every card for its skeleton and drop focus from the switch just used, against the charter's "keep data already on screen during a refetch". For another user, or when nobody is signed in, it falls back to `setSession` (`session.tsx`; tested in `apps/wallet/src/features/profile/views/session-claims.test.tsx`, because `packages/api` has no DOM test environment).
- **Other open tabs keep the old consent claim until their next refresh.** They read the refreshed token as a plain rotation, because `hasSameSessionClaims` ignores `extensiveDataProcessing`. Only the ToS gate's consent default reads that claim, and the next hydration fixes it (`token.ts`, `session-state.ts`).

## Profile (`apps/wallet`)

- **Not built yet, by ruling.** Nobody changes their email until `BE-local-email-change` (S12) (`features/profile/views/ProfileView.tsx`).
- **The password change asks no current password, for now** (maintainer, 2026-12-17). The backend does not check it yet; since #189 the endpoint refuses till tokens, and only rare local accounts have a password. The field returns with `BE-credential-guards` (N4) (`components/ChangePasswordDialog.tsx`).
- **The consent switch ships before `BE-05` (#330)** (maintainer, 2026-12-17). The wallet sends the same `PATCH /users/:id { extensiveDataProcessing }` either way; #330 only adds the server-side Wrapped deletion. The confirm copy already says Wrapped will be deleted (`hooks/useConsentSwitch.ts`, `components/ConsentSwitch.tsx`).
- **The Sign-in card** shows only for local accounts (`LOCAL_USER`, `LOCAL_ADMIN`) with `update:own:Authenticator:password`. Members get no card, admins included (maintainer, 2026-12-17): they know they sign in with GEWIS, so the card would only repeat it. Invoice, voucher and organ accounts get no card even with that grant, like the consent switch (spec 4). The password form checks `isStrongPassword` from `@sudosos/auth`, the backend's rule. The rule line sits under "New password" and becomes its error when the password is too weak, so it never shows twice. "The passwords do not match." shows only when the new password is strong, so one mistake gets one message. Failure, pending, focus return and the success status work as for the PIN (`hooks/password-form.pure.ts`, `hooks/usePasswordChange.ts`, `components/SignInCard.tsx`).
- **The consent switch** shows for members and local accounts with `update:own:User:extensiveDataProcessing`; invoice, voucher and organ accounts get the privacy copy only, even with the grant (spec 4). Turning it off opens a confirm and sends nothing until "Stop"; "Keep", Escape and the close button leave it on. Turning it on saves at once. The confirm has no trigger, so it moves focus back to the switch itself when it closes. Saving, rollback and the inline error work as for the email switches, through the shared `savedSwitch`. While the profile loads, the row keeps its label with a switch placeholder, so the card does not move (`hooks/saved-switch.pure.ts`, `hooks/useConsentSwitch.ts`, `components/ConsentSwitch.tsx`).
- **Values come from `GET /users/:id`, never from the token** (D1). While it loads, the session's user type only decides which cards and labels to draw, so the page keeps its shape when the data arrives. The nickname row is left out while loading, because few people have one. A local account always keeps room for the "Account valid until" row while loading. The token carries no expiry date, and most local accounts have one, so a local account without a date moves up once, instead of every dated account moving down (`hooks/profile-sections.pure.ts` `profileSectionsWhileLoading`, `views/ProfileView.tsx`).
- **The number is `{memberId}` for members and `E{id}` for everyone else.** A member's SudoSOS id is not rendered anywhere, not even in an attribute, because GEWIS reads a bare number as the member number (N7). A member without a member number gets no Number row (`hooks/profile-sections.pure.ts`).
- **An organ never gets the till card**, even with a role that allows a PIN, because organs never buy (`hooks/profile-sections.pure.ts`).
- **The terms line** shows only for members and local accounts whose terms are required. It sits muted and small at the bottom of the Privacy card, under the export and closure copy, because the card is about GDPR and the terms are secondary (maintainer, 2026-12-17). It names the newest acceptance of the current version, or the newest acceptance at all when the current one is missing. Its placeholder is two lines below `sm`, where the sentence wraps. A failed `/tos` read keeps the line and says "The terms could not be loaded." with a "Try again" that refetches `/tos` only, so a failure never looks like terms that are not required (`hooks/profile-sections.pure.ts`, `components/PrivacyCard.tsx`).
- **The inactive notice** says "inactive since {date}" only for a local account whose validity has run out. Any other inactive non-member gets the undated text, because an admin may deactivate an account before its date (`hooks/profile-sections.pure.ts`).
- **Dates are formatted in `Europe/Amsterdam`**, so an expiry at midnight Dutch time shows the Dutch calendar day anywhere (`hooks/profile-sections.pure.ts`).
- **When the profile fails to load,** the cards and rows that depend on the account type (the till, sign-in and email slots, and the consent switch) stay hidden. Privacy copy and Appearance do not depend on it and stay (`views/ProfileView.tsx`).
- **The till card's success message is a status in the card, not a toast.** `@sudosos/ui` has no toast, and a timed toast would need a timer the wallet may not start. "Your PIN has changed…", "Card unlinked." and "No card is linked to your account." fill a `role="status"` region under the buttons. The region exists from the moment the profile has loaded, so screen readers announce what is put in it, and it is absent while loading, so the page keeps one "Loading profile" status. Focus returns to the button that opened the dialog, because both dialogs use `DialogTrigger` (`components/TillCard.tsx`, `hooks/useTillActions.ts`).
- **The PIN form refuses anything but four ASCII digits before it sends** (`/^[0-9]{4}$/`), because the backend accepts `-123` and `0x1F`. There is no `maxLength`: a fifth digit is refused with "Use exactly 4 digits." instead of being cut off silently. "The PINs do not match." shows only when both PINs are four digits, so one mistake gets one message. The fields are `type="password"` with `inputMode="numeric"`. A failed save keeps the dialog open with both fields filled. Neither dialog closes while its request is pending (`hooks/pin-form.pure.ts`, `components/ChangePinDialog.tsx`).
- **Unlinking with no card linked closes the dialog** and says "No card is linked to your account." as information, not as an error. Any other failure keeps the confirm dialog open with the save-failure copy (`hooks/useTillActions.ts`).
- **Each email switch saves through its own `mutateAsync` call,** because `mutate`'s per-call callbacks fire only for the latest call, and two switches can be saving at once. A save remembers the value the switch showed before it. A saved value counts only until a list read that is newer than the save arrives; from then on the server's value wins, so a later change elsewhere shows. A failed save goes back to the value shown before it, so a failed second change returns to what the first change saved, even before the list is read again. Its save-failure copy stays under that switch until the next change. Only optional types with a preference row get a switch. Without `update:own:UserNotificationPreference` the switches show but are disabled (`hooks/email-switches.pure.ts`, `hooks/saved-switch.pure.ts`, `hooks/useEmailSwitches.ts`, `components/EmailsCard.tsx`).
- **The Emails card shows for everyone who may read the preferences,** organs included (spec section 4). Without `get:own:UserNotificationPreference` the card is hidden and the preferences are not requested (`enabled: false`), because the request could only answer 403. While loading it shows both switch labels with switch placeholders, because the backend creates both rows on the first read. The failed state sits on top of invisible copies of those two rows, so it takes the same height as loading (`components/EmailsCard.tsx`, `views/ProfileView.tsx`).

## UI (`packages/ui`)

- **`Money`** stretches a generated space, so copying an amount adds no characters (`Money.tsx`).
- **A pending `Switch` stays focusable.** `pending` sets `aria-disabled` and `aria-busy` and ignores clicks and Space, instead of setting `disabled`, which would move keyboard focus to the page body on every save (`Switch.tsx`).
- **Switching light and dark** turns transitions off while the colours change, so every colour flips in the same frame. Reading a style flushes the change before transitions return. Where the browser supports view transitions, the page crossfades in 150 ms. The mode is saved only when a member picks one, so others keep following their device (`themes/theme.ts`).
- **Menu icon swaps** are transitions, not keyframes, so a quick reopen reverses them from where they are. A closing menu keeps the page `aria-hidden` until it has animated out (`AppMenu.tsx`).
- **Markdown** from admins shows raw HTML as text and keeps only `http(s)` and `mailto` links (`MarkdownContent.tsx`).
- **The sheet layout of `DialogContent`** scrolls its children in an inner body, not the dialog itself. The close button sits outside that body, so it stays in place while a long receipt scrolls under it, and it has the card background so text does not show through it. It comes first in the DOM, so Radix focuses it on open. Focusing the first control instead would land on a link below the fold, such as the purchase report link, where one Enter acts on something the member has not seen. There is no grab handle, because the sheet cannot be dragged; a handle would promise a gesture that does nothing (`Dialog.tsx`).

- **`Collapse`** mounts its content only while open, like the conditional it replaces, so closed panels are absent from the page and from tests. A panel already open on first render appears without motion. Opening starts from `@starting-style` and grows `grid-template-rows` from `0fr` to `1fr`, which animates to the content's real height without measuring it. Closing keeps the content, inert, until its own `transitionend` (or `transitioncancel`), then unmounts. Reduced motion uses a 1ms duration rather than none, so that event still fires. The curve is iOS's `cubic-bezier(0.32, 0.72, 0, 1)` (`Collapse.tsx`).
- **`RadioGroup`** follows `Switch`: `pending` sets `aria-busy` and `aria-disabled` and ignores changes, so focus stays on the chosen option while it saves. Each option is a full-width label of at least 44px. The checked dot uses the foreground colour, not the brand colour, because the brand colour marks actions, not state (`RadioGroup.tsx`).
- **Theme swatches in dark mode** match `.dark [data-theme="x"]` as well as `.dark[data-theme="x"]`, so a swatch previews its theme's dark colours inside a dark page. `sudosos-red` has its own `[data-theme]` block, so its swatch does not take the colours of the active theme (`themes/tokens.css`).

## End-to-end tests (`e2e/`)

- **One worker.** Specs share one backend and some reset its database. `fullyParallel` is on only so `--shard` splits files by test and CI shards stay even (`playwright.config.ts`).
- **The smoke test** proves production RBAC is enforced: a `LOCAL_USER` gets 403 on `GET /balances/all`, which `NODE_ENV=development` would allow (`specs/smoke/harness.spec.ts`).
- **The fine fixture** hands the fine out through `DebtorService`, so the Details text the tests check is the server's own (`backend/cli/scenario/wallet-activity.ts`).
- **Skeleton tests run with reduced motion.** The pulse is an endless animation that the proof screenshot would wait on forever, and reduced motion also proves the pulse stops for members who ask for it (`specs/wallet/activity.spec.ts`).
- **Side-by-side geometry stories** turn the a11y check off, because several cards on one page repeat the region landmark. Each state's own story keeps the check (`ActivityCard.stories.tsx`).
- **The Scenario CLI** is compiled once by `pnpm verify`; outside it, each call compiles it (`fixtures/scenario.ts`).
