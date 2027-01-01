# Points of sale

A point of sale is where people buy, such as the bar or a fridge, and the device running it is called a till. It belongs to an organ and offers containers with products.

## What it is

The setting `useAuthentication` decides how people buy:

| `useAuthentication` | Name | How it works |
|---|---|---|
| `true` | Self-service | Buyers sign in at the till with a PIN, NFC card, barcode or QR code, and pay from their own balance. |
| `false` | Staffed | A cashier picks the buyer and rings up the purchase. The buyer does not sign in. |

Every point of sale has its own account of type `POINT_OF_SALE`. The till signs in with it.

## Rules

### Who may ring up a purchase

- Everyone may buy something for themselves.
- **Self-service:** to charge someone else, a user must be signed in at that till and have a role that allows it. The default role `AuthorizedBuyer` does.
- **Staffed:** the cashier must be allowed to sell there. That holds for:
  - the point of sale owner, its dedicated account and members of the owning organ
  - people with one of its cashier roles. Only a custom role can be a cashier role (legacy system-default `Seller` or user-type-bound roles remain honoured if already stored)
- If the person signed in is not the chosen cashier, both must be allowed to sell there.
- An integration can only sell at staffed points of sale, with a cashier role and as the cashier itself. Nobody else can choose an integration as cashier.
- Local admins may always ring up a purchase.

### Signing in at a till

- A sign-in at a till can only buy at that point of sale. It opens few other endpoints: what a buyer needs there, and switching the device to another till for those who may set up tills.
- With a QR code, the till shows a code and the user confirms it on their own phone. Claiming answers `202` until confirmed, and only that till can collect the sign-in (repeatable until one minute after confirmation). A cancelled session never yields a token, even if it was confirmed first.
- People who may not buy can still sign in, for example with an inactive account. Their purchase is then refused.

### Pairing a till

1. A new till asks for a pairing session and shows a code of six characters.
2. Someone picks the point of sale and enters the code. By default, members of the owning organ and administrators may do that.
3. The till collects its own sign-in, with a secret that only this device has.

- The session lasts ten minutes, and ten more after the approval.
- Five wrong codes close the session if the request names it, as the link in the QR code does. A wrong code without a session is not counted.
- The other way is to sign in on the device itself and pick a point of sale. The device then swaps that sign-in for the one of the till.
- Both ways are in the audit log.

### Unpairing a till

- Unpairing signs out every device of the point of sale and everyone signed in there, at once (tokens signed before token versions existed count as version 0 and keep working until the first unpair). It also removes the key that its account can sign in with, and closes its open QR sessions and approved pairing sessions.
- The point of sale itself stays, and can be paired again.
- Deleting a point of sale does the same.

## Why it works this way

- **A staffed till needs a cashier:** the account of the till cannot buy for itself, except for guest card [terminal payments](/topics/terminal-payments). Every other purchase therefore has a person who made it.
- **The code is not in the link:** a forwarded link alone pairs nothing. Only enter a code from a till that is in front of you, because anyone can start a pairing session.
- **The till gets its own sign-in:** with a code, the account of the person who pairs it never reaches the device.
- **Unpairing exists for lost or stolen tills.**

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Who may sell | `helpers/pos-authorization.ts`, `service/transaction-service.ts` |
| Pairing | `service/till-pairing-service.ts` |
| QR sign-in | `service/qr-service.ts` |
| Unpairing and deleting | `service/point-of-sale-service.ts` |
| Swapping a sign-in for the one of the till | `controller/authentication-secure-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
