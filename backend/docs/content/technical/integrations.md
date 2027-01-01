# Integrations

SudoSOS depends on other systems for members, groups, payments and email.

## What it is

| System | Decides | SudoSOS decides |
|---|---|---|
| GEWISDB | Who is a member, and until when | The balance and history of the member |
| GEWIS Web | Who is signing in | What they may do |
| LDAP and AD | Organs, their members, and roles with an AD group | The permissions in a role |
| Stripe | Whether a payment succeeded | Which payments are allowed, and the balance |

## Rules

### GEWISDB

- The [nightly sync](/technical/background-tasks) updates members who already have an account. It never creates one.
- When GEWISDB reports that it is unhealthy or paused, the whole sync fails, also for LDAP.

When something is wrong:

- Check the URL and API key in the configuration.
- `sync.rate_limited` in the logs means that GEWISDB limited the requests.
- `sync.incomplete` shows how many users were not checked.

### GEWIS Web

- The app sends the member to GEWIS Web with a random value, the nonce. GEWIS Web sends back a signed token with the same nonce. The backend checks both.
- The nonce ties a token to one sign-in, but the backend does not remember used tokens. A stolen token works until it expires.
- The first sign-in creates the account. Later ones update it and make it active.

### LDAP and AD

- Every 15 minutes, SudoSOS fetches organs, their members and roles. New organs get an account.
- For members, LDAP sync only removes the LDAP sign-in when they leave LDAP; their names and lifecycle come from GEWISDB. For organ and integration accounts, the nightly sync updates names and closes accounts that are gone from LDAP.
- An AD group fills the custom role with the same name, whatever the capitals. See [Roles](/topics/roles).
- It only runs with `ENABLE_LDAP=true`. Organs also need `LDAP_SHARED_ACCOUNT_FILTER`, and roles need `LDAP_ROLE_FILTER`.

When something is wrong:

- Check the connection and the account that SudoSOS uses.
- An unexpected permission usually comes from an AD group.
- `rbac.set_role_users.lockout` in the logs means that a sync would have left nobody to manage roles. It then added people to that role, but removed nobody.

### Stripe

- Stripe handles [deposits](/topics/deposits), [payment requests](/topics/payment-requests) and [terminal payments](/topics/terminal-payments).
- Stripe reports every step to `POST /stripe/webhook`. The backend checks the signature and ignores events that belong to another service.

When a payment does not arrive:

- Check in Stripe whether its reports reach the backend.
- Look in the audit log for entries that end in `settle_failed` or `settle_refused`.

### Email

- Every email is a [background task](/technical/background-tasks). Look for failed tasks first.
- Users can turn off some emails. Check their preferences.

### Configuration

Environment variables set how SudoSOS connects to other systems. `config.ts` is the full list, and `.env.example` has examples. Settings that administrators change while SudoSOS runs, such as maintenance mode, are in the database. `server-settings/setting-defaults.ts` lists those.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| GEWISDB | `gewis/service/gewisdb-sync-service.ts` |
| GEWIS Web | `gewis/controller/gewis-authentication-controller.ts` |
| LDAP | `service/sync/user/ldap-sync-service.ts`, `service/ad-service.ts` |
| Stripe | `service/stripe-service.ts`, `service/stripe-webhook-service.ts` |
| Email | `notifications/`, `mailer/` |

In development, `maintenance.ts` runs most of the scheduled jobs once.
