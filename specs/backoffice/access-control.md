# Slice Spec: `backoffice/access-control`

- **App:** `backoffice` | **Domain:** People & Access | **Wave:** `3` | **Status:** `Draft` (Stage A)
- **Baseline:** `next` (`910e22ad`). Backend citations below are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/rbac-controller.ts` (`/v1/rbac/roles/**`), `controller/user-controller.ts` (`/v1/users/:id/roles/**`, and `/v1/users` for the people list and picker). Read-only context: `rbac/role-manager.ts`, `rbac/default-roles.ts`, `service/rbac-service.ts`, `service/user-service.ts`, `service/sync/user/ldap-sync-service.ts`, `service/ad-service.ts`, `service/authentication-service.ts`, `service/websocket-service.ts`, `middleware/token-middleware.ts`, `entity/rbac/*`, `cron.ts`, `index.ts`.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (RBAC), `3-system-architecture.md` (Authorisation), `4-external-integrations.md` (LDAP/AD roles), module JSDoc in `entity/rbac/permission.ts:21-52` and `controller/rbac-controller.ts:41-47`.
- **Builds on:** the merged `backoffice/shell` ([specs/backoffice/shell.md](./shell.md)): the feature-module contract in `apps/backoffice/src/route-trees.tsx` and `router.tsx`, the sidebar in `layouts/navigation.pure.ts`, and the predicate `canOpenAccessControl` that already exists in `packages/api/src/backoffice-access.ts:36-46` (section 6).
- **Neighbour:** `backoffice/users` ([specs/backoffice/users.md](./users.md) `N3`) shows a person's roles read-only and links "Manage in Access control" to `/access-control` (`apps/backoffice/src/features/users/components/UserAccessTab.tsx:692-695`).
- **Client prerequisites (separate `packages/api` PR):** the exact `can()` (`packages/api/src/rbac.ts:22-56` still treats `*` and a missing relation or attribute as matches, unlike `RoleManager.can`), and the rotation fix in N10.
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, a fresh-context Nuance Auditor pass (`docs/nuance-auditor-prompt.md`) on 2026-12-18, and a fresh-context re-audit on 2026-12-20 after the backend moved (`BE-12`, `BE-11`, `BE-users-query-swagger`, `BE-rbac-role-users-permission` and others shipped). Every citation below was re-checked against `910e22ad`.

> Quarantine: written from backend code, backend docs, `specs/`, `docs/` and v2 code under `apps/` and `packages/` only. Nothing under legacy `frontend/` was opened.

## 0. Intent and approach

Access control is where a handful of admins decide who may do what in SudoSOS. The page answers three questions:

1. **Which roles exist, and which can I change?** Eight system roles, `Seller` included, are defined in code (`rbac/default-roles.ts:58-306`). They are re-synced when the cron process starts (`cron.ts:97`; also `maintenance.ts:96` and the dev seed), not by the API server. Their name and permissions are read-only through the API (400 `SYSTEM_DEFAULT_ROLE`, `controller/rbac-controller.ts:267-270`, `:305-308`, `:344-347`, `:402-405`), but people can still be assigned to them by hand. Custom roles exist only because someone created them with `POST /rbac/roles` (or through `BE-rbac-default-adoption`). The LDAP sync never creates a role; it logs `role_missing_locally` (`service/sync/user/ldap-sync-service.ts:176-179`).
2. **What does a role allow?** Each permission is a tuple `action:relation:resource:attributes` (`entity/rbac/permission.ts:21-52`). The page shows it in admin words: "Create · Everyone's · Invoice · All fields".
3. **Who has a role?** A person gets a role in four ways (section 3). The page lists and edits the people who have it directly, and says which other ways exist.

**Production reality.** Admins are GEWIS members, not `LOCAL_ADMIN` accounts. When `LDAP_ROLE_FILTER` is set, every 15 minutes the sync rewrites the direct assignments of each role whose name equals the `cn` of an AD group matching that filter (`cron.ts:166-170`, `service/sync/user/ldap-sync-service.ts:164-187`, `rbac/role-manager.ts:170-189`). That includes system roles. The page has to be honest about changes the next sync will undo (N1).

**When a change takes effect.** `RoleManager.can` reads `Permission` rows live, by the role names inside the token (`rbac/role-manager.ts:105-114`). Since `BE-12` (PR #372) the sliding refresh re-derives the token's roles, organs, `overrideMaintenance` and ToS status from the database (`index.ts:189-211`). It runs on the first request in the second half of the token's life, which is after 30 minutes with the default `jwtExpiryDefault` of 3600 s (`middleware/token-middleware.ts:150-180`, `server-settings/setting-defaults.ts:32`, read once at start-up, `index.ts:154`). That request is already checked with the new roles. So, on the server:

| Change | Takes effect for the people affected | Evidence |
|---|---|---|
| Add or remove a permission | At once, for every token that names the role | `rbac/role-manager.ts:105-114` |
| Rename a role | Holders lose it at once and get it back within 30 minutes (next sliding refresh), or at once on a reload or sign-in | `rbac/role-manager.ts:105-114`; `index.ts:189-211`; `middleware/token-middleware.ts:150-180` |
| Delete a role | At once and for good: permissions and assignments cascade | `entity/rbac/permission.ts:62`; `entity/rbac/assigned-role.ts:83` |
| Assign a person | Within 30 minutes, or at once on a reload or sign-in (`GET /authentication/refreshToken` re-derives too) | `index.ts:189-211`; `controller/authentication-secure-controller.ts:135-175`; `service/authentication-service.ts:707-715` |
| Remove a person | Within 30 minutes, or at once on a reload or sign-in | same |

Two gaps remain:

- **WebSocket rooms** are checked only when the client joins, so an open subscription outlives any change (`service/websocket-service.ts:387-392`, `:467`, `BE-rbac-ws-stale-rooms`).
- **Screens lag the server (N10).** A session's permission list comes only from sign-in and explicit refresh (`AuthenticationResponse.rolesWithPermissions`, `service/authentication-service.ts:277-280`; `packages/api/src/session-state.ts:127-136`). The sliding refresh rotates the JWT but sends no permissions. Worse, the client drops a rotated token whose roles or organs changed (`shouldApplyRotatedToken` requires `hasSameSessionClaims`, `packages/api/src/token.ts:120-151`), a rule written while the refresh still re-signed old claims (`docs/frontend-decisions.md:7-8`). With no proactive refresh, an affected person keeps a stale sidebar while the server already answers with the new roles, and is signed out when the old token expires (403 `INVALID_TOKEN`). A reload fixes both, because boot runs `restoreSession` (`apps/backoffice/src/main.tsx`, `packages/api/src/restore-session.ts`).

Every change tells the admin which timing applies (section 4c).

**Capability first.** Each control appears only when the session's exact permissions allow its endpoint (`useSession().can`, after the exact-match fix). `GET /rbac/roles` answers 200 to anyone signed in (`controller/rbac-controller.ts:67-81`), so a successful read never decides what is shown.

## 1. User Stories (Parity Checklist)

- [ ] An admin sees every role and can tell system roles from custom ones (`S1: an admin sees every role and tells system roles from custom ones`).
- [ ] An admin reads what a system role allows and finds nothing in it to change (`S2: an admin reads a system role but cannot change its permissions`).
- [ ] An admin creates a custom role; a taken name is refused (`S3: an admin creates a custom role and a taken name is refused`).
- [ ] An admin gives a custom role a permission and takes it away; holders feel it at once; a duplicate is refused (`S4: a permission given to a custom role works at once for its holders`, `S5: a permission the role already has is refused`).
- [ ] An admin assigns a member to a role and removes them again (`S6: an admin assigns a member to a custom role and removes them`).
- [ ] The newly assigned member gets the access without signing in again, and the page says when (`S7: a new assignment reaches the member without a new sign-in`).
- [ ] An admin renames or deletes a custom role and is told what holders lose and for how long (`S8: renaming a custom role takes it away from holders until their session catches up`, `S9: deleting a custom role removes it from everyone who had it`).
- [ ] A GEWIS member with a custom admin role (not `Super admin`) can manage roles (`S10: a member with a custom admin role manages roles`).
- [ ] A committee member who can use the back office, but not access control, finds no entry and gets "page not found" at its address (`S11: a committee member cannot open access control`).
- [ ] An admin is warned before any change that takes away their own access (`S12: an admin is warned before taking away their own access`, N4).
- [ ] Giving someone a role that can manage roles warns that it gives full control (`S16: assigning a role that manages roles warns that it gives full control`, N7).
- [ ] A role managed by the LDAP sync does not take manual assignments (`S15: a role managed by the LDAP sync does not take manual assignments`, N1).
- [ ] The pages keep their shape while loading, and a failed change keeps what was entered (`S13: the role pages keep their size while loading`, `S14: a failed change keeps the form and says what happened`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`all`), full token. Routes `/backoffice/access-control` and `/backoffice/access-control/roles/$roleId`, registered on the shell's `trees.authenticated` (section 6). Both controllers mount after `TokenMiddleware`. | `index.ts:189-211`, `:316`, `:322`; `apps/backoffice/src/route-trees.tsx` |
| **RBAC permissions** | Read roles: none (`policy: async () => true`). Create, rename, delete role: `create`/`update`/`delete:all:Role:*`. Add or remove a permission: `create`/`delete:all:Permission:*`. Assign or remove a person: `create`/`delete:<relation>:Roles:*`. The relation is `organ` when the target is an organ in the actor's token, `own` when it is the actor, else `all`; `all` always satisfies it. People list and picker: `get:all:User` with `id`, `firstName`, `lastName` (`email` is blanked without `get:all:User:email`). Note `Role` (definitions) vs `Roles` (assignments). Only `Super admin` holds the `Role`, `Permission` and `Roles` *write* grants by default (every `User` holds `get:own:Roles:*`); production admins get them through custom roles. `get:all:User:*` is also held by `Seller`, which every member of a non-deleted organ has, so it never gates the page. Entry is `canOpenAccessControl`, which is exactly the union of the write grants above. | `controller/rbac-controller.ts:65-118`; `controller/user-controller.ts:141-145`, `:306-327`, `:475-485`, `:546-548`; `rbac/role-manager.ts:98-103`, `:136`; `rbac/default-roles.ts:74-76`, `:210-268`, `:302-304`; `packages/api/src/backoffice-access.ts:36-46` |
| **Power of the grants** | `create:all:Roles` is as strong as `Super admin`: it can assign any role, `Super admin` included, to anyone, the actor included. `create:all:Permission` adds any grant to any custom role, effective at once for everyone holding it. The UI says so (S16, N7). | `controller/user-controller.ts:313-318`, `:2091-2108`; `rbac/role-manager.ts:105-114` |
| **Allowed `UserType`s** | Whoever holds the grants: `LOCAL_ADMIN` through `Super admin`, and `MEMBER` (or `LOCAL_USER`) through an assigned role. Never lesser (POS) tokens: no route here has `lesser: true` (403 `LESSER_TOKEN_FORBIDDEN`); the shell refuses them first (`isBackofficeSession`). | `middleware/restriction-middleware.ts:105-115`; `rbac/default-roles.ts:210-211` |
| **`active: false` behavior** | Inactive `MEMBER` and `LOCAL_USER` actors keep access. An inactive `LOCAL_ADMIN` is refused on every request (403 `INVALID_TOKEN`) and at sign-in (`BE-expired-admin`). Inactive targets can be assigned; the people list and picker mark them. | `middleware/token-middleware.ts:102-107`; `index.ts:194`; `controller/user-controller.ts:2091-2108` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked by the shell's `/backoffice/tos` gate; every route keeps the default `acceptedTOS` restriction (403 `TOS_NOT_ACCEPTED`). | `middleware/restriction-middleware.ts:127-135`; `apps/backoffice/src/layouts/route-access.pure.ts` |
| **`deleted: true` behavior** | Deleted actors cannot sign in, and an open session gets 403 `INVALID_TOKEN` on its next request. Deleted targets: `GET`, `POST` and `DELETE /users/:id/roles` all accept them, and so does the LDAP sync. Soft-deleting a user keeps their assignments (`UserService.closeUser`). `GET /users` leaves deleted users out by default. The picker never offers them. | `middleware/token-middleware.ts:139-144`; `controller/user-controller.ts:1871-1883`, `:2059-2108`; `service/user-service.ts:275-290`, `:517-544`; `service/ad-service.ts:110-119` |
| **Maintenance mode (`503`)** | Blocked unless the token has `overrideMaintenance` (503 `MAINTENANCE_MODE`). The shell owns the banner. Without the grant the policy answers 403 first, because policies run before restrictions. | `middleware/restriction-middleware.ts:85-92`; `controller/base-controller.ts:84-93`; `rbac/default-roles.ts:213-216` |
| **Client-enforced-only rules** | (1) Resource, action and relation are free strings server-side until `BE-rbac-vocabulary` validates them; only `attributes` must be non-empty. The UI offers only the vocabulary's values (N2). (2) A role name is trimmed and at most 255 characters; attributes serialise to at most 255 characters. The backend checks neither, and production MariaDB answers 500 beyond 255 (`varchar(255)`), while SQLite in `pnpm verify` accepts it. (3) The picker excludes deleted users. (4) The self-lockout confirm (N4). (5) No manual assignment to roles the LDAP sync manages (N1). (6) A pending assign or remove cannot be sent twice (`BE-rbac-assign-error-handling`). (7) A duplicate role name is caught before sending, because the server's answer has no code (D6). | `controller/request/validators/rbac-request-spec.ts:40-65`; `controller/request/validators/string-spec.ts`; `migrations/1743601882766-initial-database.ts:87`, `:101` |

## 3. How a person gets a role

`RoleManager.getRoles` unions four sources, at sign-in and at every sliding refresh (`rbac/role-manager.ts:148-162`, `index.ts:197-200`). The page edits only the first.

| Source | Stored in | Who changes it | Shown in this slice |
|---|---|---|---|
| **Given directly** | `AssignedRole(userId, roleId)` | This page (`POST`/`DELETE /users/:id/roles`), the dev seed (`Super admin` for `admin@sudosos.nl`, `cli/dev-seed.ts:65-69`) | People tab of any role, with assign and remove |
| **AD group with the role's name** | The same `AssignedRole` rows, deleted and re-inserted every 15 minutes without a transaction | AD group membership (ABC); the sync matches `ldapRole.cn === role.name` for groups in `LDAP_ROLE_FILTER`, system roles included, and creates accounts for members who have none | Same rows; the API cannot tell them apart (`BE-rbac-ldap-managed`, N1) |
| **Account type** | `RoleUserType(roleId, userType)`, written only by `DefaultRoles.synchronize` | Code only; `UpdateRoleRequest` has just `name` | Line on the role: "Every member account has this role" |
| **Organ membership** | Nothing; `Seller` is added for anyone in a non-deleted organ | Organ membership (LDAP sync; archived organs lose their memberships) | Line on `Seller`: "Everyone in an organ has this role". `RoleResponse` has no flag for it, so the UI recognises `Seller` by its name (`SELLER_ROLE`, `rbac/default-roles.ts:35`). |

Consequences the UI must respect:

- **Renaming a role** breaks its AD link: the sync then logs `role_missing_locally` for the group and stops updating the renamed role (`service/sync/user/ldap-sync-service.ts:176-181`). **Creating** a role named like an AD group in the filter starts the sync for it within 15 minutes and creates accounts for the group's members (`service/ad-service.ts:112`, `:174`).
- **Deleting a role** cascades its permissions and assignments (`entity/rbac/permission.ts:62`, `entity/rbac/assigned-role.ts:83`).
- **Reusing a name.** A new role with a deleted or renamed role's old name hands its permissions to every token that still names the old role, for up to 30 minutes until their next sliding refresh (`BE-rbac-token-role-names`). The UI cannot prevent this; the change notice covers it.
- **A permission's key** is `(roleId, action, relation, entity)`. `attributes` is a column, not part of the key (`entity/rbac/permission.ts:59-79`). The duplicate check compares attributes too, as JSON, so even a reordered list counts as new (`service/rbac-service.ts:52-57`). Posting an existing key with other attributes overwrites the row through `Permission.save` (`service/rbac-service.ts:237-246`). The union of split rows in `asPermissionResponse` (`:80-96`, PR #367) cannot help, because within one role the key allows one row. The UI treats the key as unique and has no "change fields" action (N3, `BE-rbac-permission-key`).
- **Field lists rarely help.** Most policies ask for `['*']` (for example `controller/rbac-controller.ts:73`, `:114`), and a field list never satisfies `*` (`rbac/role-manager.ts:116-127`). The UI offers field lists only where the vocabulary lists named attributes for that resource and action (N2).

## 4. Layout and copy

Backoffice density (`docs/design/DESIGN.md`): desktop first, dense URL-synced tables, keyboard reachable. Each page sits in the shell's `<main>` (`max-w-[90rem]`) and starts with its own `PageHeader` with no subtext under the title, like `features/users`.

### 4a. Roles list (`/backoffice/access-control`)

- **Heading** "Access control". Primary button "New role" when `create:all:Role`.
- **Table** (`DataTable`, every role; the endpoint is unpaginated and small): Name; Kind (`Badge`: "System" / "Custom"); "Who has it": the account types in words for system roles with types ("Every member, local account"), "Everyone in an organ" for `Seller`, "People given it directly" for custom roles. Account-type labels reuse the users slice's type names (`users.types.*`).
- Filter box "Filter roles" synced to `?q=`, filtered client-side. Sorted by name.
- A row opens the role.

### 4b. Role detail (`/backoffice/access-control/roles/$roleId?tab=permissions|people`)

- **Heading** = role name, with the kind badge. For custom roles with the grants: "Rename" and "Delete" (outline), each opening a dialog. A back link "Access control" like the users detail page.
- **Under the heading:** system roles show "System roles come from SudoSOS itself; their permissions cannot be changed here." AD-managed roles show the LDAP notice (N1).
- **Tabs** (`Tabs`, synced to `?tab=`):
  - **Permissions** (default). A table grouped by resource, one row per permission: Action, Scope ("Their own", "Their organs'", "Everyone's"), Fields ("All fields" for `*`, else the attribute names). Custom roles with `create:all:Permission` get "Add permission"; rows get "Remove" with `delete:all:Permission`. An empty custom role shows "This role allows nothing yet." with "Add permission".
  - **People**, for every role, only with the `get:all:User` list grant. The people given the role directly, paged by `?page=`: name, account type, member number (or `E{id}` for non-members), and an "Inactive" badge where it applies. Each name links to `/backoffice/users/$userId` when `canOpenUsers`. "Assign person" (`create:<relation>:Roles`) and row "Remove" (`delete:<relation>:Roles`). Above the table: "Only people given this role directly are listed." plus the account-type or organ line when it applies.
- **Add permission dialog.** Resource and Action as `Select`s from the server's vocabulary (N2, `BE-rbac-vocabulary`). Scope as a `RadioGroup` limited to the relations the vocabulary lists for that pair ("Their own", "Their organs'", "Everyone's"). Fields: "All fields" (default); "Only these fields" appears only when the vocabulary lists named attributes for that pair, offering them as `Checkbox`es. "Add" is disabled while this role already has the key, with "This role already has this permission." (S5).
- **Assign person dialog.** A search box over `GET /users?search=`, which matches name, nickname, email and member number (`7001` or `m7001`, `service/user-service.ts:337-378`). Deleted users are excluded and inactive users are marked. Someone who already has the role shows "Has this role" and cannot be picked. A role that can manage roles adds the full-control confirm (S16).
- **After every change**, a status under the heading names the timing from section 0. It stays until the next change; there is no toast.
- **No access.** A session without `canOpenAccessControl` sees the shell's not-found content on both routes, inside the normal layout, and the slice fires no RBAC request (S11, D8).

### 4c. Proposed EN copy

All keys live under the `access-control` namespace (`features/access-control/locales/{en,nl}.json`).

| Where | Copy |
|---|---|
| Sidebar entry and page heading | "Access control" |
| Kind badges | "System" / "Custom" |
| Who-has-it cells | "Every {types} account" / "Everyone in an organ" / "People given it directly" |
| System role notice | "System roles come from SudoSOS itself; their permissions cannot be changed here." |
| New role dialog | Title "New role". Field "Name". Errors: "Enter a name." / "Use at most 255 characters." / "A role with this name already exists." (checked against the loaded list, ignoring case; a server validation 400 shows the same line). Help: "If an AD group with exactly this name is synced, the sync decides who has this role from then on." Button "Create role". |
| Rename dialog | Title "Rename role". Field "Name", prefilled; "Rename" is disabled until the name changes. Same errors as New role. Warning: "Everyone with this role loses it right away and gets it back within 30 minutes. If this role follows an AD group, renaming it stops that." Button "Rename". |
| Delete dialog | Title "Delete {name}?" Body: "{count} people given this role directly lose it right away, along with its {permissionCount} permissions. This cannot be undone." Buttons "Delete role" / "Cancel". |
| Add permission dialog | Title "Add permission". Fields "Resource", "Action", "Scope" ("Their own" / "Their organs'" / "Everyone's"), "Fields" ("All fields" / "Only these fields"). Duplicate (client check or 400 `DUPLICATE_PERMISSIONS`): "This role already has this permission." Button "Add". |
| Remove permission | Confirm: "Remove {action} · {scope} · {resource} from {role}? Everyone with this role loses it right away." Buttons "Remove" / "Cancel". |
| Status after a permission change | "Done. SudoSOS applies this right away to everyone with this role." |
| Status after assigning | "{name} gets this role within 30 minutes, or right away when they reload SudoSOS." |
| Status after removing a person | "{name} loses this role within 30 minutes. To take access away right now, remove the permission from the role instead." |
| People tab note | "Only people given this role directly are listed." |
| Assign dialog | Title "Assign {role}". Field "Search by name or member number". Already has it: "Has this role". Button "Assign". |
| Full-control confirm (S16) | "{role} can manage roles and permissions. {name} could give themselves any access in SudoSOS. Assign anyway?" Buttons "Assign" / "Cancel". |
| Remove person | Confirm: "Remove {role} from {name}? They lose it within 30 minutes." Buttons "Remove" / "Cancel". |
| Self-lockout, delayed (removing yourself) | "This removes your own access to {what}. You lose it within 30 minutes. Continue?" Buttons "Remove my access" / "Cancel". |
| Self-lockout, immediate (rename, delete, permission removal on a role you hold) | "This removes your own access to {what} right away. You may not be able to undo it. Continue?" Buttons "Remove my access" / "Cancel". |
| LDAP-managed (N1) | "The AD group {name} decides who has this role. The sync replaces changes made here every 15 minutes." |
| Changed concurrently (404 `ROLE_NOT_FOUND` / `PERMISSION_NOT_FOUND`) | "Someone else changed this role. The page now shows the current state." The slice refetches. |
| Load failure | "The roles could not be loaded." Button "Try again". |
| Save failure (any other error) | "That did not save. Check your connection and try again." The dialog keeps what was entered. |

`SYSTEM_DEFAULT_ROLE` is unreachable from the UI. 403 `INSUFFICIENT_PERMISSIONS` after the actor's own change triggers the session refresh in section 6, after which the not-found content shows; `INVALID_TOKEN`, `MAINTENANCE_MODE` and `TOS_NOT_ACCEPTED` belong to the shell. NL follows in Stage B under the same keys.

## 5. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/backoffice/access-control.spec.ts`, named `<ID>: <title>`, driven by an `AccessControlDriver` in `e2e/drivers/` next to `backoffice-driver.ts`. Fixtures go in `backend/cli/scenario/backoffice-access-control.ts` (section 6). Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC (`rbac/role-manager.ts:82`). Accounts with `--test-login` sign in on the wallet's `/login` and open `/backoffice` on the shared origin, as in the shell's S1; the backoffice login itself offers only GEWIS sign-in. `scenario reset` runs the dev seed, so `admin@sudosos.nl` already holds `Super admin` directly (`cli/dev-seed.ts:65-69`).

| Scenario | Story | What the admin sees | Backend proof |
|---|---|---|---|
| **S1: an admin sees every role and tells system roles from custom ones** | Super admin Sam (`arrange-user --type LOCAL_ADMIN --test-login`) has one unassigned custom role "Bar committee" (`access-role --name "Bar committee"`). He opens Access control from the sidebar. | "Access control" sits under People & Access after "Users". All eight system roles are marked "System": seven with the account types they cover (`Super admin`: local admin accounts), and `Seller` with "Everyone in an organ". "Bar committee" is marked "Custom" with "People given it directly". Opening `Super admin` → People lists the seeded admin. | Reads only: `GET /rbac/roles`, then `GET /users?assignedRoleIds=`. |
| **S2: an admin reads a system role but cannot change its permissions** | Sam opens `Point of Sale`. | Its permissions grouped by resource, the system-role notice, and no Rename, Delete, Add permission or Remove. | Reads only. A direct `PATCH` would answer 400 `SYSTEM_DEFAULT_ROLE` (`controller/rbac-controller.ts:267-270`). |
| **S3: an admin creates a custom role and a taken name is refused** | Sam creates "Treasurer", then types "treasurer" in New role. | "Treasurer" opens with "This role allows nothing yet."; the second attempt shows "A role with this name already exists." before sending and keeps the name in the field. | One `POST /rbac/roles` 200, no second request. `inspect-role --name Treasurer` shows no permissions and no people. |
| **S4: a permission given to a custom role works at once for its holders** | Anna (`arrange-user --type MEMBER --test-login`) holds Treasurer (`arrange-custom-role --email anna@… --role-name Treasurer`) and is signed in. Sam adds "Get · Everyone's · Invoice · All fields" to Treasurer, then removes it. Exists because permission edits reach existing sessions without a new sign-in. | The row appears under Invoice with "Done. SudoSOS applies this …", then disappears after the confirm. | `POST …/permissions` 200: Anna's unchanged token gets 200 on `GET /invoices`. `DELETE …/Invoice/get/all` 204: the same token gets 403 `INSUFFICIENT_PERMISSIONS`. `inspect-role` matches after each step. |
| **S5: a permission the role already has is refused** | Treasurer allows "Get · Everyone's · Invoice · All fields". Sam picks the same resource, action and scope again. | "Add" stays disabled with "This role already has this permission." Exists because the backend would overwrite the fields instead of refusing (`BE-rbac-permission-key`). | No `POST`. `inspect-role` still shows `["*"]`. |
| **S6: an admin assigns a member to a custom role and removes them** | Member Anna has member number 7001 (`profile-member --member-id 7001`) and no custom roles. Sam opens Treasurer → People, searches "7001", assigns her, then removes her. | Anna appears with 7001 and the assign status; after removing, the list is empty and the status says she loses it within 30 minutes. | `POST /users/:id/roles` 204, then `DELETE /users/:id/roles/:roleId` 204; `inspect-role` lists Anna, then nobody. |
| **S7: a new assignment reaches the member without a new sign-in** | Treasurer allows "Get · Everyone's · Invoice". Anna is signed in to the wallet when Sam assigns her; she then reloads. Exists because roles live in the token and the UI's permission list comes from the session. | Sam sees the assign status. Anna stays signed in through the reload. | Anna's pre-assign token gets 403 on `GET /invoices` (it is younger than 30 minutes). After the reload her stored token names Treasurer and `GET /invoices` answers 200. No member role grants `get:all:Invoice` (`rbac/default-roles.ts:59-172`). |
| **S8: renaming a custom role takes it away from holders until their session catches up** | Anna holds Treasurer, which allows invoices. Sam renames it to "Treasury". | The rename dialog shows the warning before saving; the heading reads "Treasury" afterwards. | `PATCH /rbac/roles/:id` 200. Anna's old token now gets 403 on `GET /invoices`; after a reload, 200. `inspect-role --name Treasury` keeps the permissions and Anna. |
| **S9: deleting a custom role removes it from everyone who had it** | Treasury has one person and one permission. Sam deletes it. | The dialog says one person and one permission are lost right away. After confirming he lands on the list, without Treasury. | `DELETE /rbac/roles/:id` 204; `inspect-role` finds no role, assignment or permission rows (SQLite enforces the cascades). |
| **S10: a member with a custom admin role manages roles** | Member Bea holds "Admins" (`arrange-custom-role` with `create`/`update`/`delete:all:Role`, `create`/`delete:all:Permission`, `create`/`delete:all:Roles`, `get:all:User`). This role is as strong as `Super admin` (section 2). She creates a role and assigns Anna to it. | The same controls as Sam. Exists because production admins are members with custom roles, not `LOCAL_ADMIN`. | Same proofs as S3 and S6. |
| **S11: a committee member cannot open access control** | Carl (`arrange-user --type MEMBER --test-login`) is in the active organ "BAC" (`arrange-organ-member`), so `Seller` lets him into the back office (`canOpenUsers`) but not into access control. He opens `/backoffice/access-control` and then `/backoffice/access-control/roles/1` directly. | The sidebar shows Users and no Access control. Both addresses show the shell's not-found content ("Back to overview") inside the normal layout. | No `/rbac` request and no `GET /users?assignedRoleIds=`, even though `GET /rbac/roles` would answer 200. |
| **S12: an admin is warned before taking away their own access** (N4) | Bea (Admins, as in S10) opens Admins → People and removes herself, then cancels. Dana is in the organ "BAC" and holds only "Permission keepers" (`arrange-custom-role --permission delete:all:Permission:*`). She removes that role's only permission, cancels once, then confirms. | Bea gets the delayed self-lockout confirm, Dana the immediate one; "Cancel" changes nothing. After Dana confirms, her session refreshes: Access control leaves her sidebar (Users stays, through `Seller`) and the page shows the not-found content. | No request on either cancel. Then `DELETE /rbac/roles/:id/permissions/Permission/delete/all` 204, `GET /authentication/refreshToken` 200, and no further `/rbac` request. |
| **S13: the role pages keep their size while loading** | Sam opens the list and a role while each read is held. | Static text is real, values are placeholders, one "Loading roles" status; nothing moves when the data arrives. | Reads only, held and released by the test. |
| **S14: a failed change keeps the form and says what happened** | Adding a permission fails once with a 500 (route intercept). | The dialog stays open with its choices and the save-failure copy; a second try works. | One 500, one 200. |
| **S15: a role managed by the LDAP sync does not take manual assignments** (N1) | A custom role that the backend marks as AD-managed (after `BE-rbac-ldap-managed`). | The LDAP notice instead of "Assign person" and "Remove". | No assignment request is possible. |
| **S16: assigning a role that manages roles warns that it gives full control** (N7) | Sam assigns Anna to Admins. | The full-control confirm names Admins and Anna; "Cancel" sends nothing; "Assign" assigns her. | First no `POST`; then `POST /users/:id/roles` 204. |

Proof screenshots at 1440 px: the role list, a system role, a custom role's permissions and people, each dialog, both self-lockout confirms, and the not-found content for a committee member.

## 6. API & Data Contract

- **Feature module (`apps/backoffice/src/features/access-control/routes.tsx`)**, discovered by `router.tsx`'s `import.meta.glob('./features/*/routes.tsx')`, shaped like `features/users/routes.tsx`:
  - `export const navItems: readonly BackofficeNavItem[]` with one item: `id: 'access-control'`, `domain: 'people'`, `order: 2` (after Users at 1), `to: '/access-control'`, `labelKey: 'access-control.nav'`, `icon: KeyRound` (`lucide-react`), `isAllowed: ({ can }) => canOpenAccessControl(can)`.
  - `export function registerRoutes(trees: BackofficeRouteTrees)` returning `{ authenticated: [rolesList, roleDetail] } as const satisfies BackofficeFeatureRoutes`: `path: '/access-control'` with `validateSearch` for `q`, and `path: '/access-control/roles/$roleId'` with `validateSearch` for `tab` and `page`. The shell's `trees.authenticated` guard already handles signed-out, pre-ToS and non-backoffice sessions.
  - `export type AccessControlRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>`, used with `createFeatureRouteApi`.
  - Locales in `features/access-control/locales/{en,nl}.json`; `collectFeatureLocales` scopes them under `access-control` (`packages/i18n/src/index.ts:61-76`).
  - Users' "Manage in Access control" link (`to="/access-control"`) resolves once this route exists; no change in `features/users`.
