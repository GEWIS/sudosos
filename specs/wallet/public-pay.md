# Slice Spec: `wallet/public-pay`

- **App:** `wallet`
- **Domain:** `Wallet`
- **Wave:** `1`
- **Status:** `Approved` (Stage A, 2026-12-23, PR #696; ready for Stage B)
- **Backend controllers:** `backend/src/controller/payment-request-public-controller.ts`, `backend/src/controller/stripe-webhook-controller.ts` (`GET /v1/stripe/public`)
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` ("Payment requests"), `backend/docs/content/general/2-key-workflows.md` ("Payment request (shareable payment link)")
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`; fresh-context Nuance Auditor run, findings folded in
- **Related work:** `specs/backoffice/payment-requests.md` creates the requests and shares `<origin>/pay/<uuid>`. Wallet and backoffice share one origin (`docs/frontend-architecture.md`), and the backend email builds the same path from its frontend URL (`backend/src/mailer/payment-request-link.ts`), so the link reaches the wallet as long as that URL is the shared origin.

## 1. User Stories (Parity Checklist)

- [ ] Anyone with a payment link can see who it is for, how much, why and until when, without signing in (`S1`)
- [ ] Anyone with the link can pay it online and sees when the money has arrived (`S2`)
- [ ] A payer who comes back from their bank is not asked to pay again while the payment is processing (`S3`)
- [ ] A payer whose payment fails or who closes the payment window can try again (`S4`)
- [ ] A link that is paid, cancelled or expired says so and takes no money (`S5`, `S6`)
- [ ] A wrong link says that no payment request was found (`S7`)
- [ ] Inactive members, invoice accounts and people who have not accepted the terms can use the link (`S8`)
- [ ] During maintenance, or without online payments, the page says that paying is unavailable (`S9`, `S10`)

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | `Public (no JWT)`. The routes are mounted before the token middleware and only when `config.stripe.enabled`. The share link is the credential. The page lives in the wallet's `public` route tree. | `backend/src/index.ts:288-292`; `apps/wallet/src/route-trees.tsx` |
| **RBAC permissions** | None. Every policy is `async () => true`. | `backend/src/controller/payment-request-public-controller.ts` (`getPolicy`) |
| **Allowed `UserType`s** | **Payer:** anyone. **Beneficiary:** `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`. | `backend/src/service/payment-request-service.ts:80-85` |
| **`active: false` behavior** | Allowed, on purpose: the main use is paying off the debt of accounts that can no longer sign in. A link for an inactive account can only be for its exact debt (`N8` of `wallet/payouts`). The backend checks this when the link is created and again when a payment starts: `409 USER_INACTIVE` when the debt has changed, another payment for the account is open, or a payout request waits. | `backend/src/service/payment-start-service.ts` (`assertMayStart`); `backend/src/controller/payment-request-public-controller.ts` |
| **`acceptedToS: NOT_ACCEPTED`** | Allowed. No terms gate. | No token is read |
| **`deleted: true` behavior** | The request still loads and reads as `PENDING`. Starting a payment answers `400 INVALID_BENEFICIARY`. | `payment-request-service.ts:180-182,341-347`; `payment-request-checkout-service.ts` (`startPayment`) |
| **Maintenance mode (`503`)** | Both payment-request routes answer `503 MAINTENANCE_MODE`. `GET /v1/stripe/public` stays available. The public layout already replaces the page with the maintenance notice. The Stripe webhook also answers `503`, so a payment made just before maintenance is credited when Stripe retries. | `backend/src/middleware/restriction-middleware.ts:96-126`; `stripe-webhook-controller.ts` (`availableDuringMaintenance`); `apps/wallet/src/layouts/PublicLayout.tsx` |
| **Client-enforced-only rules** | Do not offer payment while a payment started in this tab is processing or has succeeded. A new tab or another browser cannot know about it: the server accepts a second start (`BE-payment-request-processing-restart`). | `payment-request-checkout-service.ts` (`startPayment`) |

## 3. Scope & Non-Goals

- **In scope:** the page at `/pay/:id`: reading the request, paying it through Stripe, returning from a bank redirect, and every end state.
- **Out of scope:**
  - Creating, cancelling and marking requests paid (`backoffice/payment-requests`).
  - A member's own list of requests and `POST /v1/payment-requests/:id/start`. No wallet slice owns these yet.
  - Invoices paid through a payment link (Draft card "Design invoices paid through payment requests").
  - Partial payments. The amount is fixed at creation.
  - Receipts. Nothing is emailed; the page is the only confirmation.
  - Balance checks by the page. For an active account a request stays payable after the debt is gone, and paying it then leaves a positive balance. For an inactive account the backend refuses the payment once the amount is no longer the exact debt; the page cannot know this before Pay is pressed. The top-up cap does not apply (`payment-request-checkout-service.ts`, `startPayment`).

## 4. Acceptance Scenarios

Every scenario runs signed out unless it says otherwise.

### Story S1: A payer sees what a payment link asks for without signing in
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending €25 request for Anna with the description "Debt after membership ended", expiring in 14 days.
- **Action:** Opens the link.
- **Visible outcome:** Anna's first name and last initial, €25, the description, the expiry date and a Pay button. No sign-in or terms screen.
- **Backend side effect:** One `GET /v1/public/payment-requests/:id`. No payment intent is created before Pay is pressed.

### Story S2: A payer pays the link and sees that the money arrived
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending €25 request for Anna, whose balance is €-25.
- **Action:** Presses Pay, pays in the Stripe form and waits.
- **Visible outcome:** The page says it is confirming the payment, then that the request is paid. The Pay button is gone.
- **Backend side effect:** One `POST .../start` and one payment intent of €25. After the webhook, the request is `PAID`, exactly one €25 transfer is linked to it and Anna's balance is €0.

### Story S3: A payer returning from their bank is not asked to pay twice
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending €25 request. The payment intent stays `processing`.
- **Action:** Pays through a bank redirect, lands back on the link and reloads.
- **Visible outcome:** The page says the payment is being processed and offers to check again, without a Pay button, also after the reload. It turns into the paid state once the money arrives. After a minute it stops checking by itself and says the page can be closed.
- **Backend side effect:** No second payment intent.

### Story S4: A failed or abandoned payment can be tried again
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending €25 request.
- **Action:** Closes the payment window, opens it again and uses a card that is declined, then one that works.
- **Visible outcome:** After closing, the Pay button is available again. After the decline the form stays usable and shows why. The working card ends in the paid state.
- **Backend side effect:** The request is credited once. Its other open checkouts are cancelled at Stripe.

### Story S5: A closed link takes no money
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** One paid online, one marked paid by a treasurer, one cancelled and one expired request (`arrange-payment-request --state`).
- **Action:** Opens each link.
- **Visible outcome:** Paid requests say they are paid. The cancelled and the expired one say so and show the treasurer's email address. None has a Pay button.
- **Backend side effect:** No `POST .../start`.

### Story S6: A link that closes while it is open does not start a payment
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending request, cancelled after the page loads.
- **Action:** Presses Pay. In a second run the request is cancelled while the payment form is open, and the payer confirms.
- **Visible outcome:** The page shows the cancelled state, not an unknown outcome.
- **Backend side effect:** `POST .../start` answers `409 INVALID_STATE_TRANSITION`, or the open intent was cancelled at Stripe. No payment can be completed for the request.

### Story S7: A wrong link says that nothing was found
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** None.
- **Action:** Opens `/pay/` with an unknown uuid, and with text that is no uuid.
- **Visible outcome:** "No payment request found" and a hint to check the whole link.
- **Backend side effect:** `404 PAYMENT_REQUEST_NOT_FOUND`.

### Story S8: Accounts that cannot sign in normally can still be paid for
- **Actor:** unauthenticated payer for an inactive member and for an invoice account; a signed-in member who has not accepted the terms
- **Precondition (Scenario CLI):** A pending request for each of the three. The inactive member owes €25, and their request is for exactly €25.
- **Action:** Opens each link. In a second run the debt of the inactive member changes to €20 after the page loads, and the payer presses Pay.
- **Visible outcome:** The same page as `S1`. The signed-in member is not sent to the terms screen. In the second run the page says that this link cannot be paid now and shows the treasurer's email address.
- **Backend side effect:** None beyond the reads. In the second run `POST .../start` answers `409 USER_INACTIVE` and creates no payment intent.

### Story S9: Maintenance mode blocks paying
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A pending request and `maintenanceMode: true`.
- **Action:** Opens the link.
- **Visible outcome:** The maintenance notice and no payment details.
- **Backend side effect:** None. Webhooks arriving meanwhile answer `503` and are retried by Stripe.

### Story S10: Without online payments the page says paying is unavailable
- **Actor:** unauthenticated payer
- **Precondition (Scenario CLI):** A backend without Stripe settings.
- **Action:** Opens a link.
- **Visible outcome:** "Online payment is unavailable", not "not found".
- **Backend side effect:** The routes are not mounted. A signed-out caller gets `401 MISSING_TOKEN` from the token middleware and a signed-in one a 404 without a JSON body; both differ from `S7` (`N4`).

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Anyone with the link sees the beneficiary's first name, nickname and last name (`entity/user/user.ts:325-330`), though the response type describes it as "John D.". The same full name is in the Stripe intent description, which a payer can read with the client secret (`service/stripe-service.ts:486`). | Show first name and last initial in both, changed in the backend. | Accepted as proposed |
| `N2` | `start` creates a new charge even when an earlier one is open or processing (`payment-request-checkout-service.ts`, `startPayment`). The second success is not credited and needs a manual refund (`payment-request-service.ts:694-712`). Refusing on any open intent would block retries, since abandoned ones count as open (`:441-453`). | Before Stage B, `start` asks Stripe for each open intent, answers `409 PAYMENT_IN_PROGRESS` if one is processing and cancels the others. | Accepted as proposed |
| `N3` | Deleting an account only checks open deposits (`service/user-service.ts:595-598`), and settlement has no `deleted` check (`payment-request-service.ts:694-720`), so a deleted account can be credited. | Block deletion while a payment is processing and cancel the other open intents. | Accepted as proposed |
| `N4` | Without Stripe a signed-out payer gets `401 MISSING_TOKEN`, not a 404 (`backend/src/index.ts:211,289-295`). | The page treats it as "online payment unavailable"; no backend change. | Accepted as proposed |
| `N5` | Cancelled and expired links are dead ends for people who cannot sign in. | Show the treasurer's email address, already configured in the wallet (`apps/wallet/vite.config.ts`). | Accepted as proposed |

## 6. API & Data Contract

- **Generated operations:** `getPublicPaymentRequest`, `startPaymentRequestPublic`, `getStripePublicKey`.
- **Domain wrapper (`packages/api/src/domains/payment-requests.ts`):** `usePublicPaymentRequest(id)` with `staleTime: 0` and `retry: false`; `useStartPublicPayment(id)` with `retry: false`, which invalidates the public request key when it settles.
- **Public response:** `uuid`, `forDisplayName`, `amount`, `expiresAt`, `description` (nullable), `status` (`PENDING`, `PAID`, `EXPIRED`, `CANCELLED`). The server derives the status; do not recompute it from the clock.
- **Start errors:** `404 PAYMENT_REQUEST_NOT_FOUND`, `409 INVALID_STATE_TRANSITION` (refetch), `409 PAYMENT_IN_PROGRESS` (say a payment is already being processed; added by `N2`), `409 USER_INACTIVE` (say the link cannot be paid now, with the treasurer's email address; the page does not say why, because the payer may be someone else), `400 INVALID_BENEFICIARY` (say it cannot be paid online), `503`, and `500`. Without Stripe: `401 MISSING_TOKEN` or a non-JSON 404 (`N4`). Starting again after an unknown outcome is safe: an intent whose secret never arrived cannot be paid.
- **Stripe:**
  - Load Stripe.js with `publicKey` from `GET /v1/stripe/public` when Pay is pressed.
  - Use `<origin>/pay/<uuid>` as the confirm `return_url`. The configured `returnUrl` points at the top-up flow and is not used here, so `validConfig` from `wallet/balance-and-topup` does not apply.
  - On return, take `payment_intent_client_secret` from the URL, remove the Stripe parameters from the address, keep the secret in `sessionStorage` under the request uuid and read the outcome with `stripe.retrievePaymentIntent`.
  - The secret is stored before the first confirm, so every reload, including the one after an unknown outcome, can read it.
  - If confirm fails because the intent was cancelled, refetch the request and show its state.
  - While it is `processing` or `succeeded` and the request is not `PAID`, refetch every 2 seconds for at most 60 seconds, then leave a manual check.
  - A late success on an expired request still credits it and sets it `PAID` (`payment-request-service.ts:685-735`), so the Stripe outcome wins over `EXPIRED`. In a tab without the secret, such a payment shows as expired until it settles.
- **Shared payment form:** the Stripe dialog in `apps/wallet/src/features/balance-and-topup/components/Checkout.tsx` moves to `apps/wallet/src/components/` in a small prep PR, since features may not import each other. The same PR changes its error handling: today every confirm error except `validation_error`, a declined card included, ends in an unknown outcome (`Checkout.tsx`, `confirm`). A decline must stay retryable.
- **Feature layout:** `apps/wallet/src/features/public-pay/`, route `/pay/$id` registered under `public` (not `guest`, so signed-in people keep access).

## 7. Verification Checklist (Stage B Definition of Done)

- [ ] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on Stage A spec; all `N*` questions resolved and merged on `next`.
- [ ] Any newly discovered doc-only nuance backported to `backend/docs/content/general/`, including that no Stripe deposit settles a payment request (`1-core-concepts.md`, `2-key-workflows.md`, against `payment-request-service.ts:669-674`).
- [ ] `scripts/verify.mjs` starts the backend without Stripe for `public-pay` too.
- [ ] Playwright specs in `e2e/specs/wallet/public-pay.spec.ts` map 1:1 to S1-S10 with ARIA handles and backend assertions, using the Stripe fixture in `e2e/fixtures/stripe.cjs`.
- [ ] Unit tests cover pure logic (`*.pure.ts`) and hooks (`use*.ts`).
- [ ] Every data state has a story and the loading state keeps the loaded size.
- [ ] `pnpm check` passes cleanly.
- [ ] `pnpm verify wallet/public-pay` passes with proof in `e2e/proof/public-pay/`.
- [ ] GitHub Project Draft card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-payment-request-processing-restart` | Blocker | `startPayment` only checks that the request is `PENDING`, so it starts a new charge while an earlier one is open or processing (`service/payment-request-checkout-service.ts`) | On `develop` before Stage B: refuse with `409 PAYMENT_IN_PROGRESS` while an intent is processing, cancel the other open ones (`N2`) |
| `BE-payment-request-public-name` | Hardening | The public response and the Stripe intent description carry the full name (`service/payment-request-service.ts:226-236`; `service/stripe-service.ts:486`) | Show first name and last initial in both, on `develop` (`N1`) |
| `BE-payment-request-minimum-amount` | Hardening | No minimum above 0 (`service/payment-request-service.ts:194-198`), while Stripe refuses EUR under €0.50, so paying answers 500 | Refuse such amounts at creation |
| `BE-payment-request-public-start-limit` | Hardening | Each unauthenticated `POST .../start` creates a new intent at Stripe, without a rate limit | Rate-limit or reuse the open intent |
| `BE-payment-request-delete-in-flight` | Hardening | Deletion ignores payment-request intents and settlement ignores `deleted` (`service/user-service.ts:595-598`; `service/payment-request-service.ts:694-720`) | On `develop`: block deletion while a payment is processing and cancel the other open intents (`N3`) |
