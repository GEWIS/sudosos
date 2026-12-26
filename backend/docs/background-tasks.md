# Background tasks

[Issue 322](https://github.com/GEWIS/sudosos-backend/issues/322) describes a fine
warning request that can time out while sending mail. On develop, without Redis,
a stubbed SMTP transport receives a call before `Notifier.notify` returns.
With Redis, the request still renders every message and the application cannot
inspect or retry failed jobs.

The dry-run endpoint also waits for every LDAP and GEWISDB lookup before
returning all classifications in one response. The Backoffice preview is
disabled because a full run of roughly 3,000 users exceeds the HTTP timeout.
A regression test blocks the directory, starts a task, reads progress while
it is blocked and checks the results after release.

## Acceptance criteria

* A successful notification request persists work before it returns. It never
  renders mail or waits for SMTP. Mandatory mail and channel preferences still
  apply. Cron can enqueue without running a worker.
* API replicas share the database queue. Each claim increments the attempt
  count and grants one renewable lease. Only its current owner can finish it.
  No transaction stays open during delivery. Shutdown stops new claims and
  waits for active handlers.
* A failed attempt waits 2, 4, 8 or 16 seconds before another attempt. A lost
  lease counts as a failed attempt. After five attempts the task stays failed
  until an operator retries it or a new sync is scheduled. Two concurrent retries can only schedule it once.
* Delivery is at least once. A crash after SMTP accepts a message but before
  completion commits can send a duplicate. A queued or failed inactivity
  warning cannot start the one-year waiting period for a charge. Repeating
  the request while the warning is outstanding cannot schedule a second one.
* Only the worker needs the payload. Remove it on completion. Keep failed notification payloads
  for manual retry. Discard failed sync payloads. Never expose it, lease credentials, recipient details
  or raw exception messages in HTTP, socket events, audit entries or logs.
* With `get:all:Task`, a maintainer can list tasks newest first, filter by
  status and type, inspect one task and see global counts. Retrying also
  requires `retry:all:Task`. Record the operator and automated transitions.
  Publish committed changes to authorized subscribers of `tasks:all` as
  `task:updated`. Refresh the displayed page after reconnecting.
* The task API lives under `/v1/tasks`. The list, `/stats` and `/{id}` use GET.
  POST `/{id}/retry` returns the pending task. Invalid filters or ids return
  400, missing tasks 404 and non-failed retries 409. Liveness stays DB-free.

## Deployment

Drain BullMQ's `mail-queue` with the old workers before removing them. The
database migration creates an empty queue. Redis still backs cross-replica
WebSocket delivery. API replicas run the workers and need the same LDAP
and GEWISDB configuration as cron. Individual source requests time out after
30 seconds. The overall run can take longer and renews its lease every 20
seconds. A shutdown beyond the existing ten-second grace period leaves the
lease to expire. Stop producers and drain pending tasks before rolling
back the migration, which drops the task table.

## Long-running user sync

* POST `/v1/sync/users` requires `update:all:User`. Resolve the case-insensitive
  service filter against enabled sources, rejecting invalid or empty selections
  before enqueueing. Respond with 202, the pending task and a Location header.
  No directory call, target scan or user change happens on this request.
* Poll GET `/v1/sync/users/{id}` with the same permission. A successful response
  contains the task state and progress. Stop polling at completed or failed.
  Completed previews return paginated outcomes, failures first. Use the
  optional `outcome` query parameter to page one category at a time. Store only
  outcome IDs, resolve current names at read time and expire the IDs after
  24 hours. Task readers and socket subscribers see aggregate counts only.
* A manual preview always runs in dry-run mode. The 01:11 Europe/Amsterdam
  cron job alone schedules the applying sync. The 15-minute fetch is independent.
  An active reservation prevents overlapping jobs of the same kind. The next
  scheduled run can proceed after a terminal failure. Operators cannot turn
  a preview into an applying sync or run the nightly job through manual retry.
* Each attempt uses fresh source clients and the source selection saved at
  enqueue time. Setup failure triggers automatic retry. Individual failures
  remain part of the results. After a crash the attempt restarts from current
  database state. Progress resets on a new attempt.
* When a source limits requests, the attempt waits at most 10 minutes in total. Then
  it goes on without that source and counts the users it could not check as
  `unchecked`. The attempt only fails when the limits leave no source during setup.
  The nightly task stores the first unchecked user, and the next nightly task starts
  there. A failed task keeps the earlier starting point.
