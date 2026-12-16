# Admin access behind Keycloak

**Status:** proposal, not scheduled. Until this is picked up, the backoffice signs in with GEWISWeb SSO or LDAP, like the wallet's members.

## Goal

Make admin power in SudoSOS depend on a Keycloak sign-in, the way other GEWIS admin apps work. A wallet session, a POS session or a leaked wallet token should never be able to do anything admin. Keycloak then gives us, for free:

- two-factor sign-in, if ABC enforces it for admin clients;
- one place to switch off someone's admin access;
- a sign-in log.

## How SudoSOS decides today

- RBAC runs per request on the roles **inside the token**: `JsonWebToken.roles` (`backend/src/authentication/json-web-token.ts`), passed to `RoleManager.can()` in about 187 places.
- Every sign-in method (GEWISWeb, LDAP, local, PIN, NFC, key) mints the same kind of token with all of the user's roles.
- The wallet (`/`) and backoffice (`/backoffice`) share one origin, so they share the `jwt_token` in `localStorage`.
- Tokens live for `jwtExpiryDefault` seconds (`backend/src/entity/server-setting.ts`). Sliding refresh re-signs the payload (`token-handler.ts`, see card BE-12).
- Members are linked to their AD account through `LDAPAuthenticator.UUID`, the AD `objectGUID`.

## Proposal

### 1. The sign-in method decides the roles in the token

- **Keycloak sign-in** (`POST /authentication/keycloak`): all of the user's roles, a short lifetime (one to two hours) and a `signInMethod: 'keycloak'` claim.
- **Every other sign-in:** only roles on an explicit allowlist of user-level roles (User, Buyer, AuthorizedBuyer, the POS cashier roles, …). Anything not on the list is left out, so a new admin role is fail-closed until someone deliberately allows it.

None of the ~187 permission checks change. The role filter sits in one place: where tokens are minted.

### 2. The backoffice gets its own origin

For example `admin.sudosos.gewis.nl`. Admin tokens then never sit in the wallet's `localStorage`, so a wallet XSS cannot read them. This reverses the shared-origin choice in `frontend-architecture.md`. The "Go to Wallet" link becomes a plain link, and the wallet signs in on its own.

### 3. Keycloak sign-in flow

1. The backoffice redirects to Keycloak (authorization code flow with PKCE).
2. Keycloak redirects back with a one-time code. The backoffice posts that code to `POST /authentication/keycloak`.
3. The backend exchanges the code as a confidential client (client secret on the server only) and verifies the ID token: issuer, audience, nonce and expiry.
4. The backend reads the AD `objectGUID` from a token claim, finds the `LDAPAuthenticator`, and reuses `findOrCreateGEWISUserAndBind`, so admins keep their existing SudoSOS user.
5. The backend returns an admin token as described in step 1.

Keycloak only proves who someone is. Roles and permissions stay in SudoSOS.

### 4. Optional: a second lock at the edge

ABC's ingress could require a Keycloak session before the admin origin even loads, for example with forward-auth. This protects against an RBAC bug in SudoSOS itself. Whether to do it depends on how the other GEWIS admin apps are set up.

## Constraints

- **The legacy dashboard:** admins use it today through LDAP. Once only Keycloak tokens carry admin roles, it loses its admin power. So switch this on at the cutover to the new backoffice, behind a setting.
- **BE-12, re-deriving claims on refresh:** a refresh must keep `signInMethod` and apply the allowlist again. Otherwise the refresh hands admin roles back to a wallet token.
- **Maintenance mode:** the Keycloak endpoint must be `availableDuringMaintenance`, as LDAP and local sign-in are today (`restriction-middleware.ts`).
- **Fallback when Keycloak is down:** members have no local password, so the fallback is LDAP. Fallback tokens get the full roles only while an off-by-default setting is switched on.
- **POS:** point-of-sale tokens and PIN/NFC sign-ins only need the allowlisted roles. Check the cashier and "buy for others" roles before writing the allowlist.

## Open questions for ABC

1. GEWIS Keycloak loads its users from the same AD as our LDAP sign-in (confirmed). Can the SudoSOS client put `objectGUID` (Keycloak's `LDAP_ID`) into its tokens?
2. How do the other GEWIS admin apps sit behind Keycloak: OIDC inside the app, or forward-auth at the ingress?
3. Do admin clients enforce two-factor sign-in, and can SudoSOS check it through the `acr` claim?
4. Can we get a test realm, or a client in a test realm, for local development and CI?
