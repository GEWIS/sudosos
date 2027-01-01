# Personal data export

The export gives someone all personal data that SudoSOS holds about them. It answers an access request under the GDPR (articles 15 and 20).

## What it is

One JSON document with the profile, roles, settings, purchases, transfers, payments, payout requests, notifications and other records of the user.

## Rules

### Who can get it

- Members, local users and local admins can export their own data. An administrator can export anyone of these types, also a deleted user.
- The export has its own permission. A role that may look up users cannot export them.

### What is in it

- What SudoSOS holds about the user, but never secrets. It says that a PIN is set, not what it is.
- Purchases that the user rang up for others, and sales from their own containers. These show only the id, date, point of sale and total.
- Notifications to the user, also those that are waiting or could not be sent. Only the kind, channel and date, not the message.
- Audit log entries of what the user did, without the changed values. Entries of what others did to the account are not in it.

### What is hidden or left out

- Other people are shown as `Redacted`. Organs, points of sale, integrations and API keys keep their name.
- Most text that someone else typed is hidden too, because it can hold personal data of others. The addressee and reference of an invoice stay.
- Files that the user uploaded and payments at a till that were never completed are not in it. Online deposits that were never completed are.
- Sales of the user's organs are not in it, because those are other people's purchases.

## Why it works this way

- **A new kind of data has to be added by hand:** the export lists each kind of record. A feature that stores something about a user adds it in the same PR.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Collecting and hiding data | `service/user-data-export-service.ts` |
| Every field | `controller/response/user-data-export-response.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
