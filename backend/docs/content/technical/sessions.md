# Sessions

A session starts when someone signs in. They get a token (JWT) that the app sends with every request.

## What it is

A token is a snapshot of the moment it was made. It holds the user, their roles and organs, whether they accepted the terms of service, and whether they may work during maintenance.

A token from a sign-in at a till also holds that point of sale. It only opens the endpoints that a buyer needs there, and is called a **lesser token**.

## Rules

### Refreshing

- A token is valid for one hour by default. The token of a till is valid for two weeks.
- When half an hour or less is left, the next request gets a new token in the `Set-Authorization` header.
- `GET /authentication/refresh-token` gives a new token at any time. A till should call it, because it may not send a request in its last half hour.
- The new token is valid for as long as the old one was.
- A refresh reads the user, roles and organs from the database again.
- Tokens hold roles, not permissions. A client that shows or hides things by permission has to ask for them again, because the header holds only the token.

### Refusing a token

- Tokens of deleted users and inactive local admins are refused.
- [Unpairing a till](/topics/points-of-sale) refuses the token of that till and of everyone signed in at it.
- There is no way to sign out on the server. A new password, or making another kind of user inactive, does not stop tokens that already exist.

### Terms of service

- On routes with a login, someone who has not accepted the current terms can only read and accept them, see their balance, refresh their token, turn maintenance mode off (with the `Maintenance` update permission), and use their own [payout requests](/topics/payout-requests) except downloading payout PDFs.
- After accepting, the client has to refresh the token, because the old one still says that they did not accept.

### Maintenance

- During maintenance, endpoints answer `503` unless the token says that the user may continue.
- Some always answer: signing in with a local password or a GEWIS LDAP account, turning maintenance off, the health checks, the current terms and service message, the list of ways to sign in and the public Stripe key.
- Other endpoints without a login, such as payment links, are closed for everyone. So is the one that Stripe reports to. Stripe sends those reports again later.

## Why it works this way

- **Role names are looked up for every request:** a deleted role stops at once, and a new role with the same name does not get the old users.
- **A refresh keeps the till version:** a refresh at the same moment as an unpairing could otherwise survive it.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Making tokens | `service/authentication-service.ts` |
| Checking and refreshing | `middleware/token-middleware.ts` |
| Terms, maintenance and lesser tokens | `middleware/restriction-middleware.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
