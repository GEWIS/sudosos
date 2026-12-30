# Accounts

An account is a person, organ or system with a balance, of one of the types in [Core Concepts](/general/core-concepts).

## What it is

| State | Sign in | Buy | Pay in |
|---|---|---|---|
| Active | Yes | Yes | Yes |
| Inactive | Yes, except local admins | No | Only the exact debt, and nothing while a payout request waits |
| Deleted | No | No | No |

Accounts are never removed from the database, so old purchases keep their buyer. When in doubt, make an account inactive and do not delete it.

## Rules

### Email addresses of local accounts

Local users and local admins sign in with their email address. These rules do not hold for members, who sign in through GEWIS.

- Two open (non-deleted) local accounts cannot share an address. Capitals make no difference.
- Users who change their own address give their current password, if they have one.
- A change cancels open password reset links, and the old address gets an email about it.

### Becoming inactive or active

- The nightly job makes local accounts inactive after their expiry date. They get an email up to 30 days before.
- A GEWIS Web sign-in or the nightly sync makes a current member active.
- An account is inactive while a [payout request](/topics/payout-requests) waits, and nothing makes it active before that is handled.

### Deleting

- The balance must be exactly zero. A [write-off](/topics/write-offs) clears a debt and deletes the account in one step.
- Open payments are cancelled first, as described under [deposits](/topics/deposits). Waiting payout requests are cancelled too.
- The NFC card is unlinked, so someone else can use it.
- The [API key](/topics/api-keys) of an integration is revoked.
- When a membership has ended, the nightly sync deletes the account if its balance is zero. Otherwise it makes the account inactive and emails the member. It does neither while the `allowGewisSyncDelete` server setting is off.

### Reopening

An administrator can reopen a deleted account.

- It comes back inactive and cannot go into debt. A current member becomes active as described above. An administrator has to activate a local user, and extend an expiry date that has passed.
- Its roles and ways to sign in work again, except the NFC card and the LDAP sign-in of an account that the LDAP sync deleted. Check the roles.
- Its open payment requests are cancelled.
- A write-off stays, so the old debt does not come back.
- An organ that the LDAP sync deleted comes back without members, and the sync no longer updates it.
- An integration comes back without its API key.
- The account of a point of sale cannot be reopened. Neither can a local account whose email address is now used by another one.

## Why it works this way

- **Inactive people can sign in:** alumni can still see their history, pay a debt or ask for their money. Local admins cannot, because their account can manage everything.
- **Reopening cancels payment requests:** an account only closes at zero, so an old request asks for money that nobody owes any more.
- **Email rules for local accounts only:** their address gives access to the account.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Account types and notes for developers | `entity/user/user.ts` |
| Changing, deleting and reopening | `service/user-service.ts` |
| Expiry | `service/user-expiry-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
