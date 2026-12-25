# Slice Spec: `wallet/wrapped`

- **App:** `wallet`
- **Domain:** `Wallet`
- **Wave:** `1`
- **Status:** `Implemented` (Stage B, 2026-12-24, PR #736; `S1`-`S10` in `e2e/specs/wallet/wrapped.spec.ts`)
- **Backend controllers:** `backend/src/controller/user-controller.ts` (`GET` and `POST /v1/users/:id/wrapped`), `backend/src/controller/server-settings-controller.ts` (`GET /v1/server-settings/wrapped-enabled`)
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` ("Wrapped"); module JSDoc of `backend/src/entity/wrapped.ts:22-71`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`; fresh-context Nuance Auditor run, findings folded in
- **Related work:** `specs/backoffice/operations/server-settings.md` owns the switch that turns Wrapped on. `specs/wallet/profile.md` owns the consent switch (`S8`).

SudoSOS Wrapped is a yearly look back at someone's own purchases, told as a deck of cards. The backend makes one every December for everyone who allows extensive data processing. Someone who only just allowed it gets theirs on their first visit to the page. The wallet shows Wrapped only while it is switched on.

The wallet goes live after Wrapped 2026 has closed, so this slice first runs for Wrapped 2027.

## 1. User Stories (Parity Checklist)

- [x] A member sees on the wallet home that Wrapped is there, and opens it (`S1`)
- [x] A member who only just allowed data use gets their Wrapped on the spot when they open the page (`S2`)
- [x] A member goes through their year card by card, by tapping, swiping or with the keyboard, and can pause (`S3`)
- [x] Someone who served at the bar sees a card for each organ they served for, also when they bought nothing themselves (`S4`)
- [x] A member gets one archetype that sums up their year (`S5`)
- [x] A member shares a picture of their year (`S6`)
- [x] A member who did nothing that year gets one friendly card instead of a deck full of zeros (`S7`)
- [x] A member who does not allow data use, or whose account is inactive, is told why there is no Wrapped (`S8`)
- [x] While Wrapped is switched off, the wallet does not mention it (`S9`)
- [x] When loading fails, the member can try again; during maintenance they see the maintenance notice (`S10`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | `Authenticated (own)`. The page lives in the wallet's `authenticated` route tree. Tokens from a PIN, NFC or EAN sign-in at a till are refused, because the endpoints do not opt in to them. | `backend/src/controller/user-controller.ts:437-446`; `backend/src/middleware/restriction-middleware.ts` (`rejectRestrictedToken`) |
| **RBAC permissions** | `get:own:Wrapped:*` for the announcement and `update:own:Wrapped:*` for the page. The default `User` role holds both. Reading the switch needs no permission. | `backend/src/rbac/default-roles.ts:99-102`; `server-settings-controller.ts:77-81` |
| **Allowed `UserType`s** | The backend checks no type, only `active`, not `deleted` and `extensiveDataProcessing`. In practice `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN`: only they can give consent themselves. An administrator can also set it on another account, so the wallet follows the response, not the type. | `backend/src/service/wrapped-service.ts:130`; `default-roles.ts:159-172,209-211`; `apps/wallet/src/features/profile/hooks/profile-sections.pure.ts:32,48` |
| **`active: false` behavior** | No Wrapped is made: `POST` answers `404 WRAPPED_NOT_FOUND`. Someone who became inactive after theirs was made can open it until the next December or 1 January run removes it. After 1 January nothing removes it. `GET` still returns earlier years. | `wrapped-service.ts:163-192,261-281` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked with `403 TOS_NOT_ACCEPTED`. The pre-ToS screens must not request the switch or the Wrapped. | `restriction-middleware.ts`; `docs/backend-nuance-audit.md` §3 |
| **`deleted: true` behavior** | Rejected with `401`. | `backend/src/middleware/token-middleware.ts` (`isUserDeleted`) |
| **Maintenance mode (`503`)** | Blocked. The authenticated layout already replaces the page with the maintenance notice. | `restriction-middleware.ts` (`rejectDuringMaintenance`); `apps/wallet/src/layouts/AuthenticatedLayout.tsx` |
| **Client-enforced-only rules** | `wrappedEnabled` only tells frontends whether to show Wrapped. Both Wrapped endpoints ignore it, so while it is off the wallet must hide Wrapped and send neither request. | `backend/src/entity/wrapped.ts:61-68`; `user-controller.ts:1928-1980` |

### When a Wrapped is made

1. **In advance.** Every night at 01:45 in December, and once more on 1 January at 06:15, the backend makes or refreshes the Wrapped of every active account that allows data use (`backend/src/cron.ts:124-126`). Most people have one before they open the page.
2. **On the spot.** When a member opens `/wrapped`, the wallet sends `POST /users/:id/wrapped`. It returns the Wrapped of the current year if there is one. Otherwise it makes one, if the account is active and data use is allowed (`wrapped-service.ts:163-192`). The next nightly run refreshes it like any other.

Only opening the page may make one. The home, the menu and link preloading never send the `POST`.

A Wrapped is a snapshot. Purchases after `syncedTo` are missing until the next night, and a purchase deleted after 1 January still counts. The summary card says until when the numbers run.

`POST` works in every month. A Wrapped made before December holds part of the year and is not refreshed until 1 December, so Wrapped should be switched on only after the first December run and off again after January.

### What the numbers mean

- **Year.** The calendar year, in January the year before, or `WRAPPED_YEAR` when set (`wrapped-service.ts:141-143`). Take every year in the UI from a response, never from the clock.
- **Day.** A Wrapped day runs from 06:00 to 06:00, so a purchase at 02:00 counts for the evening before. The hours in `hourHistogram` are normal clock hours (`wrapped-service.ts:325-328,451-467`).
- **Daytime** is 06:00 to 16:30. A purchase at 03:00 is not daytime.
- **Year before.** Always the full year (`wrapped-service.ts:365-367,451-458`). Until the run of 1 January the current year is still incomplete. The cards compare the two anyway (`N7`). The response itself only holds the purchases and spending of the year before. Everything else comes from the stored Wrapped of that year (`GET /users/:id/wrapped?year=`), so it needs a Wrapped of that year (`N9`).
- **Percentiles.** 10 means the top 10%, among everyone with at least one purchase that year who allows data use. Without purchases the value is 100 (`wrapped-service.ts:385,396,472-482`).
- **Ranks.** `topProducts[].rank` starts at 1. The two `ordinal…` ranks of an organ start at 0.
- **Organs.** An organ counts when someone rang up sales for others at one of its points of sale without authentication. Membership plays no part, but the organ must still be active. Ranks and `sellerCount` only include active sellers who allow data use (`wrapped-service.ts:651-729`). The same goes for the buyers behind a product rank. People with equal sales share a rank, and the next one skips places: 0, 0, 2.
- **Top-ups** are Stripe deposits only. **Fines** are the fines handed out, also when they were waived later (`wrapped-service.ts:609-625`).
- **Consent.** Withdrawing consent deletes the Wrapped of every year at once (`wrapped-service.ts:197-200`; `backend/src/service/user-service.ts:642-644`).

## 3. Scope & Non-Goals

- **In scope:** the announcement on the wallet home, the menu item, the page `/wrapped` with its deck, and sharing a picture.
- **Out of scope:**
  - The switch that turns Wrapped on (`backoffice/operations/server-settings`) and the consent switch (`wallet/profile`).
  - Looking back at earlier years. The page only shows the current Wrapped, and uses the one of the year before to compare.
  - Someone else's Wrapped, also for administrators.
  - An email or push message that Wrapped is out.
  - New statistics. The deck uses only what the response holds.

### The deck

Cards appear in this order. A card without data is left out; it never shows a zero. "No purchases" means `transactionCount` is 0.

| # | Card | Shows | Compared with the year before | Left out when |
|---|---|---|---|---|
| 1 | Welcome | "Your {year}" and the first name | - | never |
| 2 | Purchases | `transactionCount`; percentile | difference | no purchases |
| 3 | Your year | Heatmap with month labels, busiest day and its number of purchases. Tapping a day shows its date and count. | busiest day and its count | no purchases |
| 4 | Rhythm | Favourite day of the week and hour | favourite day and hour | no purchases |
| 5 | Streak | Days with a purchase, longest run of days, busiest month | longest run, or the days with a purchase when no run is shown | no purchases; longest run is 1 day: that line only |
| 6 | Favourite product | The first of `topProducts`: picture, count, rank among its buyers | difference for the same product, if it was in the top five; the favourite then, if it was another one | `topProducts` is empty |
| 7 | Top products | All `topProducts`, then `distinctProducts` and `itemCount` | difference in `itemCount` | fewer than 2 products |
| 8 | Total spent | "In total you spent" `totalSpent`, with a bar for each year; percentile | difference | `totalSpent` is 0 (products can be free) |
| 9 | Where it went | Largest category; the four largest and the rest; the part spent at the bar (`borrelSpent`) | difference for the largest category | `totalSpent` is 0; bar part: `borrelSpent` is 0 |
| 10 | Biggest round | Items, price and date of `biggestRound` | difference in items | `items` is 1 or less |
| 11 | Top-ups and fines | Count and total of each | difference in each count | both counts are 0; one block when only that one is above 0 |
| 12 | One card per organ | Sales rung up, turnover, customers served, and the rank by sales (`ordinalTransactionCreated`). Cards with a rank come first, best rank first. Then most sales, then organ name. | difference in sales for the same organ | no `organs` |
| 13 | Archetype | "All of this makes you the" and the archetype, see below | the archetype then | never |
| 14 | Summary | What the shared picture shows, until when the numbers run (`syncedTo`), and the Share button | - | never |

- **Comparisons** are full sentences that follow the number: "You made 153 purchases. That's 23 more than in 2026." They name the year instead of "last year", because in January the Wrapped itself is about last year. A comparison is left out when the year before has nothing to compare with.
- **Percentiles** show only in the top half (50 or lower), rounded to at most one decimal.
- **Product ranks** show only for the first three places. The response does not say how many people bought the product.
- **Organ ranks** show only for the first three places or the top half, and never for the last place. That also covers someone who was the only seller.
- **Ties** in day of the week, hour, day or month go to the earliest one. Weeks start on Monday, and hours run from 06:00 to 05:00 like a Wrapped day.

### Archetypes

The first match wins, from top to bottom.

| # | Archetype | Rule | Fields |
|---|---|---|---|
| 1 | Monster Sjaars | More than 50 Monsters bought | `topProducts` entry with id 295, `count > 50` |
| 2 | Bartender | More sales rung up for others than own purchases | sum of `organs[].transactionsCreated` > `transactionCount` |
| 3 | Driver | No alcoholic products bought | `alcoholicItemCount` is 0 |
| 4 | Explorer | More than 75 different products bought | `distinctProducts > 75` |
| 5 | Regular | Active on more than 100 days | days above 0 in `transactionHeatmap` > 100 |
| 6 | Daytimer | More than 60% of the purchases in the daytime | `daytimeTransactionCount` > 60% of `transactionCount` |
| 7 | Purist | More than 75% of the products bought were alcoholic | `alcoholicItemCount` > 75% of `itemCount` |
| 8 | All-rounder | Everyone else | |

- Every limit is exclusive: exactly 50 Monsters, 75 different products, 100 days, 60% or 75% does not count. Compare whole numbers (`daytime * 100 > total * 60`), so rounding cannot decide.
- `topProducts` holds five products. Someone with more than 50 Monsters and five products they bought even more of is not recognised. That is accepted.
- Own purchases include the ones a bartender rang up for the member.

### Look

The look is designed from scratch. Nothing from earlier editions has to come back. Wrapped is a named exception to "Keep motion brief" in the [design charter](../../docs/design/DESIGN.md#make-state-changes-clear): it may be loud, colourful and playful. Contrast, touch targets, keyboard use and reduced motion still follow the charter. Stage B starts with the deck, the archetype cards and the shared picture as Storybook stories, reviewed before the rest is built.

## 4. Acceptance Scenarios

Unless stated otherwise, Wrapped is switched on for 2027, the member is active, accepted the terms and allows data use.

### Story S1: The wallet home announces Wrapped until the member dismisses it
- **Actor:** member
- **Precondition (Scenario CLI):** The nightly run made Anna's Wrapped of 2027.
- **Action:** Opens the wallet, dismisses the announcement, reloads, and opens Wrapped from the menu. In a second run she opens it from the announcement.
- **Visible outcome:** The home shows "Your Wrapped is here" with a link. After dismissing it stays away, also after the reload, while the menu item remains. Next year's announcement shows again. A member who was reactivated after the last run and only has a Wrapped of 2026 is not promised a year, and the page shows 2027 (`N6`).
- **Backend side effect:** The home only reads, and sends no `POST`. The balance loads whether or not the Wrapped requests succeed.

### Story S2: Someone who only just allowed data use gets their Wrapped on the spot
- **Actor:** member who did not allow data use during the last nightly run
- **Precondition (Scenario CLI):** Dirk has purchases in 2027 and no Wrapped. Anna already has one.
- **Action:** Dirk turns on data use on his profile, opens the home, and then opens `/wrapped` from the menu. He leaves and opens it again. Anna opens hers.
- **Visible outcome:** Dirk's home shows no announcement yet, but the menu item is there. On his first visit he sees that his Wrapped is being prepared, then the deck, without pressing anything. On the second visit it opens right away, and the home announces it. Anna's opens right away.
- **Backend side effect:** One Wrapped for Dirk and one `user.compute_wrapped` audit entry, made by the visit and not by the home. Nothing is made or logged for Anna.

### Story S3: A member goes through their year at their own pace
- **Actor:** member
- **Precondition (Scenario CLI):** Anna bought 12 products in 6 purchases spread over several days in 2027, one of them at 02:00. In 2026 she made 2 purchases, and has a Wrapped of that year.
- **Action:** Opens `/wrapped`. Goes forward and back by tapping, swiping and with the arrow keys, pauses, and closes with Escape. Repeats it with reduced motion turned on.
- **Visible outcome:** The figures match the purchases, and the purchase at 02:00 counts for the day before. The cards say how 2027 compares with 2026. When the Wrapped of 2026 cannot be loaded, the deck opens without those lines, except for purchases and spending. Cards move on by themselves until she pauses. With reduced motion they only move when she asks. Closing returns to the page she came from, or to the home if she opened the link directly.
- **Backend side effect:** None after the first request.

### Story S4: Serving at the bar gives a card for each organ
- **Actor:** member who served for two organs and left one of them during the year
- **Precondition (Scenario CLI):** Bram rang up more sales for BAC than the two other sellers there, who are active and allow data use. He rang up one sale for a second organ where he was the only seller. He bought nothing himself.
- **Action:** Opens `/wrapped`.
- **Visible outcome:** The deck has a welcome, two organ cards, his archetype and the summary. BAC comes first with "1st of 3". The second organ shows his sales and customers without a rank. He is a Bartender. The summary shows the year, his first name and his archetype, without "€0" or "0 purchases". Nothing says his year was quiet.
- **Backend side effect:** None.

### Story S5: The archetype follows the first rule that fits
- **Actor:** member
- **Precondition (Scenario CLI):** Carl bought four products, none of them alcoholic, all between 09:00 and 12:00. Dana bought four products, one of them alcoholic, all in the evening.
- **Action:** Both open the archetype card.
- **Visible outcome:** Carl is a Driver, not a Daytimer, although both rules fit. Dana is an All-rounder, because no rule fits. The card says in one sentence why.
- **Backend side effect:** None. Unit tests cover every rule on both sides of its limit.

### Story S6: A member shares a picture of their year
- **Actor:** member
- **Precondition (Scenario CLI):** Anna Jansen spent €312.40, bought beer most often, bought most on Thursdays and got a €5 fine.
- **Action:** Presses Share on the last card, on a device with a share sheet and on one without.
- **Visible outcome:** The share sheet opens with one picture, or the picture is downloaded. It shows the year, "Anna", €312.40, her favourite product, Thursday, her number of purchases and her archetype. It does not show her surname, the fine or her top-ups. The summary card shows the same facts, so she knows what she shares. Closing the share sheet is not an error.
- **Backend side effect:** None. The picture is made on the device and never uploaded.

### Story S7: A year without activity gets one friendly card
- **Actor:** member
- **Precondition (Scenario CLI):** Eva bought nothing in 2027 and rang up nothing for others.
- **Action:** Opens `/wrapped`.
- **Visible outcome:** One card says it was a quiet year. It does not claim she did nothing: serving for an organ that has since closed is not counted. No zeros, percentile, archetype or Share button.
- **Backend side effect:** None. Her Wrapped exists, with zero transactions.

### Story S8: Without consent or an active account the page explains why
- **Actor:** member who does not allow data use, and an inactive member
- **Precondition (Scenario CLI):** Finn opened his Wrapped and then turns off data use on his profile. Gwen has a Wrapped of 2026, was then deactivated, and still allows data use.
- **Action:** Finn opens `/wrapped` in the same tab. Gwen opens it from the menu.
- **Visible outcome:** Finn's Wrapped is gone at once, without a reload. The page says Wrapped needs permission to use his purchase history and links to his profile. After he turns it on there, opening the page makes a new Wrapped. Gwen reads that Wrapped is only made for active accounts. Neither home shows the announcement, and Gwen is not shown the old year.
- **Backend side effect:** `POST` answers `404 WRAPPED_NOT_FOUND` and makes nothing until Finn gives consent.

### Story S9: While Wrapped is off, the wallet does not mention it
- **Actor:** member
- **Precondition (Scenario CLI):** `set-wrapped-enabled --off`. Anna has a Wrapped and Dirk has none.
- **Action:** Both open the wallet and then `/wrapped` directly.
- **Visible outcome:** No announcement and no menu item. The page says Wrapped is not available right now, and never that one is being prepared.
- **Backend side effect:** Only the switch is read. The wallet sends neither `GET` nor `POST /users/:id/wrapped`, so none is made for Dirk.

### Story S10: A failed request can be tried again
- **Actor:** member
- **Precondition (Scenario CLI):** `POST /users/:id/wrapped` keeps answering `500`, and later `200`. In a second run maintenance mode is on.
- **Action:** Opens `/wrapped` and presses "Try again".
- **Visible outcome:** The page says that loading failed, not that there is no Wrapped. Trying again opens the deck. During maintenance the page is replaced by the maintenance notice.
- **Backend side effect:** At most one Wrapped exists afterwards.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | The December runs make a Wrapped for every active account that allows data use. Someone who allows it later has none until the next run (`backend/src/cron.ts:124-126`; `wrapped-service.ts:163-192`). | Opening `/wrapped` makes it on the spot, without a button. This is what `POST` already does, so the backend does not change. | Set by RubenLWF, 2026-12-24 |
| `N2` | Rows from before PR #232 got defaults for every new statistic: €0 spent, no products, no hours (`backend/src/migrations/1794863989728-…`, `1794864319826-…`). | They stay (`BE-wrapped-legacy-rows`). The current Wrapped always has every statistic. As the year before, such a row is not used to compare (`N9`). | Set by RubenLWF, 2026-12-24 |
| `N3` | Archetypes and their order. A Monster is recognised by product id 295, which is production data: the same id can be another product in a test database. | The table in section 3. The id is one named constant in `hooks/wrapped.pure.ts`. | Rules and order set by RubenLWF, 2026-12-24 |
| `N4` | What a shared picture may show. | First name, total spent, favourite product, favourite day, number of purchases and archetype, with the year. "Favourite day" is the favourite day of the week, not the busiest date. | Set by RubenLWF, 2026-12-24 |
| `N5` | The design charter asks for brief motion that never bounces (`docs/design/DESIGN.md`, "Make state changes clear"). | A completely new look, with Wrapped as a named exception. | Accepted (RubenLWF, 2026-12-24) |
| `N6` | `GET` returns the most recent row of any year (`wrapped-service.ts:148-155`), and nothing tells the home which year is current. A member who was reactivated by signing in (`backend/src/gewis/gewis.ts:110-114`) could read "Your 2026 Wrapped is here" and then open 2027. | The announcement names no year. | Accepted (RubenLWF, 2026-12-24) |
| `N7` | The year before is complete, the current year is not until 1 January (`wrapped-service.ts:365-367,451-458`). | Compare them anyway, also in December. | Set by RubenLWF, 2026-12-24 |
| `N8` | An organ has two ranks, by sales and by turnover, and they can disagree (`backend/test/unit/service/wrapped-service.ts:651-652`). Sellers who do not allow data use are not counted, so "1st of 3" can leave people out. | Use the rank by sales. Never show the last place. The wording stays "1st of 3", without saying who is counted. | Set by RubenLWF, 2026-12-24 |
| `N9` | The response compares only purchases and spending. Other statistics need the stored Wrapped of the year before, and someone who did not allow data use then has none (`wrapped-service.ts:148-155`). | Compare every card. Read the Wrapped of the year before with `GET`, and leave out what it cannot tell. A row from before PR #232 (`hourHistogram` is empty) counts as none. | Asked by RubenLWF, 2026-12-24 |
| `N10` | Total spending shared a card with the categories. | The total gets its own card, the categories the next one. | Asked by RubenLWF, 2026-12-24 |

## 6. API & Data Contract

- **Generated operations:** `getWrapped`, `updateWrapped` (the `POST`), `getWrappedEnabled`.
- **Domain wrapper (`packages/api/src/domains/wrapped.ts`):**
  - `useMyWrapped(id, { enabled })`, for the page, is a query around the `POST`, which is safe to repeat: it returns the existing Wrapped. It does not refetch on focus. Only `/wrapped` uses it, and no loader or preload does. The page does not use `GET` for the current Wrapped: that returns the most recent year, which can be last year's for an account that was just reactivated.
  - `useWrappedPreview(id, { enabled })`, for the home, is the `GET`. It never makes a Wrapped. The page's result replaces it in the cache.
  - `useWrappedOfYear(id, year, { enabled })`, for the comparisons on the page, is the `GET` with a year. It is asked once and never retried, so a failure only costs the comparisons.
  - In all three, `404 WRAPPED_NOT_FOUND` becomes `null`. Every other error stays an error.
  - None of them is asked before the switch is known to be on.
  - Server errors are retried as usual (`packages/api/src/query-client.ts:5-10`). That also covers two tabs making the first Wrapped at the same moment, where one can fail on the duplicate row.
  - `useWrappedEnabled()` already exists in `domains/server-settings.ts`. While it is loading or failed, the home and the menu show nothing.
  - `setConsentOptions` in `domains/profile.ts` also drops every Wrapped query of the account, or a withdrawn Wrapped stays on screen (`S8`).
- **Which page state:**

| Switch | `POST` | Page |
|---|---|---|
| loading | not sent | Neutral loading state, at the size of the deck |
| on | loading | "Getting your Wrapped ready", at the size of the deck |
| off | not sent | Not available right now |
| on | Wrapped with purchases or organs, year before loading | "Getting your Wrapped ready", so no text moves while someone reads |
| on | Wrapped with purchases or organs, year before loaded, none or failed | Deck |
| on | Wrapped with neither | Quiet year |
| on | `null`, account loading | Neutral loading state |
| on | `null`, account inactive | Only for active accounts, whatever the consent |
| on | `null`, account active, no data use | Needs permission, with a link to the profile |
| on | `null`, account active, data use allowed | Loading failed, try again: consent was given in the meantime |
| on | `null`, account failed | Loading failed, try again |
| on | failed | Loading failed, try again |
| failed | not sent | Loading failed, try again |

  "Account" is `GET /users/:id`. It is only requested after `null`, because the claims in the session can be out of date.

- **Announcement:** shows when the switch is on, the preview returned a Wrapped, the account is active in the session, and the year of that Wrapped was not dismissed. The menu item needs the switch, `update:own:Wrapped:*`, and either a Wrapped or `update:own:User:extensiveDataProcessing`. So people without a Wrapped can find the page, but invoice and organ accounts, which cannot give consent, are not sent there for nothing.
- **Pure logic (`hooks/wrapped.pure.ts`):**
  - `buildDeck(response, yearBefore)` returns the ordered cards, `archetypeOf(response)` the archetype and `shareFacts(response, firstName)` the only input of the picture and the summary card.
  - `transactionHeatmap[i]` is day `i` of `year`, where 0 is 1 January; a leap year has 366. Day of the week, active days, streak and busiest month follow from that index. Do the arithmetic in UTC, so summer time shifts nothing.
  - Take the busiest day from the heatmap too. `transactionMaxDate` is midnight in the server's time zone and can read as the day before.
  - Show `biggestRound.date` as its Wrapped day in `Europe/Amsterdam`, whatever the device's zone: before 06:00 it is the day before, as on the heatmap.
  - Products without `image` get a placeholder. Pictures are at `/static/products/<image>`; `productImageUrl` moves from `apps/backoffice/src/lib/` to `@sudosos/api`, next to `bannerImageUrl`.
- **Client state:** the open card is a search param (`/wrapped?card=3`), replaced instead of pushed, so Back leaves the deck. An unknown value opens the first card. The dismissed year is kept in `localStorage` per account.
- **Moving on by itself:** apps may not use `useEffect` or timers (`packages/eslint-config/src/index.js:102-145`). The progress bar is a CSS animation and its `onAnimationEnd` opens the next card. Pausing sets `animation-play-state`. The last card does not move on.
- **Accessibility:** visible Previous, Next, Pause and Close buttons, because tapping, swiping and holding may not be the only way. Each card is a labelled region that takes focus when it was opened by the member, and is not announced when it moved on by itself. The heatmap has a text summary; its cells are not separate tab stops.
- **Picture:** drawn on a canvas of 1080 x 1920 when the last card opens, because Safari only opens the share sheet directly from the tap. Share only the file. Without `navigator.canShare({ files })`, download it. Facts that do not exist or are 0 are left out. Someone who only served shares the year, first name and archetype.
- **New `@sudosos/ui` primitives:** `StoryDeck` (progress, pause, tap, swipe, keyboard, reduced motion), in a small prep PR with stories and accessibility tests. Wrapped colours become tokens there, since apps may not use raw hex colours.
- **Feature layout:** `apps/wallet/src/features/wrapped/`, route `/wrapped` under `authenticated`, lazy-loaded. Features may not import each other, so the announcement lives in `apps/wallet/src/components/` and the home places it below the page title.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on Stage A spec; all `N*` questions resolved and merged on `next`.
- [x] Making one Wrapped on the spot is timed on a synthetic database of production size. It reads the purchases of everyone for that year to rank one person (`wrapped-service.ts:356-367,432-437,651-677`), and the member waits for it. Measured on MariaDB 11 with 5,000 accounts and 1.4 million product rows over five years: about 2.1 s in a year of 200,000 purchases, 0.4 to 0.9 s in one of 50,000, and 2 ms once it exists.
- [ ] Production runs with `TZ=Europe/Amsterdam`. Days and hours use the server's time zone (`wrapped-service.ts:325-328,451-467`), and the repository only sets it for the dev container and `scripts/verify.mjs`.
- [x] `backend/docs/content/general/1-core-concepts.md` explains Wrapped: who gets one, when it is made and refreshed, when to switch it on and off, and what withdrawing consent deletes.
- [x] `backend/cli/scenario/wallet-wrapped.ts` can arrange dated purchases and bar sales, run the nightly computation and inspect someone's Wrapped. `set-wrapped-enabled` already exists.
- [x] `scripts/verify.mjs` sets `WRAPPED_YEAR`, so the scenarios give the same result in every month.
- [x] Playwright specs in `e2e/specs/wallet/wrapped.spec.ts` map 1:1 to `S1`-`S10` with ARIA handles and backend assertions, and switch Wrapped off again afterwards.
- [x] Unit tests cover `buildDeck`, `shareFacts`, the page states, every archetype at and just above its limit, the archetype order, a leap year, ties, percentiles of 50 and 50.1, and the summer time change.
- [x] Every page state, card and archetype has a story, in both languages, with a long product and organ name at 320 px. The loading state keeps the size of the deck.
- [x] `pnpm check` passes cleanly.
- [x] `pnpm verify wallet/wrapped` passes with proof in `e2e/proof/wrapped/`.
- [x] [Project #14](https://github.com/orgs/GEWIS/projects/14) lists this slice as `Verified`.

## 8. Backend Defects Observed (Perfect-World Policy)

No blockers. For the fixed defects, the line numbers are from before the fix.

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-wrapped-legacy-rows` | Hardening | Rows from before PR #232 return €0, no products and no hours as if they were measured (`backend/src/migrations/1794863989728-add-purchase-statistics-to-wrapped.ts`, `1794864319826-add-highlights-to-wrapped.ts`). They still appear in the personal data export. | Won't fix (`N2`): leaving them does no harm, so a migration is not worth it. They have `hourHistogram = '[]'`; newer rows always have 24 entries |
| `BE-wrapped-seller-rank-ties` | Hardening | Sellers with equal sales are ranked by account id, so one of two equal sellers is told they came second (`wrapped-service.ts:642-655`), while equal buyers of a product share a rank (`:400-410`) | Fixed in PR #721: equal sellers share a rank |
| `BE-wrapped-ineligible-compute` | Hardening | For an inactive account or one without consent, `POST` first runs the queries over everyone's purchases and then answers 404, on every visit (`wrapped-service.ts:164-167,314-328,395-401`) | Fixed in PR #723: eligibility is checked before computing |
| `BE-wrapped-consent-race` | Hardening | `updateWrapped` reads who is eligible at the start and inserts at the end, without a lock (`wrapped-service.ts:248-257`). When consent is withdrawn in between (`user-service.ts:626-644`), a Wrapped can be inserted after the deletion, and `POST` returns it without checking consent (`:161-162`). Reproduced on MariaDB with `innodb_snapshot_isolation` off; with it on, the whole run failed instead | Fixed in PR #724: eligibility is checked again under a lock before inserting |
| `BE-wrapped-dst-day` | Hardening | The day boundary subtracts six hours of elapsed time (`wrapped-service.ts:427-430`), so it is an hour off on the days the clock changes: 06:30 on 28 March 2027 counts for 27 March, and 05:00 on 31 October 2027 for 31 October | Fixed in PR #720: clock times are compared |