- **Direct-URL gate (D8).** The shell renders the outlet only when the session is hydrated and `canOpenBackoffice` holds (`layouts/BackofficeLayout.tsx:58-77`). It has no per-route forbidden state, so both views check `canOpenAccessControl(can)` first and, when it fails, render the shell's not-found content and enable no query. Stage B extracts the in-layout branch of `layouts/BackofficeNotFound.tsx:66-79` into an exported `BackofficeNotFoundContent` that `BackofficeNotFound` keeps using, so other slices reuse one state instead of copying it. A `beforeLoad` guard is not used: it runs before permissions are hydrated.
- **Domain wrapper (`packages/api/src/domains/rbac.ts`, new, exported from `@sudosos/api` like `domains/users.ts`):**
  - Reads: `useRoles()` (`getAllRolesOptions`), `useRole(id)` (`getSingleRoleOptions`), `useRbacVocabulary()` (N2; the read-only endpoint from `BE-rbac-vocabulary`, through its generated options), `useRolePeople(roleId, page)` and `usePersonSearch(q)`. Every read takes an `enabled` flag, set from `canOpenAccessControl` (and `canOpenUsers`-style list grants for people).
  - `useRolePeople` reads `GET /users?assignedRoleIds=<id>&take&skip` through the generated `getAllUsersOptions`; `assignedRoleIds`, `take` and `skip` are documented and generated since `BE-users-query-swagger` (`controller/user-controller.ts:507-526`). It filters and counts the same set, ordered `id DESC` (`service/user-service.ts:118-136`, `:294`, `:320-335`, `:396-401`). `GET /rbac/roles/:id/users` is not used: its count includes deleted and POS users that its records drop, it has no order, and its Swagger has no paging (`BE-rbac-role-users-list`).
  - Mutations, none retried, each sent once (the button is busy while pending):
    - `useCreateRole` and `useRenameRole` invalidate the roles list and that role.
    - `useDeleteRole` invalidates the roles list and removes the role's detail and people queries.
    - `useAddPermissions` and `useRemovePermission` invalidate the role. When the session holds the role, they then call `refreshSessionClaims` (`packages/api/src/domains/profile.ts:104-115`) so the actor's own `can()`, sidebar and gate follow the server at once.
    - `useAssignRole` and `useUnassignRole` invalidate the role's people and `userRolesOptions(userId)` (`packages/api/src/domains/users.ts:105-114`), which the users slice reads. When the target is the actor, they also call `refreshSessionClaims`.
  - Errors map by `ApiError.details.code` (`packages/api/src/http.ts:9-38`): `DUPLICATE_PERMISSIONS`, `ROLE_NOT_FOUND`, `PERMISSION_NOT_FOUND` and `USER_NOT_FOUND` to the copy in section 4c. Validation 400s still arrive as `{ valid: false, errors: string[] }` with no code (`middleware/request-validator-middleware.ts:82-85`, `middleware/async-validator-middleware.ts:97`, `BE-rbac-error-shapes`); the duplicate-name case is detected client-side first (D6).
  - Not money data: default `staleTime`. A domain contract test lists each mutation's invalidated keys.
