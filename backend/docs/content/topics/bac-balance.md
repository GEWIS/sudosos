# SudoSOS in the BAC books

The BAC treasurer keeps the total SudoSOS balance as one post in the BAC books. Compare it against SudoSOS with the checks below.

## What it is

The total is the sum of all balances: what SudoSOS owes to users, minus what users owe to SudoSOS. Periods are never closed, so a balance in the past can still change. A late [seller payout](/topics/seller-payouts) or a deleted purchase does that, for example.

## Rules

### Compare the balances

1. Call `GET /balances/summary` for the start and for the end of the period, with `includeDeleted=true`.
2. Add `totalPositive` and `totalNegative`. The second one is already a negative number.

Deleted accounts have to be included. Otherwise closing an account changes a past total. Points of sale are not in the summary.

### Check the change

Opening balance + credit − debit = closing balance.

- Use the categories from `GET /transfers/summary`. Its overall total also has transfers between two accounts, which do not change the SudoSOS total. Neither do purchases. A guest who pays by card is counted through the category `terminalPayments`.
- A payout for June has the date 1 July 00:00, Dutch time. The balance at that moment includes it. The transfer summary includes its start date and excludes its end date. So set both dates one millisecond after midnight, and June's payout counts in June.
- A reversed payout stays in June. The reversal counts on the day it was made.

### Allow for Stripe

- SudoSOS records an online or [card payment](/topics/terminal-payments) at once and without fees. Stripe pays out days later. Subtract payments that have not reached the books yet. For example, €20 paid on 30 June makes the books €20 lower at the end of June.
- A [payment request](/topics/payment-requests) that was marked as paid by hand is in the `paymentRequests` category, but never comes from Stripe.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Balances | `service/balance-service.ts` |
| Transfer categories | `service/transfer-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
