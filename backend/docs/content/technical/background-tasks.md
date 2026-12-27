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

- A worker holds a task for one minute at a time and keeps renewing that. If the worker stops, another one takes over.
- After a failed attempt, the task waits 2, 4, 8 and then 16 seconds.
- An administrator can retry a failed notification. A failed sync needs a new run.
- The contents of a task are never shown in the API, the logs or the audit log, because they can hold personal data.

### Running it

- The API processes run the workers, not the scheduled jobs. Without an API process, no email is sent.
- Both therefore need the same LDAP and GEWISDB configuration.

### The user sync

- The sync runs every night at 01:11, Dutch time. It asks GEWISDB about each member and LDAP about each account with an LDAP sign-in, and updates the account.
- An administrator can start a preview. It shows what the sync would do and changes nothing. Its results are kept for 24 hours.
- Two syncs of the same kind cannot run at once.
- If a source limits the number of requests, the sync waits when that source says for how long, up to ten minutes in total. After that it goes on without that source. The next night starts with the first user that was not checked.

### Other scheduled jobs

`cron.ts` starts them. They do not use the queue. Every night they update the balance cache, notification preferences and expired accounts, and in December [Wrapped](/topics/wrapped). Every 15 minutes they fetch organs, their members and roles from LDAP.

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