- **Pure logic (`features/access-control/hooks/*.pure.ts`), unit-tested:**
  - `permission-rows.pure.ts`: `PermissionResponse[]` → grouped rows; the duplicate test by `(action, relation, entity)`.
  - `vocabulary.pure.ts`: the vocabulary response → resource and action options, allowed scopes, and field choices per pair.
  - `self-lockout.pure.ts`: does this change remove a grant the session holds through this role, and is the effect immediate or delayed?
  - `role-power.pure.ts`: does a role hold any `Role`, `Permission` or `Roles` write grant (S16)?
  - `who-has-it.pure.ts`: user types, or the `Seller` name → copy key.
  - `search.pure.ts`: parse and serialise `q`, `tab` and `page`, like `features/users/hooks/users.pure.ts`.
- **Form schemas (zod):** role name `z.string().trim().min(1).max(255)`; permission `{ entity, action, relation: z.enum(['own','organ','all']), attributes: z.array(z.string().min(1)).min(1) }` refined so `JSON.stringify(attributes).length <= 255`; assign `{ userId: z.number().int().positive() }`, so the client never sends `{}` (`BE-rbac-request-validation`).
- **Client state:** `?q=`, `?tab=` and `?page=` search params only.
- **`@sudosos/ui` primitives:** existing `DataTable`, `Tabs`, `Dialog`, `Select`, `RadioGroup`, `Checkbox`, `Badge`, `EmptyState`, `Skeleton`, `PageHeader`, `Alert`. New: a `Combobox` (search-as-you-type picker) for "Assign person", in a small prep PR with Storybook and a11y tests; no backoffice slice has a picker yet.
- **Scenario CLI (`backend/cli/scenario/backoffice-access-control.ts`, on `next` as the one backend exception in `apps/AGENTS.md:8`; every `backend/src/` fix in section 8 is a PR to `develop`; auto-registered by `cli/scenario.ts:43-50`, guarded by `requireTest()` like `backoffice-shell.ts:41-45`):**
  - Reuse `arrange-custom-role --email --role-name [--permission action:relation:entity:attrs]…` (`backoffice-shell.ts:154-215`) for every role someone holds, `arrange-organ-member` for committee members, `arrange-user` and `profile-member` for accounts.
  - New `access-role --name <n> [--permission action:relation:entity:attrs]…`: a role with nobody assigned (S1, S3), through `RBACService`, with the same permission format as `arrange-custom-role`.
  - New `inspect-role --name <n>`: JSON with the permissions and assigned user ids, or `null`.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-18), and a fresh-context re-audit after the backend moved (2026-12-20); findings folded in.
