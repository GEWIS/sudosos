# Terminal payments

A terminal payment lets a guest without a SudoSOS account pay by card at a staffed till. The payment goes through a Stripe card reader.

## What it is

The purchase is booked on the account of the point of sale. When the card payment succeeds, the same account gets a transfer for the same amount. Its balance therefore does not change, and the sellers still get their revenue.

Until the payment succeeds, the order is a temporary transaction. It becomes a real purchase when the money is there. Cancelling removes it.

## Rules

### Starting

- Only a staffed point of sale can take card payments from guests. The buyer is always the account of that point of sale.
- The cashier and the account that sends the request must both be allowed to [sell there](/topics/points-of-sale).
- The amount is fixed. To change the order, cancel it and make a new one.
- A card reader handles one payment at a time.

### Declined or cancelled

- A declined card leaves the payment open, so a late Stripe success still books and pays it. Otherwise the cashier can send the same payment to a reader again or cancel it.
- If the guest cancels on the reader, the payment is cancelled.
- If the reader loses its connection or Stripe returns an unknown failure code, the payment stays open: a late Stripe success still books and pays it, or the cashier can cancel it (or restart it on a reader).
- A payment cannot be cancelled when the card was already charged or is being charged. The till then has to look up the current state.

### After the card is charged

- The purchase is always booked. It does not matter if a product, container or point of sale was deleted meanwhile, or if someone was made inactive.
- The purchase cannot be corrected, deleted or put on an invoice.

## Why it works this way

- **Booked on the point of sale:** a guest has no account, but every purchase needs a buyer.
- **Always booked after the charge:** the guest has paid and has the product. Refusing the purchase would only hide that.
- **A failed attempt does not end the payment:** some cards first ask for a PIN. The reader then goes on with the same payment.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Payments and temporary transactions | `entity/transactions/terminal/` |
| Rules | `service/terminal-payment-service.ts` |
| Reports from Stripe | `service/stripe-webhook-service.ts` |
| Endpoints | `controller/terminal-payment-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
