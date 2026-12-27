# Audit log

The audit log records who changed what, and when. It covers changes to money, accounts, roles, the catalogue and settings.

## What it is

An entry holds:

| Part | Meaning |
|---|---|
| Actor | The user who made the change, and the name they had then |
| System actor | The part of the system that made the change, when no user did |
| Action | For example `invoice.delete` |
| Entity | The kind and id of the changed record |
| Changes | What changed |

The system actors are `LDAP_SYNC`, `GEWISDB_SYNC`, `USER_EXPIRY`, `TASK_QUEUE`, `STRIPE`, `PAYMENT_LINK` (someone with a payment link) and `PASSWORD_RESET_REQUEST` (someone who asked for a new password). An entry without any actor belongs to a user who was removed.

For a sign-in that creates or updates an account, or a password reset, the owner of the account is the actor.

## Rules

### What is in the changes

- An update holds only the fields that differ, before and after.
- Creating and deleting usually hold what identifies the record, such as its owner and amount. Invoices hold nothing there, because a cancelled invoice stays in the database.
- Secrets and their hashes are never stored.
- A changed name or email address of a user is only marked as changed.

### Writing an entry

- The service that makes the change writes the entry, in the same database transaction. Either both are saved or neither is.
- The actor is passed to the service as an argument. It is never guessed from the request.
- Entries are never changed or deleted.
- No test finds a service that forgets its entry. Check this in every review.

### What is not recorded

- New purchases. Correcting or deleting one is recorded.
- Each status that Stripe reports for a payment, which has its own table. Starting, cancelling and booking a payment are recorded.
- Signing in.
- Changes that nobody decided: the time of the last sign-in, a PIN hash that is renewed, default notification preferences, the balance cache and the nightly Wrapped.

### Reading it

Only the `Super admin` role can read the audit log by default. To filter on the id of a record, also give one kind of record, because ids repeat between kinds.

## Why it works this way

- **No new purchases:** there are far more of them than of all other changes. They would hide the few changes that the log is for, and the purchase itself already shows who made it.
- **No names or email addresses of users:** entries stay forever, so personal data in them could not be erased. The entry holds the id of the user instead. The address on an invoice is an exception: a change of it is stored in full.
- **The log line comes earlier:** the `AUDIT` line in the logs is written before the transaction is saved. Only the table proves that something happened.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Every action, entity and system actor | `entity/audit/audit-log-entry.ts` |
| Writing and comparing | `service/audit-service.ts` |
| Endpoint | `controller/audit-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
