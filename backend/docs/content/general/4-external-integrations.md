# External Integrations

SudoSOS is not a closed system. It depends on GEWIS infrastructure for identity and structure, and on Stripe for payments.

**After reading this page, you should know** which system is the source of truth for which data, where the integration code lives, and how to debug typical failures.

## System context

The system-level diagram lives in **[System Architecture](/general/3-system-architecture)**. This page focuses on what each integration does and how to debug it.

## User sync tasks

Cron queues the nightly sync at 01:11 Amsterdam time. An API worker runs
`UserSyncManager` for the enabled sources. The separate LDAP fetch runs every
15 minutes. A manual preview never applies changes or runs that fetch.

Start a preview with `POST /v1/sync/users`. Poll the URL in the 202 response's
`Location` header until the task completes or fails. Results are available for
24 hours. Filter by `outcome` and page with `skip` and `take`.

## GEWISDB (members and membership data)

- **Source of truth**: GEWIS member database.
- **What we sync**: member identity and lifecycle (active/expired), plus fields used by SudoSOS.
- **Where the code lives**: `src/gewis/service/gewisdb-sync-service.ts`
- **How it runs**: through the user sync manager; in development, `src/maintenance.ts` runs the same tasks that are typically cron-triggered.
- **Rate limits**: when GEWISDB answers HTTP 429, the sync waits for the time in `Retry-After` and tries the same member again. Without a usable `Retry-After`, or when waiting takes too long, it sends GEWISDB no more requests in that run. Members it could not check are not changed, and count as skipped unless LDAP also syncs them. The next nightly run asks GEWISDB again and starts with the first member that was not checked. That starting point is stored in the `result` of the nightly task.

**Debugging**
- Check the configured API URL/key.
- Check logs for sync decisions (users created/updated/deactivated).
- `sync.rate_limited` in the logs means that GEWISDB limited the requests and the rest of that run skipped GEWISDB.
- `sync.incomplete` tells how many users were not checked because of that. The `progress` of the task has the same number as `unchecked`, for the nightly sync and for a preview.
- Verify that the synced user type matches the expected use (member vs local user, etc.).

## GEWIS Web (single sign-on)

- **What it does**: members sign in with their GEWIS website account.
- **Flow**: the app sends the member to `https://gewis.nl/user/token/<GEWISWEB_PUBLIC_TOKEN>?nonce=<nonce>`. GEWIS Web returns a token, signed with its private key, to the callback registered for the app. The app posts it with the same nonce to `POST /authentication/gewisweb`.
- **Signature**: the backend verifies the token with the public keys at `GEWISWEB_JWKS_URL`, and accepts only `EdDSA` and `ES512`. It caches the keys for ten minutes. A token with an unknown `kid` triggers an earlier fetch, at most once per 30 seconds, so a key rotation needs no deploy.
- **Checks**: the token must be issued by `https://gewis.nl/` for the audience `GEWISWEB_AUDIENCE`, must not be expired, and must have a `nonce` claim equal to the posted nonce, so a token cannot be replayed for another login. The member number is the `sub` claim.
- **Why the audience is required**: GEWIS Web signs the tokens of all its applications with the same keys. Without the check, another application could sign in to SudoSOS with a token it received. If `GEWISWEB_AUDIENCE` is not set, every GEWIS Web login fails with a `500` and startup logs `config.gewisweb_audience_missing`.
- **Where the code lives**: `src/gewis/gewisweb-token-verifier.ts`
- **Side effects**: a first login creates a `MEMBER` user; a later login updates the user and re-activates it.

**Debugging**
- `401 INVALID_GEWISWEB_TOKEN`: the log line `authentication.gewisweb_login.invalid_token` says which check failed.
- `502 GEWISWEB_UNAVAILABLE`: the keys could not be loaded. Check that the backend can reach `GEWISWEB_JWKS_URL`.

## LDAP/AD (organs, groups, roles)

- **Source of truth**: GEWIS LDAP / Active Directory groups.
- **What we sync**: organ accounts and role assignments based on group membership. A group maps to the custom role with the same name; system default roles are never synced, and deleted users are never assigned. Only the difference with the current assignments is written, in one transaction.
- **Where the code lives**: `src/service/sync/user/ldap-sync-service.ts`
- **How it runs**: enabled via environment config (`ENABLE_LDAP=true`) and run by the sync manager (see `src/maintenance.ts` for development).
- **How often roles sync**: every 15 minutes (`src/cron.ts`), for the AD groups under the base DN in `LDAP_ROLE_FILTER`. The sync overwrites who has the role, so a manual assignment or removal is undone by the next sync. It does not change the permissions of the role. If removing users would leave nobody able to manage roles, the role keeps its current users and `rbac.set_role_users.lockout` is logged as a warning, until the AD groups contain an active role manager again.
- **Which roles are synced**: `RoleResponse.ldapGroup` names the AD group, or is `null` when LDAP or `LDAP_ROLE_FILTER` is not configured. The names must match, ignoring case, so giving a role another name stops its sync.

**Debugging**
- Confirm LDAP connectivity and bind credentials.
- Verify the group-to-role mapping (unexpected permissions are usually a group membership issue).

## Stripe (deposits)

Stripe is used for top-ups. The backend owns the rules around allowed amounts and the effect on the ledger.

- **Source of truth**: Stripe for payment state; SudoSOS for the resulting transfers/balance.
- **Deposit entry point**: `POST /stripe/deposits` (`src/controller/stripe-controller.ts`)
- **Webhook receiver**: `POST /stripe/webhook` (`src/controller/stripe-webhook-controller.ts`)
- **Public key**: `GET /stripe/public`

**Debugging**
- If deposits do not complete: check whether webhook events reach the backend and whether signature verification succeeds.
- If events are ignored: check that Stripe events carry metadata for this service (the backend ignores events not meant for it).
- If a deposit is applied twice: check idempotency/duplicate delivery handling in the Stripe service.

## Mail (notifications and receipts)

`Notifier` queues one delivery per enabled channel. An API worker renders and
sends the message. Check `GET /v1/tasks?type=send-notification` for failed
attempts. A retry can duplicate a message if the worker stopped after SMTP
accepted it and before it recorded success.

- **Where the code lives**: `src/mailer/` and `src/notifications/`
- **Typical triggers**: subscribers after transactions/transfers, and scheduled tasks.

**Debugging**
- Check the configured mail transport.
- Check whether the event that should trigger mail actually occurred (e.g. a transaction persisted).
- Check notification preferences if a user is not receiving mail.

## Configuration

Do not embed secrets in documentation. Configuration is done via environment variables; use `.env.example` as the canonical list and document behaviour (not values).

## Next pages

- **[Understanding the Codebase](/general/5-understanding-codebase)**
