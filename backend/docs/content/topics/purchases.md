# Purchases

A purchase takes money from one buyer and gives it to one or more sellers. The code and the API call it a **transaction**.

## What it is

[Core Concepts](/general/1-core-concepts) describes how a purchase is built up: one transaction, a sub-transaction per container, and a row per product.

## Rules

### Making a purchase

- Everyone involved must be active and must have accepted the terms of service if their account needs that. This holds for the buyer, the person who rings it up and the sellers.
- Organs, integrations and points of sale cannot buy. The one exception is a guest who [pays by card](/topics/terminal-payments).
- A buyer cannot be one of the sellers.
- The total in the request must match the prices of the product revisions in it.
- The products must be in the containers, and the containers must be at the point of sale. An older revision is accepted, unless the point of sale, or a container or product in the purchase, was deleted.
- A buyer who cannot go into debt needs enough balance.
- [Points of sale](/topics/points-of-sale) describes who may ring up a purchase for someone else.

A client can check a purchase before it makes one. That check does not look at the balance, so the purchase itself can still be refused.

### Sending a purchase twice

- A client can send an `Idempotency-Key` with a purchase. If the same order comes in again with the same key, the backend returns the first purchase and does not charge anyone again.
- The key belongs to the point of sale, not to the person. Someone else at the same till can repeat the request, as long as they resend the exact same body (including `createdBy`). RBAC, body validation and, for lesser POS tokens, the POS-token check still run before the replay.
- The repeat works even if the balance is used up, the catalogue has changed, or the buyer or `createdBy` cashier was deactivated (a deleted caller or deactivated local admin still cannot authenticate). If the purchase was corrected, the answer is the corrected one.
- The same key with another order is refused. So is a repeat of a purchase that was deleted.
- A refused purchase does not use up its key.

### Correcting and deleting

- A correction changes the purchase in place. It keeps its id, its date, its point of sale and the person who rang it up.
- The new rows use the revisions from the time of the purchase, so the old prices still apply. A correction is refused if one of its products or containers, or the point of sale, was deleted since.
- A new buyer, or a higher total, needs enough balance if that buyer cannot go into debt.
- Deleting removes the purchase for good. The audit log keeps what it was.
- A purchase cannot be corrected or deleted when it is on an [invoice](/topics/invoices), is part of a [seller payout](/topics/seller-payouts) or was paid by card.
- If a correction or deletion brings someone's balance back to €0 or more, their [fines](/topics/fines) are settled.

## Why it works this way

- **Keys against double purchases:** if the answer gets lost, the till cannot know whether the purchase was made. Without a key, trying again could charge the buyer twice.
- **Older revisions are accepted:** the catalogue can change while someone is still choosing. The buyer pays the price they saw.
- **Old prices in a correction:** it fixes what was sold, not what it cost.
- **Purchases are deleted, not reversed:** a correction already changes a purchase in place, so history does not depend on keeping the wrong one.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Purchases, parts and rows | `entity/transactions/` |
| Rules | `service/transaction-service.ts` |
| Repeat keys | `helpers/idempotency-key.ts` |
| Endpoints | `controller/transaction-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
