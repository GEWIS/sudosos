# User sync preview

See [Background tasks](./tasks.md) for the start and poll flow and acceptance
scenarios. This page lives under Operations and requires `update:all:User:*`.
It can run without permission to list other background tasks.

## Scope

The preview classifies existing user accounts using all configured sources,
LDAP/AD only, or GEWISDB only. No account or role is changed. The separate
15-minute LDAP fetch of accounts and roles is outside the preview. Only cron
queues the applying sync, at 01:11 Amsterdam time.

* **Passed** means at least one source handled the user and none failed. The
  account may already be up to date.
* **Failed** means at least one selected source reported a missing or expired
  account or encountered an error. On the scheduled run a negative answer can
  remove an LDAP binding or close an account. GEWISDB closure also requires
  `allowGewisSyncDelete`. A thrown lookup error skips that source's cleanup.
* **Skipped** means all sources skipped the user, for example because the
  user has no binding to those sources.

## API and recovery

`POST /v1/sync/users` selects sources and returns 202. Omit the service
parameter for all configured sources. An unavailable source or duplicate run
returns an error. Follow `GET /v1/sync/users/{id}` until completed or failed.
Each outcome tab requests its own page using outcome, take and skip. Totals
come from progress. Results expire after 24 hours. Display current account
names or the id if unavailable. Link to user details only with the user grant.
Keep the last successful page visible while refreshing. A read failure retries
the same task. Only an explicit new run starts another preview.
