# Payout requests

A payout request is how a user gets the money on their account back. They ask for their full balance, and the treasurer approves the request and makes the bank transfer.

## What it is

| Status | Meaning |
|---|---|
| `CREATED` | The request waits for a decision. |
| `APPROVED` | The balance was taken off the account. The treasurer pays it to the bank account. |
| `DENIED` | The treasurer refused the request. |
| `CANCELLED` | The user withdrew the request, or their account was deleted while it waited. |

SudoSOS does not know whether the bank transfer was made. An approval only takes the money off the balance.

## Rules

### Creating

- Members and local users can ask for a payout, if their balance is above zero. Organs use [seller payouts](/topics/seller-payouts) instead.
- Nobody chooses an amount. It is always the full balance.
- A user can have one waiting request.
- The bank account must be a valid IBAN, from any country that uses IBANs.
- Open Stripe payment attempts for unpaid deposits and payment requests of the user are cancelled. The request is refused while a payment is being processed or has been paid but not added yet.
- A user signed in at a till cannot use payout requests.

### While it waits

- The account is inactive, so the user cannot buy. No new payment can start either.
- Nothing makes the account active: not a sign-in through GEWIS Web, not the nightly sync, not an administrator.

### Deciding

- Approving and denying need permission on all payout requests. Only the user can cancel.
- Approving a deleted user's request is refused; denying it remains possible.
- The treasurer sends the amount that they saw. If the balance changed, the approval is refused and nothing happens.
- After an approval the balance is zero. If the request asked to close the account, the account is deleted and stays deleted until reopened (the request itself stays `APPROVED`). Otherwise it stays inactive: a current member becomes active again at the next GEWIS Web sign-in or nightly sync, and an administrator has to activate a local user.
- After a denial or cancellation the account is active again, if it was active before.
- The user gets an email about an approval or denial, and cannot turn it off. If the email fails, the decision still counts.
- Only an approved request has a PDF.

### Refusing the terms of service

- Someone who has not accepted the current terms can still request a payout, follow it and cancel it, but only for themselves.
- They can ask to close their account with it, only for their own account and only while they have not accepted the current terms. The approval then also deletes the account.
- While such a request waits, they cannot accept the terms. They have to cancel the request first.

## Why it works this way

- **Full balance:** payouts are for people who leave or who do not accept the terms.
- **Inactive while waiting:** otherwise someone could spend the money that the treasurer is about to transfer.
- **The amount comes from the treasurer's screen:** a purchase can still be corrected while the request waits. The treasurer must not transfer another amount than SudoSOS takes off.
- **No local admins:** an inactive local admin cannot sign in, so a request would lock them out.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Requests and statuses | `entity/transactions/payout/` |
| Rules | `service/payout-request-service.ts` |
| Staying inactive, closing the account | `service/user-service.ts` |
| Access before accepting the terms | `middleware/restriction-middleware.ts` |
| Endpoints | `controller/payout-request-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
