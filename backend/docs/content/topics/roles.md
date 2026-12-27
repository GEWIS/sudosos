# Roles

A role is a named set of permissions (see [Core Concepts](/general/1-core-concepts)), and a user can do what any of their roles allows.

## What it is

A user gets roles in four ways:

| Source | Changed by |
|---|---|
| Given to the user | Someone who may manage roles |
| AD group with the same name as the role | The LDAP sync, every 15 minutes |
| Type of the account | The code |
| Member of an organ, which gives `Seller` | The LDAP sync, which reads the members from AD |

**System default roles** follow from the last two. They are defined in the code, and nobody can give, take or edit them. All other roles are **custom roles**.

Three permission names look alike:

| Name | Guards |
|---|---|
| `Role` | The roles themselves: creating, renaming, deleting |
| `Permission` | The permissions in a role |
| `Roles` | Which roles a user has |

## Rules

### Changing roles

- Nobody can give a role or permission that they do not have themselves. Creating accounts is the exception: the type of a new account can bring roles with it. Only give that permission to people who may do everything.
- Someone must always be left with a custom role that can manage roles. Deleting a role, removing a permission from it or taking it from a user is refused if nobody would be left. Deleted users and inactive local admins do not count; other inactive users and active local admins do. The system default `Super admin` role does not count. Deleting the last person with such a role is not checked.
- Role names are trimmed, at most 255 characters, and unique ignoring capitals. They cannot match a system default role or start with `api-key:`.
- A role can only hold permissions that the backend knows.
- For a role with an AD group, the sync decides who has it. It undoes changes made by hand. Renaming the role stops its sync.

### When a change works

| Change | Works |
|---|---|
| Permissions in a role | At the next request |
| Renaming or deleting a role | At the next request |
| Giving a role to someone, or taking it away | When their token is refreshed |
| The same for a cashier role | At once, for selling at a staffed point of sale |
| The permission to work during maintenance | When their token is refreshed |

A normal token is refreshed after half an hour of use at the earliest. Signing in again works at once. The token of a till can take up to two weeks. [Sessions](/general/3-system-architecture) explains why.

## Why it works this way

- **You cannot give what you do not have:** otherwise anyone who manages roles could make themselves an administrator.
- **Someone must be left:** otherwise only the local admin accounts could repair the roles.
- **The LDAP sync does not fail on the last role manager:** it keeps the current users of that role and logs a warning, so the other roles still sync.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Default roles | `rbac/default-roles.ts` |
| All permissions that exist | `rbac/permission-vocabulary.ts` |
| Which roles a user has | `rbac/role-manager.ts` |
| Rules for changes | `service/rbac-service.ts` |
| LDAP sync | `service/ad-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
