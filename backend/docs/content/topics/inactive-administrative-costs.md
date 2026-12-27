# Inactive administrative costs

Inactive administrative costs are a yearly charge on accounts that still hold money but are no longer used. An administrator warns and charges these users, usually once a year.

## What it is

A cost is a transfer from the user to outside SudoSOS. The amount is the `administrativeCostValue` server setting, or the whole balance if that is lower.

The date of the last activity is the newest purchase or transfer of the user. These do not count: earlier administrative costs, reversed transfers and the reversals themselves.

## Rules

| Step | Rule |
|---|---|
| Warn by email | No activity for two years, and not warned since |
| First charge | No activity for three years, and warned at least one year ago |
| Next charges | Every year until the balance is €0, without a new warning |

- Only members and local users with a positive balance are warned or charged. Someone who never had any activity is not.
- New activity starts the cycle again, with a new warning.
- The backend locks the users and checks the rules again when it warns or charges. Running it twice charges nobody twice.
- A warning counts only when its email was sent. If the email keeps failing, its [task](/general/4-external-integrations) has to be retried. A new request does not send a second one.
- Warning users needs `notify:all:InactiveAdministrativeCost`. Charging users, including by hand, needs `create:all:InactiveAdministrativeCost`. A manual charge works for every type of account, skips the rules about activity and warnings, still needs a positive balance, and sends no email.
- A cost in a [stored report](/topics/stored-reports) or of a deleted user cannot be deleted.

## Why it works this way

- **Warning first:** the email tells people how to avoid the costs. An active user can buy something or top up. An inactive user cannot, so their email tells them to ask the treasurer for a payout.
- **Reversals do not count:** they correct a mistake and say nothing about whether someone uses the account.
- **Never more than the balance:** the costs must not put anyone in debt.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Rules, warnings and charges | `service/inactive-administrative-cost-service.ts` |
| Endpoints | `controller/inactive-administrative-cost-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
