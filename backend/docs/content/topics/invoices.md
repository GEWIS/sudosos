# Invoices

An invoice is a top-up with a paper trail. It adds money to a user's balance, and the purchases on it are the reason for the amount.

## What it is

Creating an invoice makes a transfer from outside SudoSOS to the user, for the total of the purchases on it. The user then pays the invoice by bank transfer, outside SudoSOS.

| State | Meaning |
|---|---|
| `CREATED` | A draft. The user already has the money on their balance. |
| `SENT` | The invoice was sent. |
| `PAID` | The payment arrived. This is final. |
| `DELETED` | The invoice was cancelled. This is final. |

## Rules

### Creating

- Members, local users, local admins and invoice accounts can get an invoice. Issuing, editing and cancelling one need `create:all:Invoice`, `update:all:Invoice` and `delete:all:Invoice`; `INVOICE` accounts can only read their own.
- An invoice holds whole purchases of that user, and its amount is exactly their total.
- A purchase can be on one invoice at a time. A purchase that was paid by card at a till cannot be invoiced.
- The list of purchases that can be invoiced comes in pages. A client has to fetch them all before it adds up a total.
- A purchase on an invoice cannot be corrected or deleted.

### Changing and cancelling

- The state only moves forward.
- The address and other details can be corrected until the invoice is `PAID`.
- Cancelling takes the money off the balance again with a second transfer. The purchases can then go on a new invoice.
- A `PAID` invoice cannot be cancelled, and neither can an invoice of a deleted user.

### PDFs

- A draft has no stored PDF. It is made again each time someone opens it.
- Sending the invoice stores the first PDF. Later corrections and cancelling add a version.
- Stored PDFs are never overwritten.

## Why it works this way

- **Money first, payment later:** the purchases were already taken off the balance. The invoice gives that amount back, and the user owes it to the bank account instead.
- **No VAT on the transfer:** the VAT is in the purchases. It reaches the books through the [seller payouts](/topics/seller-payouts).
- **Not for collecting a debt through a link:** a [payment request](/topics/payment-requests) for the same amount would add the money a second time.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Invoices and states | `entity/invoices/` |
| Rules | `service/invoice-service.ts` |
| PDFs | `service/pdf/invoice-pdf-service.ts` |
| Endpoints | `controller/invoice-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
