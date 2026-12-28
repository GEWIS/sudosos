# Write-offs

A write-off clears the debt of someone who will not pay any more, and deletes their account.

## What it is

It is a transfer from outside SudoSOS to the user for exactly their debt. The balance is zero afterwards, so the account can be deleted in the same step.

## Rules

- Only members and local users with a debt can get a write-off. Nobody can write off their own account.
- It always covers the full debt.
- The `highVatGroupId` server setting must hold a valid VAT group. The PDF of the write-off uses it to show VAT.
- Open Stripe payment attempts of the user are cancelled first, as described under [deposits](/topics/deposits). The write-off is refused while a payment is being processed or has been paid but not added yet.
- A write-off cannot be undone. The account can be [reopened](/topics/accounts), but the debt does not come back.

## Why it works this way

- **Clearing and deleting together:** otherwise the user could go into debt again on an account that was just cleared.
- **Checks before Stripe:** cancelling a payment cannot be undone. SudoSOS first checks everything else that could refuse the write-off.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Rules | `service/write-off-service.ts` |
| PDF | `service/pdf/write-off-pdf-service.ts` |
| Deleting the account | `service/user-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
