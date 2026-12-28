# Background tasks

Some work is too slow for a request, such as sending email or comparing all users with GEWISDB. It goes into a queue in the database, and the API processes work through it.

## What it is

| Status | Meaning |
|---|---|
| `pending` | Waiting for its turn, or for another attempt |
| `processing` | A worker is busy with it |
| `completed` | Done |
| `failed` | Gave up after five attempts |

There are three kinds of tasks: sending a notification, the nightly user sync and a preview of that sync.

## Rules

### The queue

- A worker holds a task for one minute at a time and keeps renewing that. If the lease expires, the lost lease counts as a failed attempt, retries after the normal backoff, and fails the task on the fifth attempt.
- After a failed attempt, the task waits 2, 4, 8 and then 16 seconds.
- With `get:all:Task` and `retry:all:Task`, an administrator can retry a failed notification; two concurrent retries can only schedule it once. A failed sync needs a new run.
- The payload is removed on completion and discarded when a sync fails, but kept on a failed notification for manual retry. The payload itself is never shown in the API, the logs or the audit log, because it holds the message and the email address.
- The type, channel and recipient's user id of a notification stay on the task. The API looks up the recipient's current name, and shows it only to someone with `get:all:User`. Live updates never include the recipient.
- Committed task changes are published to `tasks:all` as `task:updated`.

### Running it

- The API processes run the workers, not the scheduled jobs. Without an API process, no email is sent.
- Both therefore need the same LDAP and GEWISDB configuration.

### The user sync

- The sync runs every night at 01:11, Dutch time. It asks GEWISDB about each member and LDAP about each account with an LDAP sign-in, and updates the account.
- An administrator can start a preview. It shows what the sync would do and changes nothing. Its results are kept for 24 hours.
- Two syncs of the same kind cannot run at once.
- If a source limits the number of requests, the sync waits as requested up to 60 seconds per wait, three retries (four tries total) per call, and ten minutes in total per run. If no wait time is given or a limit is reached, it goes on without that source. The next night starts with the first user that was not checked.

### Other scheduled jobs

`cron.ts` starts them directly rather than as task-queue entries, though the expiry jobs enqueue notification tasks. Every night they update the balance cache, notification preferences, expired accounts and near-expiration warnings, and in December (plus 1 January) [Wrapped](/topics/wrapped). Every hour they expire old sync previews, and every 15 minutes they fetch organs, their members and roles from LDAP.

## Why it works this way

- **An email can arrive twice:** if a worker stops right after sending, nobody knows that it was sent. Sending it again is better than losing it.
- **A queue in the database:** every API process can take tasks from it, and a restart loses nothing.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Queue | `service/task-service.ts` |
| Worker | `workers/task-runner.ts` |
| User sync | `service/sync/` |
| Schedule | `cron.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
