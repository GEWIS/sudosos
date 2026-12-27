# Quick-buy dock

The quick-buy dock shows a user at a self-service point of sale up to six products that they probably want, each in a fixed spot.

## What it is

A dock belongs to one point of sale. There are two kinds:

| Dock | Who sees it | What counts |
|---|---|---|
| Personal | Users who allow extensive data processing | Their own purchases and the popular products |
| Shared | Everyone else, and all invoice accounts | Only the popular products |

`QuickBuySpot` stores the last spot of each product, also after the product left the dock.

## Rules

### Which products

- Only products that the point of sale sells now can be on the dock.
- Only purchases that people made for themselves count. A purchase counts once per product, whatever the quantity.
- Own purchases count from every point of sale, up to two years back. Their weight halves every 90 days.
- Popularity is a product's share of the sales at this point of sale in the last 90 days. The weight of a sale halves every 14 days. Popularity never counts for more than two own purchases made today.
- A product only gets popularity points when at least five different people bought it there in those 90 days.
- When several containers hold a product, a personal dock uses the one that the user last bought it from. Otherwise the dock uses the oldest container. The container decides who the seller is.

### Which spot

- A product keeps its spot while it is one of the best six.
- Equal scores prefer a product already on the dock, then the lower product id. A product that returns gets its old spot back if that spot is free; contested and remaining free spots are assigned in ranked score order from the left.
- The spots are saved after a purchase that a user makes for themselves at a self-service point of sale. That purchase itself does not count until the next time. If saving fails, the purchase still stands.

### Access and removal

- Only the user who signed in at the point of sale can get the dock, and only while their account is active. An administrator cannot get someone else's dock.
- Withdrawing consent or deleting the account deletes the personal spots. Making an account inactive keeps them. Deleting a point of sale deletes all its spots.

## Why it works this way

- **Five buyers:** otherwise a quiet point of sale would show what one person buys.
- **Shared dock for invoice accounts:** several people can use such an account, and it cannot give consent itself.
- **Only purchases for yourself:** a round on someone else's account says little about that person.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Scores and spots | `helpers/quick-buy.ts` |
| Read, save and delete docks | `service/quick-buy-service.ts` |
| Stored spots | `entity/point-of-sale/quick-buy-spot.ts` |
| Save after a purchase | `service/transaction-service.ts` |
| Endpoint | `controller/user-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
