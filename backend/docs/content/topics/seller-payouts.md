# Seller payouts

A seller payout settles the sales of one organ over a period. It takes the revenue off the organ's balance, so the treasurer can book it for that organ.

## What it is

A payout has a seller, a period, a reference and an amount. The period includes its start and excludes its end.

Creating one links every sale of the seller in that period to the payout. It also makes a transfer from the seller to outside SudoSOS. The amount is always the total of the linked sales, so nobody can set it by hand.

A sale here is a sub-transaction: the part of a purchase that one seller sold.

## Rules

### Creating

- Only an organ that is not deleted can get a payout, and only over a past period with sales.
- The periods of one seller cannot overlap. Reversed payouts do not count.
- A preview shows the sales in a period before anything is saved. It lists per day, in Dutch time, what is already paid out and what is not.
- The transfer has the date of the end of the period, not the date on which the payout was made.

### After a payout

- A purchase with a linked sale cannot be corrected or deleted.
- A sale can still appear in a paid period, when a correction moves a purchase to this seller. The report of the payout then shows a difference.
- Updating the payout links such sales and sets the new amount. It can also change the reference. The period stays the same.
- Each PDF version is kept. A PDF is never overwritten.

### Reversing

- Deleting a payout reverses it. The payout stays visible, and a new transfer with today's date returns the money to the seller.
- The sales are free again. They can be corrected, or paid out in a new payout with a new number.
- A reversed payout keeps its PDFs, gets no new ones and has no live report. It cannot be changed or reversed again.
- A payout of a deleted organ cannot be changed or reversed.

## Why it works this way

- **VAT is counted here:** one purchase can have several sellers, so VAT is reported per seller and not per purchase.
- **Dated at the end of the period:** the payout for June gets the date 1 July 00:00, also when the treasurer makes it in August. It then belongs to June. See [the BAC books](/topics/bac-balance).
- **Linked sales are locked:** a change would make the payout and its PDF wrong.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Rules | `service/seller-payout-service.ts` |
| Totals and sales per day | `service/report-service.ts` |
| Endpoints | `controller/seller-payout-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