- [x] All `N*` questions answered (maintainer, 2026-12-18 and 2026-12-20); merged on `next` with this spec.
- [ ] Doc-only nuance backported: section 0's timing table and section 3 to `backend/docs/content/general/1-core-concepts.md` (RBAC), the 15-minute role sync to `4-external-integrations.md`, and the post-`BE-12` refresh behaviour to `3-system-architecture.md:160`, `docs/backend-nuance-audit.md:16` and `docs/frontend-decisions.md:7-8` (the last with the N10 client change).
- [ ] `e2e/specs/backoffice/access-control.spec.ts` covers S1-S16 with ARIA handles, under `NODE_ENV=test`.
- [ ] Unit tests cover every `*.pure.ts`, and the domain contract test covers every mutation.
- [ ] `Combobox` and every data view have Storybook stories per state, with the same-size test.
- [ ] `pnpm check`, `pnpm build:apps` and `pnpm verify backoffice/access-control` pass, with proof in `e2e/proof/access-control/`.
- [ ] Board card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

Already shipped and relied on here: `BE-12` (PR #372), `BE-users-query-swagger` (PR #361), `BE-rbac-role-users-permission` and `BE-expired-admin` (PR #369), `BE-rbac-split-attributes` and `BE-deleted-organ-membership` (PR #367), `BE-11` (PRs #381, #399-#402).

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-rbac-assign-error-handling` | Blocker | `addUserRole` and `deleteUserRole` have no `try`/`catch` (`controller/user-controller.ts:2059-2108`). The route pushes the async handler straight into Express 4.22.3 (`controller/base-controller.ts:93`, `backend/package.json:58`), which does not catch rejected promises, and `src/` has no `unhandledRejection` handler or error middleware. A double "Assign" can race the find-then-insert (`service/user-service.ts:732-739`): the second insert hits the primary key, the rejection goes unhandled, and Node 24 then stops the process by default. | Catch and answer `{ code, message }` (or treat the duplicate as success); make the insert idempotent. |
| `BE-rbac-ldap-managed` | Blocker for S6 and S15 (N1) | The sync rewrites the assignments of every role whose name equals a filtered AD group `cn` (`service/sync/user/ldap-sync-service.ts:173-186`, `rbac/role-manager.ts:170-189`), but no response says which roles those are (`controller/response/rbac/role-response.ts:31-39`). Manual changes to them vanish within 15 minutes. | Expose `ldapGroup` (or `ldapManaged`) on `RoleResponse`, recorded by the sync. |
| `BE-rbac-vocabulary` | Blocker for S4, S5 and S14 (N2) | No endpoint lists the resources and actions `RoleManager.can` is ever asked about; they live in about 190 policy calls (`controller/**`). `CreatePermissionsRequest` accepts any entity, action and relation string (`controller/request/validators/rbac-request-spec.ts:54-56`), so typos are stored and never match. A client-derived list would drift from the policies. | A registry of every checked `(entity, action)` pair with the relations it is checked for and any named attributes it asks for, exposed read-only (for example `GET /rbac/vocabulary`) and used to reject other pairs, relations and attributes in `POST /rbac/roles/:id/permissions` with a code. Regenerate `@sudosos/api`. |
| `BE-rbac-role-users-list` | Hardening | `GET /rbac/roles/:id/users` pages `AssignedRole` rows without an order, then loads users through `UserService.getUsers`, which drops deleted and `POINT_OF_SALE` users while the count includes them (`service/rbac-service.ts:184-193`, `service/user-service.ts:275-290`). Its JSDoc lists no paging, so the client has `query?: never` (`controller/rbac-controller.ts:176-186`). This slice uses `GET /users?assignedRoleIds=` instead. | Order, count the returned set, document paging; or deprecate in favour of `GET /users?assignedRoleIds=`. |
| `BE-rbac-request-validation` | Hardening | `POST /users/:id/roles` has no runtime body model (`controller/user-controller.ts:313-318`; `AddRoleRequest` is a typedef only, `controller/request/user-request.ts:96-102`); with `invalidWhereValuesBehavior.undefined: 'ignore'` (`database/database.ts:183`) a `{}` body assigns an arbitrary role and answers 204 (`controller/user-controller.ts:2094-2107`). Deleted users can be assigned. Role names are not trimmed and have no length check (`controller/request/validators/rbac-request-spec.ts:40-51`); renaming to the same name answers 400. Name and attributes overflow `varchar(255)` with a 500 in production only (`migrations/1743601882766-initial-database.ts:87`, `:101`). | Body spec requiring an existing `roleId`; reject deleted users; trim and cap names; allow an unchanged name; cap attribute length. Unknown resources, actions and relations belong to `BE-rbac-vocabulary`. |
| `BE-rbac-error-shapes` | Hardening | Validation 400s are `{ valid, errors }` with no code (`middleware/request-validator-middleware.ts:82-85`, `middleware/async-validator-middleware.ts:97`), so a duplicate role name can only be matched by English text. Swagger types the 400 of `updateRole` and `addPermissions` as `RbacErrorResponse` (`controller/rbac-controller.ts:249`, `:327`), which is wrong for name and attribute validation, so the generated `UpdateRoleErrors` and `AddPermissionsErrors` mistype one case each. | A `DUPLICATE_ROLE_NAME` code; correct the documented 400 types; regenerate. |
| `BE-rbac-permission-key` | Hardening (N3) | The duplicate check compares attributes as JSON (`service/rbac-service.ts:52-57`, `controller/rbac-controller.ts:331-368`), but the primary key excludes them (`entity/rbac/permission.ts:59-79`). An existing key with other or reordered attributes is overwritten by `Permission.save` (`service/rbac-service.ts:237-246`). | Treat `(action, relation, entity)` as the duplicate key; add an explicit attributes update if needed. |
| `BE-rbac-assign-escalation` | Hardening (N7) | Anyone with `create:all:Roles` can assign any role, `Super admin` included, to anyone, themselves included (`controller/user-controller.ts:2091-2108`). | Refuse to assign a role that holds grants the actor lacks, or document `Roles` as all-powerful. |
| `BE-rbac-self-lockout` | Hardening (N4) | Nothing stops an admin removing the last custom grant that lets anyone manage roles. `Super admin` survives, because system roles cannot be edited (`controller/rbac-controller.ts:267`, `:305`, `:344`, `:402`). | Refuse such a change, or name `Super admin` as the documented recovery path. |
| `BE-rbac-token-role-names` | Hardening | Tokens carry role names and `can()` matches by name (`service/authentication-service.ts:225`, `rbac/role-manager.ts:105-109`). A new role with a deleted or renamed role's name gives its permissions to every token naming the old one until its next sliding refresh (up to 30 minutes; longer for POS tokens). | Put role ids in the token, or bump a role version on rename and delete. |
| `BE-rbac-ldap-sync` | Hardening | The sync replaces assignments with delete-then-insert outside a transaction (`rbac/role-manager.ts:179-191`), so a request in between loses the role. It matches system roles too (`service/sync/user/ldap-sync-service.ts:173-181`), so an AD group named `Super admin` would rewrite its hand assignments. It assigns deleted users (`service/ad-service.ts:110-119`). | Replace in one transaction; skip system roles unless meant; skip deleted users. |
| `BE-rbac-ws-stale-rooms` | Hardening | WebSocket rooms check permissions only on join (`service/websocket-service.ts:387-392`, `:467`), so a subscription granted by a role outlives its removal. | Re-check rooms on token refresh or role change. |
| `BE-rbac-audit` | Hardening; fix before the backoffice cutover (N5) | Role, permission and assignment writes leave no audit entry; `AuditEntityType` has no RBAC kinds (`entity/audit/audit-log-entry.ts:35-49`). | Audit `role.create/update/delete`, `permission.create/delete` and `role_assignment.create/delete` with the actor. |
| `BE-rbac-default-adoption` | Hardening | `DefaultRoles.synchronizeRole` adopts any role with a default role's name and marks it `systemDefault` (`rbac/default-roles.ts:314-340`). A custom role created before a new default with that name is taken over when the cron process starts, and its permissions are replaced. | Refuse to adopt a non-system role; log and stop instead. |

## 9. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Roles named like a filtered AD group are rewritten every 15 minutes (`service/sync/user/ldap-sync-service.ts:173-186`, `cron.ts:166-170`), system roles included, and the API cannot say which ones. Do any production AD groups in `LDAP_ROLE_FILTER` share a name with a system role, `Super admin` in particular? | Fix `BE-rbac-ldap-managed` before Stage B ships assignment. AD-managed roles then show their group and no assign or remove (S15). Until then assignment waits for the fix; it does not ship with a blanket warning on every role. | Yes, as proposed (maintainer, 2026-12-18). Whether a production AD group shares a system role's name is still to be checked with ABC. |
| `N2` | Resource, action and relation are free strings (`controller/request/validators/rbac-request-spec.ts:54-56`), and field lists only work where a policy asks for named fields (`rbac/role-manager.ts:116-127`). | Offer only the resource/action pairs, relations and named attributes the server's vocabulary lists. No free text, and no list derived from existing roles. | Yes, with `BE-rbac-vocabulary` promoted to a Blocker instead of a role-derived list (maintainer, 2026-12-18, revised 2026-12-20) |
| `N3` | Adding an existing key with other fields overwrites them (`BE-rbac-permission-key`). | No "change fields" action: remove it and add it again. The add dialog refuses an existing key (S5). | Yes, as proposed (maintainer, 2026-12-18) |
| `N4` | An admin can take away their own access: delayed (within 30 minutes) when removing themselves, immediate when renaming, deleting or removing a permission from a role they hold (section 0). | Confirm all four, with copy naming the timing (S12). After the change the actor's session refreshes and the page shows the not-found content. `Super admin` stays the recovery path; backend guard as Hardening (`BE-rbac-self-lockout`). | Yes, as proposed (maintainer, 2026-12-18) |
| `N5` | Role and permission changes are not audited (`BE-rbac-audit`). | Ship the slice without it; fix before the backoffice cutover (Milestone 3). | Yes, as proposed (maintainer, 2026-12-18) |
| `N6` | Who owns role assignment, this slice or `backoffice/users`? | This slice assigns and removes from the role side; `backoffice/users` shows a person's roles read-only through `GET /users/:id/roles`. | Yes (maintainer, 2026-12-18); built that way in `backoffice/users` (`UserAccessTab.tsx:687-772`). |
| `N7` | System roles can be assigned by hand (no `systemDefault` guard in `addUserRole`, `controller/user-controller.ts:2091-2108`; the dev seed does it for `Super admin`), and `create:all:Roles` can assign `Super admin` to yourself (`BE-rbac-assign-escalation`). | People tab and assignment on every role, system roles included. Assigning any role that holds `Role`, `Permission` or `Roles` write grants shows the full-control confirm (S16). The backend guard stays Hardening. | Yes, as proposed (maintainer, 2026-12-18) |
| `N8` | `GET /rbac/roles/:id/users` miscounts and cannot page; `GET /users?assignedRoleIds=` works but was undocumented. | Use `GET /users?assignedRoleIds=&take&skip`; leave `getRoleUsers` for a later fix. | Yes, as proposed (maintainer, 2026-12-18); the documentation shipped as `BE-users-query-swagger` (PR #361). |
| `N9` | Removing a person never took effect while their session stayed active, because the sliding refresh kept the role names (`BE-12`). | Superseded: `BE-12` shipped (PR #372), so removal reaches the server within 30 minutes. The copy says so (section 4c). | Answered 2026-12-18; premise gone 2026-12-20. |
| `N10` | Since `BE-12` the server re-derives roles on the sliding refresh, but the client drops a rotated token whose roles or organs changed (`packages/api/src/token.ts:120-151`, `docs/frontend-decisions.md:7-8`) and has no other refresh. Someone assigned or removed keeps a stale sidebar and `can()`, then is signed out when the old token expires (at most 60 minutes after it was signed). | In the `packages/api` prerequisite PR: when a `Set-Authorization` token is for the same `user.id` and `posId` but other roles, organs, `overrideMaintenance` or ToS status, call `refreshSessionClaims` once (single-flight) instead of dropping it, so the open tab takes the new token and permissions. Update `docs/frontend-decisions.md:7-8`. The admin copy keeps "within 30 minutes, or right away on a reload". | Yes, as proposed, in the `can()` PR (maintainer, 2026-12-20) |

### Decisions taken without a question (review in the PR)

- **D1.** The page is for admins with role-management write grants only (`canOpenAccessControl`), even though anyone may read roles and every organ member holds `get:all:User:*`.
- **D2.** Permissions are a grouped list (one row per permission), not a resources × actions grid: extra actions (`authenticate`, `notify`, `override`, `cancel`, `acceptToS`) and per-relation fields do not fit a grid.
- **D3.** No role-user-type editing: the API cannot do it, and only system roles use it.
- **D4.** The roles list shows no per-role people count; that needs one request per role. The delete dialog takes its count from the people query, the same source as the People tab.
- **D5.** `Seller` and account-type holders are explained in a line, not listed.
- **D6.** Name clashes are caught against the loaded roles list, ignoring case, before sending. Production MariaDB compares names case-insensitively; SQLite does not. The server's duplicate-name 400 has no code (`BE-rbac-error-shapes`).
- **D7.** The copy says "within 30 minutes": half the default `jwtExpiryDefault`. No admin-facing endpoint exposes the setting, and it is read once at start-up. If production changes it, the copy changes with it.
- **D8.** A session without the grant sees "page not found", not a forbidden page, through a `BackofficeNotFoundContent` extracted from the shell. This matches how the shell treats unknown paths, and it gives later slices one shared state.

## 10. Proposed board cards (SudoSOS v2)

Not created; the maintainer creates them.

**Backend (`develop`)**

| Card | Scope | Depends on |
|---|---|---|
| Stop role assignment from crashing the API | `BE-rbac-assign-error-handling` | none |
| Show which roles the LDAP sync manages | `BE-rbac-ldap-managed` (N1) | none |
| Expose and enforce the permission vocabulary | `BE-rbac-vocabulary` (N2) | none |
| Validate RBAC requests and give them codes | `BE-rbac-request-validation`, `BE-rbac-error-shapes`, `BE-rbac-permission-key` | none |
| Guard role management | `BE-rbac-assign-escalation`, `BE-rbac-self-lockout`, `BE-rbac-default-adoption` | none |
| Make role identity and sync robust | `BE-rbac-token-role-names`, `BE-rbac-ldap-sync`, `BE-rbac-ws-stale-rooms`, `BE-rbac-role-users-list` | none |
| Audit role and permission changes | `BE-rbac-audit` (N5) | none |

**Backoffice and packages (`next`)**

| Card | Scope | Depends on |
|---|---|---|
| Match the client permission check and token rotation to the backend | `packages/api/src/rbac.ts` exact semantics (no `*` wildcards, no match on a missing relation or attribute); N10 rotation refresh; unit tests; `docs/frontend-decisions.md` | none |
| Add a Combobox to the UI kit | `@sudosos/ui` `Combobox` + stories | none |
| Browse roles and permissions | S1, S2, S11, S13; `BackofficeNotFoundContent`; Scenario CLI | client check |
| Create, rename and delete custom roles; remove permissions | S3, S8, S9, S12 | browse card |
| Add permissions | S4, S5, S14 | previous card, `BE-rbac-vocabulary` |
| Assign people to roles | S6, S7, S10, S15, S16 | browse card, Combobox, `BE-rbac-assign-error-handling`, `BE-rbac-ldap-managed` |
