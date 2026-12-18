# Slice Spec: `backoffice/access-control`

- **App:** `backoffice` | **Domain:** People & Access | **Wave:** `3` | **Status:** `Draft` (Stage A)
- **Baseline:** `next` (`a1bd5616`). Backend citations below are relative to `backend/src/` unless noted.
- **Backend controllers:** `controller/rbac-controller.ts` (`/v1/rbac/roles/**`), `controller/user-controller.ts` (`/v1/users/:id/roles/**`, and `/v1/users` for the people list and picker). Read-only context: `rbac/role-manager.ts`, `rbac/default-roles.ts`, `service/rbac-service.ts`, `service/user-service.ts`, `service/sync/user/ldap-sync-service.ts`, `service/ad-service.ts`, `service/authentication-service.ts`, `service/websocket-service.ts`, `entity/rbac/*`, `cron.ts`.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md` (RBAC), `3-system-architecture.md` (Authorisation, JWT snapshot), `4-external-integrations.md` (LDAP/AD roles), module JSDoc in `entity/rbac/permission.ts:21-52` and `controller/rbac-controller.ts:39-46`.
- **Depends on:** the `backoffice/shell` slice (sign-in, session guard, sidebar, forbidden state, and a way for a slice to register a nav entry and guard its routes with one capability predicate; section 6 lists what this slice needs from it), and the exact client `can()` (separate PR: `packages/api/src/rbac.ts` still treats `*` and missing values as matches, unlike `RoleManager.can`).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md`, plus a fresh-context Nuance Auditor pass (`docs/nuance-auditor-prompt.md`) on 2026-12-18 that confirmed or corrected every framework-dependent claim. Its findings are folded into sections 0, 2, 3, 4, 5, 8 and 9.

> Quarantine: written from backend code, backend docs and `specs/` only. Nothing under legacy `frontend/` was opened.

## 0. Intent and approach

Access control is where a handful of admins decide who may do what in SudoSOS. The page answers three questions:

1. **Which roles exist, and which can I change?** Eight system roles, `Seller` included, are defined in code (`rbac/default-roles.ts:58-307`). They are re-synced when the cron process starts (`cron.ts:97`; also `maintenance.ts:96` and the dev seed), not by the API server. Their name and permissions are read-only through the API (`controller/rbac-controller.ts:257`, `:294`, `:333`, `:391`), but people can still be assigned to them by hand. Custom roles exist only because someone created them with `POST /rbac/roles` (or through `BE-rbac-default-adoption`). The LDAP sync never creates a role; it logs `role_missing_locally` (`service/sync/user/ldap-sync-service.ts:175-178`).
2. **What does a role allow?** Each permission is a tuple `action:relation:resource:attributes` (`entity/rbac/permission.ts:21-52`). The page shows it in admin words: "Create · Everyone's · Invoice · All fields".
3. **Who has a role?** A person gets a role in four ways (section 3). The page lists and edits the people who have it directly, and says which other ways exist.

**Production reality.** Admins are GEWIS members, not `LOCAL_ADMIN` accounts. When `LDAP_ROLE_FILTER` is set, every 15 minutes the sync rewrites the direct assignments of each role whose name equals the `cn` of an AD group matching that filter (`cron.ts:167-170`, `service/sync/user/ldap-sync-service.ts:164-186`, `rbac/role-manager.ts:170-189`). That includes system roles. The page has to be honest about changes the next sync will undo (N1).

**When a change takes effect.** `RoleManager.can` reads `Permission` rows live, by the role names inside the token (`rbac/role-manager.ts:105-114`). The token's role names are fixed at sign-in (`service/authentication-service.ts:179`), and the sliding refresh keeps them (`BE-12`). So:

| Change | Takes effect for the people affected | Evidence |
|---|---|---|
| Add or remove a permission | At once, for everyone whose token names the role | `rbac/role-manager.ts:105-114` |
| Rename or delete a role | At once: holders lose it, because their token names a role that no longer has permission rows | same |
| Assign a person | At their next sign-in or `GET /authentication/refreshToken` | `controller/authentication-secure-controller.ts:137-165`, `service/authentication-service.ts:565-571` |
| Remove a person | Only when their session ends. Their token still names the role, the permissions still match, and the sliding refresh renews the token for as long as they stay active (`BE-12`), so an open tab can keep the role indefinitely | same; `authentication/token-handler.ts:109-117`, `middleware/token-middleware.ts:133-141` |

There are two exceptions. `overrideMaintenance` is a yes/no fixed into the token at sign-in (`service/authentication-service.ts:570`). WebSocket rooms are checked only when the client joins, so an open subscription outlives any change (`service/websocket-service.ts:387-392`, `:467`, `BE-rbac-ws-stale-rooms`). Every change tells the admin which timing applies.

**Capability first.** Each control appears only when the session's exact permissions allow its endpoint (`can()` from `packages/api/src/rbac.ts`, after the exact-match fix). `GET /rbac/roles` answers 200 to anyone signed in (`controller/rbac-controller.ts:66-80`), so a successful read never decides what is shown.

## 1. User Stories (Parity Checklist)

- [ ] An admin sees every role and can tell system roles from custom ones (`S1: an admin sees every role and tells system roles from custom ones`).
- [ ] An admin reads what a system role allows and finds nothing in it to change (`S2: an admin reads a system role but cannot change its permissions`).
- [ ] An admin creates a custom role; a taken name is refused (`S3: an admin creates a custom role and a taken name is refused`).
- [ ] An admin gives a custom role a permission and takes it away; holders feel it at once; a duplicate is refused (`S4: a permission given to a custom role works at once for its holders`, `S5: a permission the role already has is refused`).
- [ ] An admin assigns a member to a role and removes them again (`S6: an admin assigns a member to a custom role and removes them`).
- [ ] The newly assigned member gets the access after signing in again, and the page says so (`S7: a new assignment takes effect at the member's next sign-in`).
- [ ] An admin renames or deletes a custom role and is told that holders lose it at once (`S8: renaming a custom role takes it away from holders until they sign in again`, `S9: deleting a custom role removes it from everyone who had it`).
- [ ] A GEWIS member with a custom admin role (not `Super admin`) can manage roles (`S10: a member with a custom admin role manages roles`).
- [ ] A member without the grants finds no access-control page and is refused at its address (`S11: a member without role grants cannot open access control`).
- [ ] An admin is warned before any change that takes away their own access (`S12: an admin is warned before taking away their own access`, N4).
- [ ] Giving someone a role that can manage roles warns that it gives full control (`S16: assigning a role that manages roles warns that it gives full control`, N7).
- [ ] A role managed by the LDAP sync does not take manual assignments (`S15: a role managed by the LDAP sync does not take manual assignments`, N1).
- [ ] The pages keep their shape while loading, and a failed change keeps what was entered (`S13: the role pages keep their size while loading`, `S14: a failed change keeps the form and says what happened`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | Authenticated (`all`), full token. Routes `/backoffice/access-control` and `/backoffice/access-control/roles/$roleId` inside the shell's authenticated layout. Both controllers mount after `TokenMiddleware`. | `index.ts:186`, `:288`, `:294` |
| **RBAC permissions** | Read roles: none (`policy: async () => true`). Create, rename, delete role: `create`/`update`/`delete:all:Role:*`. Add or remove a permission: `create`/`delete:all:Permission:*`. Assign or remove a person: `create`/`delete:<relation>:Roles:*`. The relation is `organ` when the target is an organ in the actor's token, `own` when it is the actor, else `all`; `all` always satisfies it. People list and picker: `get:all:User` with `id`, `firstName`, `lastName` (`email` is blanked without `get:all:User:email`). Note `Role` (definitions) vs `Roles` (assignments). Only `Super admin` holds the `Role`, `Permission` and `Roles` grants by default; production admins get them through custom roles. `get:all:User:*` is also held by `Seller`, which every organ member has, so it never gates the page. | `controller/rbac-controller.ts:66-113`; `controller/user-controller.ts:126-128`, `:275-296`, `:445-455`, `:507-509`; `rbac/role-manager.ts:98-103`; `rbac/default-roles.ts:207-240`, `:298-300` |
| **Power of the grants** | `create:all:Roles` is as strong as `Super admin`: it can assign any role, `Super admin` included, to anyone, the actor included. `create:all:Permission` adds any grant to any custom role, effective at once for everyone holding it. The UI says so (S16, N7). | `controller/user-controller.ts:283-287`, `:1891-1908`; `rbac/role-manager.ts:105-114` |
| **Allowed `UserType`s** | Whoever holds the grants: `LOCAL_ADMIN` through `Super admin`, and `MEMBER` through an assigned role. Never lesser (POS) tokens: no route here has `lesser: true`. | `middleware/restriction-middleware.ts:98-105`; `rbac/default-roles.ts:207-208` |
| **`active: false` behavior** | Allowed. No handler here checks the actor's `active`. Inactive targets can be assigned; the people list and picker mark them. | `controller/user-controller.ts:1891-1908` |
| **`acceptedToS: NOT_ACCEPTED`** | Blocked by the shell's pre-ToS handling; every route keeps the default `acceptedTOS` restriction. | `middleware/restriction-middleware.ts:114-119` |
| **`deleted: true` behavior** | Deleted actors cannot sign in. Deleted targets: `GET /users/:id/roles` answers 404, but `POST /users/:id/roles` assigns them, and so does the LDAP sync. Soft-deleting a user keeps their assignments. Neither list endpoint returns deleted users (section 6). The picker never offers them. | `controller/user-controller.ts:1011-1012`, `:1638-1650`, `:1891-1908`; `service/ad-service.ts:110-119`; `service/user-service.ts:234-250` |
| **Maintenance mode (`503`)** | Blocked unless the token has `overrideMaintenance`. The shell owns the banner. | `middleware/restriction-middleware.ts:78-86`; `rbac/default-roles.ts:210-213` |
| **Client-enforced-only rules** | (1) Resource, action and relation are free strings server-side; only `attributes` must be non-empty. The UI offers only known values (N2). (2) A role name is trimmed and at most 255 characters; attributes serialise to at most 255 characters. The backend checks neither, and production MariaDB answers 500 beyond 255 (`varchar(255)`), while SQLite in `pnpm verify` accepts it. (3) The picker excludes deleted users. (4) The self-lockout confirm (N4). (5) No manual assignment to roles the LDAP sync manages (N1). (6) A pending assign or remove cannot be sent twice (`BE-rbac-assign-error-handling`). | `controller/request/validators/rbac-request-spec.ts:40-63`; `controller/request/validators/string-spec.ts`; `migrations/1743601882766-initial-database.ts:87`, `:101` |

## 3. How a person gets a role

`RoleManager.getRoles` unions four sources at sign-in (`rbac/role-manager.ts:148-162`). The page edits only the first.

| Source | Stored in | Who changes it | Shown in this slice |
|---|---|---|---|
| **Given directly** | `AssignedRole(userId, roleId)` | This page (`POST`/`DELETE /users/:id/roles`), the dev seed (`Super admin` for `admin@sudosos.nl`, `cli/dev-seed.ts:65-69`) | People tab of any role, with assign and remove |
| **AD group with the role's name** | The same `AssignedRole` rows, deleted and re-inserted every 15 minutes without a transaction | AD group membership (ABC); the sync matches `ldapRole.cn === role.name` for groups in `LDAP_ROLE_FILTER`, system roles included, and creates accounts for members who have none | Same rows; the API cannot tell them apart (`BE-rbac-ldap-managed`, N1) |
| **Account type** | `RoleUserType(roleId, userType)`, written only by `DefaultRoles.synchronize` | Code only; `UpdateRoleRequest` has just `name` | Line on the role: "Every member account has this role" |
| **Organ membership** | Nothing; `Seller` is added for anyone in an organ | Organ membership (LDAP sync) | Line on `Seller`: "Everyone in an organ has this role". `RoleResponse` has no flag for it, so the UI recognises `Seller` by its name (`SELLER_ROLE`, `rbac/default-roles.ts:35`). |

Consequences the UI must respect:

- **Renaming a role** breaks its AD link: the sync then logs `role_missing_locally` for the group and stops updating the renamed role (`service/sync/user/ldap-sync-service.ts:175-180`). **Creating** a role named like an AD group in the filter starts the sync for it within 15 minutes and creates accounts for the group's members (`service/ad-service.ts:112`, `:174`).
- **Deleting a role** cascades its permissions and assignments (`entity/rbac/permission.ts:62`, `entity/rbac/assigned-role.ts:83`).
- **Reusing a name.** A new role with a deleted or renamed role's old name hands its permissions to every stale token that still names the old role (`BE-rbac-token-role-names`). The UI cannot prevent this; the change notice covers it.
- **A permission's key** is `(roleId, action, relation, entity)`. `attributes` is a column, not part of the key (`entity/rbac/permission.ts:59-79`). The duplicate check compares attributes too, as JSON, so even a reordered list counts as new (`service/rbac-service.ts:52-57`). Posting an existing key with other attributes overwrites the row through `Permission.save` (TypeORM 1.1.4 loads by primary key, then updates). Two new items with the same key in one body answer 500 (`controller/rbac-controller.ts:340-347`, `BE-rbac-permission-key`). The UI treats the key as unique and has no "change fields" action (N3).
- **Field lists rarely help.** Most policies ask for `['*']` (for example `controller/rbac-controller.ts:71`, `:110`), and a field list never satisfies `*` (`rbac/role-manager.ts:116-132`). The UI offers field lists only where some role already holds one for that resource and action (N2).

## 4. Layout and copy

Backoffice density (`docs/design/DESIGN.md`): desktop first, dense URL-synced tables, keyboard reachable. Each page starts with its own `PageHeader` with no subtext under the title.

### 4a. Roles list (`/access-control`)

- **Heading** "Access control". Primary button "New role" when `create:all:Role`.
- **Table** (`DataTable`, every role; the endpoint is unpaginated and small): Name; Kind (`Badge`: "System" / "Custom"); "Who has it": the account types in words for system roles with types ("Every member, local, invoice … account"), "Everyone in an organ" for `Seller`, "People given it directly" for custom roles.
- Filter box "Filter roles" synced to `?q=`, filtered client-side. Sorted by name.
- A row opens the role.

### 4b. Role detail (`/access-control/roles/$roleId?tab=permissions|people`)

- **Heading** = role name, with the kind badge. For custom roles with the grants: "Rename" and "Delete" (outline), each opening a dialog.
- **Under the heading:** system roles show "System roles come from SudoSOS itself; their permissions cannot be changed here." AD-managed roles show the LDAP notice (N1).
- **Tabs** (`Tabs`, synced to `?tab=`):
  - **Permissions** (default). A table grouped by resource, one row per permission: Action, Scope ("Their own", "Their organs'", "Everyone's"), Fields ("All fields" for `*`, else the attribute names). Custom roles with `create:all:Permission` get "Add permission"; rows get "Remove" with `delete:all:Permission`. An empty custom role shows "This role allows nothing yet." with "Add permission".
  - **People**, for every role, only with the `get:all:User` picker grant. The people given the role directly, paged by `?page=`: name, account type, member number (or `E{id}` for non-members), and an "Inactive" badge where it applies. "Assign person" (`create:<relation>:Roles`) and row "Remove" (`delete:<relation>:Roles`). Above the table: "Only people given this role directly are listed." plus the account-type or organ line when it applies.
- **Add permission dialog.** Resource and Action as `Select`s from the known vocabulary (N2). Scope as a `RadioGroup` with "Their own", "Their organs'" and "Everyone's". Fields: "All fields" (default); "Only these fields" appears only when some role already holds a field list for that pair, offering those field names. "Add" is disabled while this role already has the key, with "This role already has this permission." (S5).
- **Assign person dialog.** A search box over `GET /users?search=` by name (member numbers are not searchable, `service/user-service.ts:311-320`). Deleted users are excluded and inactive users are marked. Someone who already has the role shows "Has this role" and cannot be picked. A role that can manage roles adds the full-control confirm (S16).
- **After every change**, a status under the heading names the timing from section 0. It stays until the next change; there is no toast.

### 4c. Proposed EN copy

| Where | Copy |
|---|---|
| Page heading | "Access control" |
| Kind badges | "System" / "Custom" |
| Who-has-it cells | "Every {types} account" / "Everyone in an organ" / "People given it directly" |
| System role notice | "System roles come from SudoSOS itself; their permissions cannot be changed here." |
| New role dialog | Title "New role". Field "Name". Errors: "Enter a name." / "Use at most 255 characters." / "A role with this name already exists." (checked against the loaded list, ignoring case; a server 400 shows the backend's `errors[0]` text). Help: "If an AD group with exactly this name is synced, the sync decides who has this role from then on." Button "Create role". |
| Rename dialog | Title "Rename role". Field "Name", prefilled; "Rename" is disabled until the name changes. Same errors as New role. Warning: "Everyone with this role loses it right away and gets it back when they sign in again. If this role follows an AD group, renaming it stops that." Button "Rename". |
| Delete dialog | Title "Delete {name}?" Body: "{count} people given this role directly lose it right away, along with its {permissionCount} permissions. This cannot be undone." Buttons "Delete role" / "Cancel". |
| Add permission dialog | Title "Add permission". Fields "Resource", "Action", "Scope" ("Their own" / "Their organs'" / "Everyone's"), "Fields" ("All fields" / "Only these fields"). Duplicate: "This role already has this permission." Button "Add". |
| Remove permission | Confirm: "Remove {action} · {scope} · {resource} from {role}? Everyone with this role loses it right away." Buttons "Remove" / "Cancel". |
| Status after a permission change | "Done. This applies right away to everyone with this role." |
| Status after assigning | "{name} gets this role the next time they sign in." |
| Status after removing a person | "{name} keeps this role until their current session ends. To take access away now, remove the permission from the role instead." |
| People tab note | "Only people given this role directly are listed." |
| Assign dialog | Title "Assign {role}". Field "Search by name". Already has it: "Has this role". Button "Assign". |
| Full-control confirm (S16) | "{role} can manage roles and permissions. {name} could give themselves any access in SudoSOS. Assign anyway?" Buttons "Assign" / "Cancel". |
| Remove person | Confirm: "Remove {role} from {name}? They keep it until their current session ends." Buttons "Remove" / "Cancel". |
| Self-lockout, delayed (removing yourself) | "This removes your own access to {what}. You keep it until this session ends, then it is gone. Continue?" Buttons "Remove my access" / "Cancel". |
| Self-lockout, immediate (rename, delete, permission removal on a role you hold) | "This removes your own access to {what} right away. You may not be able to undo it. Continue?" Buttons "Remove my access" / "Cancel". |
| LDAP-managed (N1) | "The AD group {name} decides who has this role. The sync replaces changes made here every 15 minutes." |
| Refused after your own change | A 403 after a change that removed your own access shows "You no longer have access to this page." with a link to the overview, not the save-failure copy. |
| Load failure | "The roles could not be loaded." Button "Try again". |
| Save failure | "That did not save. Check your connection and try again." The dialog keeps what was entered. |

NL follows in Stage B under the same keys.

## 5. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/backoffice/access-control.spec.ts`, named `<ID>: <title>`. Fixtures go in `backend/cli/scenario/backoffice-access-control.ts` (section 6). Every story runs under `pnpm verify` (`NODE_ENV=test`), because development skips RBAC (`rbac/role-manager.ts:82`). Admins sign in through the `backoffice/shell` sign-in. `scenario reset` runs the dev seed, so `admin@sudosos.nl` already holds `Super admin` directly (`cli/dev-seed.ts:65-69`).

| Scenario | Story | What the admin sees | Backend proof |
|---|---|---|---|
| **S1: an admin sees every role and tells system roles from custom ones** | Super admin Sam (`arrange-user --type LOCAL_ADMIN --test-login`) has one custom role "Bar committee" (`access-role --name "Bar committee"`). He opens Access control. | All eight system roles marked "System": seven with the account types they cover (`Super admin`: local admin accounts), and `Seller` with "Everyone in an organ". "Bar committee" is marked "Custom" with "People given it directly". Opening `Super admin` → People lists the seeded admin. | Reads only: `GET /rbac/roles`, then the people list. |
| **S2: an admin reads a system role but cannot change its permissions** | Sam opens `Point of Sale`. | Its permissions grouped by resource, the system-role notice, and no Rename, Delete, Add permission or Remove. | Reads only. A direct `PATCH` would answer 400 `Cannot update system default role.` (`controller/rbac-controller.ts:257`). |
| **S3: an admin creates a custom role and a taken name is refused** | Sam creates "Treasurer", then types "treasurer" in New role. | "Treasurer" opens with "This role allows nothing yet."; the second attempt shows "A role with this name already exists." before sending and keeps the name in the field. | One `POST /rbac/roles` 200, no second request. `inspect-role --name Treasurer` shows no permissions and no people. |
| **S4: a permission given to a custom role works at once for its holders** | Anna (`arrange-user --type MEMBER --test-login`) holds Treasurer (`access-assign`) and is signed in. Sam adds "Get · Everyone's · Invoice · All fields" to Treasurer, then removes it. Exists because permission edits reach existing sessions without a new sign-in. | The row appears under Invoice with "Done. This applies right away …", then disappears after the confirm. | `POST …/permissions` 200: Anna's unchanged token gets 200 on `GET /invoices`. `DELETE …/Invoice/get/all` 204: the same token gets 403. `inspect-role` matches after each step. |
| **S5: a permission the role already has is refused** | Treasurer allows "Get · Everyone's · Invoice · All fields". Sam picks the same resource, action and scope again. | "Add" stays disabled with "This role already has this permission." Exists because the backend would overwrite the fields instead of refusing (`BE-rbac-permission-key`). | No `POST`. `inspect-role` still shows `["*"]`. |
| **S6: an admin assigns a member to a custom role and removes them** | Member Anna has member number 7001 (`profile-member --member-id 7001`) and no custom roles. Sam opens Treasurer → People, assigns her, then removes her. | Anna appears with 7001 and "{name} gets this role the next time they sign in."; after removing, the list is empty and the status says she keeps it until her current session ends. | `POST /users/:id/roles` 204, then `DELETE /users/:id/roles/:roleId` 204; `inspect-role` lists Anna, then nobody. |
| **S7: a new assignment takes effect at the member's next sign-in** | Treasurer allows "Get · Everyone's · Invoice". Anna is signed in when Sam assigns her. Exists because the token keeps the role names it got at sign-in. | Sam sees the assign status. | Anna's `GET /invoices` with the old token: 403; after she signs in again: 200. No member role grants `get:all:Invoice` (`rbac/default-roles.ts:59-171`). |
| **S8: renaming a custom role takes it away from holders until they sign in again** | Anna holds Treasurer, which allows invoices. Sam renames it to "Treasury". | The rename dialog shows the warning before saving; the heading reads "Treasury" afterwards. | `PATCH /rbac/roles/:id` 200. Anna's old token now gets 403 on `GET /invoices`; after a new sign-in, 200. `inspect-role --name Treasury` keeps the permissions and Anna. |
| **S9: deleting a custom role removes it from everyone who had it** | Treasury has one person and one permission. Sam deletes it. | The dialog says one person and one permission are lost right away. After confirming he lands on the list, without Treasury. | `DELETE /rbac/roles/:id` 204; `inspect-role` finds no role, assignment or permission rows (SQLite enforces the cascades). |
| **S10: a member with a custom admin role manages roles** | Member Bea holds "Admins" (`access-role` with `create`/`update`/`delete:all:Role`, `create`/`delete:all:Permission`, `create`/`delete:all:Roles`, `get:all:User`; `access-assign`). This role is as strong as `Super admin` (section 2). She creates a role and assigns Anna to it. | The same controls as Sam. Exists because production admins are members with custom roles, not `LOCAL_ADMIN`. | Same proofs as S3 and S6. |
| **S11: a member without role grants cannot open access control** | Anna, with no admin roles, opens `/backoffice/access-control` directly. | No Access control item in the sidebar, and the shell's forbidden state at the address. | No RBAC request at all, even though `GET /rbac/roles` would answer 200. |
| **S12: an admin is warned before taking away their own access** (N4) | Bea, signed in through Admins, first removes herself from Admins, then (after the cancel) tries to remove "delete · Everyone's · Roles" from Admins. | The delayed self-lockout confirm, then the immediate one. "Cancel" changes nothing each time. Confirming the second leaves her on a page that now answers 403, which shows "You no longer have access to this page." | No request on either cancel; after confirming, `DELETE …/permissions/Roles/delete/all` 204 and the next request 403. |
| **S13: the role pages keep their size while loading** | Sam opens the list and a role while each read is held. | Static text is real, values are placeholders, one "Loading roles" status; nothing moves when the data arrives. | Reads only, held and released by the test. |
| **S14: a failed change keeps the form and says what happened** | Adding a permission fails once with a 500 (route intercept). | The dialog stays open with its choices and the save-failure copy; a second try works. | One 500, one 200. |
| **S15: a role managed by the LDAP sync does not take manual assignments** (N1) | A custom role that the backend marks as AD-managed (after `BE-rbac-ldap-managed`). | The LDAP notice instead of "Assign person" and "Remove". | No assignment request is possible. |
| **S16: assigning a role that manages roles warns that it gives full control** (N7) | Sam assigns Anna to Admins. | The full-control confirm names Admins and Anna; "Cancel" sends nothing; "Assign" assigns her. | First no `POST`; then `POST /users/:id/roles` 204. |

Proof screenshots at 1440 px: the role list, a system role, a custom role's permissions and people, each dialog, both self-lockout confirms, and the forbidden state.

## 6. API & Data Contract

- **Nav entry and guard (needed from `backoffice/shell`):** one entry under People & Access, labelled "Access control", pointing to `/access-control`. It is visible when the session can do any of `create`/`update`/`delete:all:Role:*`, `create`/`delete:all:Permission:*` or `create`/`delete:all:Roles:*`. Both routes of this slice are guarded by that same predicate, so the sidebar and the direct-URL forbidden state never disagree (S11). Stage B registers the entry and the guard through whatever contract the shell slice defines.
- **Domain wrapper (`packages/api/src/domains/rbac.ts`, new):**
  - Reads: `useRoles()` (`getAllRolesOptions`), `useRole(id)` (`getSingleRoleOptions`), `useRbacVocabulary()` (N2; `useQueries` over every role's detail), `useRolePeople(roleId, page)` and `usePersonSearch(q)`.
  - `useRolePeople` reads `GET /users?assignedRoleIds=<id>&take&skip`, which filters and counts the same set (`service/user-service.ts:89-104`, `:279-296`, `:348-350`). It waits for `BE-rbac-role-users-list` to document those query parameters, rather than casting around the generated type. `GET /rbac/roles/:id/users` is not used: its count includes deleted and POS users that its records drop, it has no order, and its Swagger has no paging (N8).
  - Mutations, none retried, each sent once (the button is busy while pending):
    - `useCreateRole` and `useRenameRole` invalidate the roles list and that role.
    - `useDeleteRole` invalidates the roles list and removes the role's detail and people queries.
    - `useAddPermissions` and `useRemovePermission` invalidate the role and the vocabulary, then refresh the own session's permissions when the actor holds the role (the effect is immediate server-side).
    - `useAssignRole` and `useUnassignRole` invalidate the role's people and `getUserRolesQueryKey(userId)`.
  - Not money data: default `staleTime`. A domain contract test lists each mutation's invalidated keys.
- **Pure logic (`features/access-control/hooks/*.pure.ts`), unit-tested:**
  - `permission-rows.pure.ts`: `PermissionResponse[]` → grouped rows; the duplicate test by `(action, relation, entity)`.
  - `vocabulary.pure.ts`: roles → resource/action pairs, and the field lists held for each pair.
  - `self-lockout.pure.ts`: does this change remove a grant the session holds through this role, and is the effect immediate or delayed?
  - `role-power.pure.ts`: does a role hold any `Role`, `Permission` or `Roles` write grant (S16)?
  - `who-has-it.pure.ts`: user types, or the `Seller` name → copy key.
- **Form schemas (zod):** role name `z.string().trim().min(1).max(255)`; permission `{ entity, action, relation: z.enum(['own','organ','all']), attributes: z.array(z.string().min(1)).min(1) }` refined so `JSON.stringify(attributes).length <= 255`; assign `{ userId: z.number().int().positive() }`. Validation errors from the backend arrive as `{ valid: false, errors: [...] }` (`middleware/async-validator-middleware.ts:97`).
- **Client state:** `?q=`, `?tab=` and `?page=` search params only.
- **`@sudosos/ui` primitives:** existing `DataTable`, `Tabs`, `Dialog`, `Select`, `RadioGroup`, `Checkbox`, `Badge`, `EmptyState`, `Skeleton`. New: a `Combobox` (search-as-you-type picker) for "Assign person", in a small prep PR with Storybook and a11y tests, reused by later backoffice slices.
- **Scenario CLI (`backend/cli/scenario/backoffice-access-control.ts`, on `next`):**
  - `access-role --name <n> [--permission entity:action:relation:attr1,attr2]…`, through `RBACService`.
  - `access-assign --email <e> --role <n>`, through `UserService.addUserRole`.
  - `inspect-role --name <n>`: JSON with the permissions and assigned user ids, or `null`.
  - Member numbers come from the existing `profile-member`. Every command refuses to run outside `NODE_ENV=test`.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor ran on this spec (2026-12-18); findings folded in.
- [x] All `N*` questions answered (maintainer, 2026-12-18); merged on `next` with this spec.
- [ ] Doc-only nuance backported to `backend/docs/content/general/`: section 0's timing table and section 3 belong in `1-core-concepts.md` (RBAC), and the 15-minute role sync in `4-external-integrations.md`.
- [ ] `e2e/specs/backoffice/access-control.spec.ts` covers S1-S16 with ARIA handles, under `NODE_ENV=test`.
- [ ] Unit tests cover every `*.pure.ts`, and the domain contract test covers every mutation.
- [ ] `Combobox` and every data view have Storybook stories per state, with the same-size test.
- [ ] `pnpm check`, `pnpm build:apps` and `pnpm verify backoffice/access-control` pass, with proof in `e2e/proof/access-control/`.
- [ ] Board card moved to `In Review`.

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-rbac-assign-error-handling` | Blocker | `addUserRole` and `deleteUserRole` have no `try`/`catch` (`controller/user-controller.ts:1860-1908`). The route pushes the async handler straight into Express 4.22.3 (`controller/base-controller.ts:92`, `backend/package.json:58`), which does not catch rejected promises, and `src/` has no `unhandledRejection` handler. A double "Assign" can race the find-then-insert (`service/user-service.ts:547-553`): the second insert hits the primary key, the rejection goes unhandled, and Node 24 then stops the process by default. | Catch and answer 500 (or treat the duplicate as success); make the insert idempotent. |
| `BE-rbac-ldap-managed` | Blocker for S6 and S15 (N1) | The sync rewrites the assignments of every role whose name equals a filtered AD group `cn` (`service/sync/user/ldap-sync-service.ts:172-185`, `rbac/role-manager.ts:170-189`), but no response says which roles those are (`controller/response/rbac/role-response.ts`). Manual changes to them vanish within 15 minutes. | Expose `ldapGroup` (or `ldapManaged`) on `RoleResponse`, recorded by the sync. |
| `BE-rbac-role-users-list` | Blocker for the People tab (N8) | `GET /rbac/roles/:id/users` pages `AssignedRole` rows without an order, then loads users through `UserService.getUsers`, which drops deleted and `POINT_OF_SALE` users while the count includes them (`service/rbac-service.ts:178-187`, `service/user-service.ts:238-250`). Its JSDoc lists no paging, so the client has `query?: never` (`controller/rbac-controller.ts:170-180`). `GET /users?assignedRoleIds=` filters and counts correctly, but its JSDoc does not list `assignedRoleIds` (`controller/user-controller.ts:474-486`). | Document `assignedRoleIds`, `take` and `skip` on `GET /users` and regenerate `@sudosos/api`; fix or deprecate `getRoleUsers`. |
| `BE-rbac-request-validation` | Hardening | `POST /users/:id/roles` has no body model (`controller/user-controller.ts:283-287`); with `invalidWhereValuesBehavior.undefined: 'ignore'` (`database/database.ts:167-177`) a `{}` body assigns an arbitrary role and answers 204 (`:1894-1907`). It assigns deleted users, while `GET` answers 404 for them (`:1638-1650`); neither write documents its 404. Role names are not trimmed and have no length check (`controller/request/validators/rbac-request-spec.ts:40-51`); renaming to the same name answers 400. Permission resource, action and relation are free strings (`:54-56`). Name and attributes overflow `varchar(255)` with a 500 in production only (`migrations/1743601882766-initial-database.ts:87`, `:101`). | Body spec requiring an existing `roleId`; reject deleted users; trim and cap names; allow an unchanged name; validate relation and length; document the 404s; regenerate. |
| `BE-rbac-permission-key` | Hardening (N3) | The duplicate check compares attributes as JSON (`service/rbac-service.ts:52-57`, `controller/rbac-controller.ts:320-357`), but the primary key excludes them (`entity/rbac/permission.ts:59-79`). An existing key with other or reordered attributes is overwritten by `Permission.save` (`service/rbac-service.ts:231-245`); two new items with one key in a body answer 500 (`controller/rbac-controller.ts:340-347`). | Treat `(action, relation, entity)` as the duplicate key; add an explicit attributes update if needed. |
| `BE-rbac-assign-escalation` | Hardening (N7) | Anyone with `create:all:Roles` can assign any role, `Super admin` included, to anyone, themselves included (`controller/user-controller.ts:1891-1908`). | Refuse to assign a role that holds grants the actor lacks, or document `Roles` as all-powerful. |
| `BE-rbac-self-lockout` | Hardening (N4) | Nothing stops an admin removing the last custom grant that lets anyone manage roles. `Super admin` survives, because system roles cannot be edited (`controller/rbac-controller.ts:257`, `:294`, `:333`, `:391`). | Refuse such a change, or name `Super admin` as the documented recovery path. |
| `BE-rbac-token-role-names` | Hardening | Tokens carry role names and `can()` matches by name (`service/authentication-service.ts:179`, `rbac/role-manager.ts:105-107`). A new role with a deleted or renamed role's name gives its permissions to every stale token naming the old one. | Put role ids in the token, or bump a role version on rename and delete. |
| `BE-rbac-ldap-sync` | Hardening | The sync replaces assignments with delete-then-insert outside a transaction (`rbac/role-manager.ts:179-189`), so a sign-in in between loses the role. It matches system roles too (`service/sync/user/ldap-sync-service.ts:172`), so an AD group named `Super admin` would rewrite its hand assignments. It assigns deleted users (`service/ad-service.ts:110-119`). | Replace in one transaction; skip system roles unless meant; skip deleted users. |
| `BE-rbac-ws-stale-rooms` | Hardening | WebSocket rooms check permissions only on join (`service/websocket-service.ts:387-392`, `:467`), so a subscription granted by a role outlives its removal. | Re-check rooms on token refresh or role change. |
| `BE-rbac-vocabulary` | Hardening (N2) | No endpoint lists the resources and actions `RoleManager.can` is ever asked about; they live in about 190 policy calls. Typos are stored and never match. | A registry of checked `(entity, action)` pairs, exposed read-only and used to validate `CreatePermissionsRequest`. |
| `BE-rbac-audit` | Hardening; fix before the backoffice cutover (N5) | Role, permission and assignment writes leave no audit entry; `AuditEntityType` has no RBAC kinds (`entity/audit/audit-log-entry.ts:35-48`). | Audit `role.create/update/delete`, `permission.create/delete` and `role_assignment.create/delete` with the actor. |
| `BE-rbac-default-adoption` | Hardening | `DefaultRoles.synchronizeRole` adopts any role with a default role's name and marks it `systemDefault` (`rbac/default-roles.ts:313-339`). A custom role created before a new default with that name is taken over when the cron process starts, and its permissions are replaced. | Refuse to adopt a non-system role; log and stop instead. |
| `BE-12` | Existing; Blocker before the backoffice cutover (N9) | The sliding refresh re-signs the old role names (`authentication/token-handler.ts:109-117`, `middleware/token-middleware.ts:133-141`). A person removed from a role keeps it for as long as their session stays active, so removing someone never revokes access in practice. The assign and remove statuses and S7 depend on this. | Re-derive roles on refresh; then re-check S7 and the copy. |

## 9. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Roles named like a filtered AD group are rewritten every 15 minutes (`service/sync/user/ldap-sync-service.ts:172-185`, `cron.ts:167`), system roles included, and the API cannot say which ones. Do any production AD groups in `LDAP_ROLE_FILTER` share a name with a system role, `Super admin` in particular? | Fix `BE-rbac-ldap-managed` before Stage B ships assignment. AD-managed roles then show their group and no assign or remove (S15). Until then assignment waits for the fix; it does not ship with a blanket warning on every role. | Yes, as proposed (maintainer, 2026-12-18). Whether a production AD group shares a system role's name is still to be checked with ABC. |
| `N2` | Resource, action and relation are free strings (`controller/request/validators/rbac-request-spec.ts:54-56`), and field lists only work where a policy asks for named fields (`rbac/role-manager.ts:116-132`). | Offer only resource/action pairs that some role already holds (`Super admin` covers nearly everything), relations `own`/`organ`/`all`, and field lists only where a role already holds one for that pair. No free text. `BE-rbac-vocabulary` replaces this later. | Yes, as proposed (maintainer, 2026-12-18) |
| `N3` | Adding an existing key with other fields overwrites them (`BE-rbac-permission-key`). | No "change fields" action: remove it and add it again. The add dialog refuses an existing key (S5). | Yes, as proposed (maintainer, 2026-12-18) |
| `N4` | An admin can take away their own access: delayed when removing themselves, immediate when renaming, deleting or removing a permission from a role they hold (section 0). | Confirm all four, with copy naming the timing (S12). A 403 after such a change shows the lost-access state. `Super admin` stays the recovery path; backend guard as Hardening (`BE-rbac-self-lockout`). | Yes, as proposed (maintainer, 2026-12-18) |
| `N5` | Role and permission changes are not audited (`BE-rbac-audit`). | Ship the slice without it; fix before the backoffice cutover (Milestone 3). | Yes, as proposed (maintainer, 2026-12-18) |
| `N6` | Who owns role assignment, this slice or `backoffice/users`? | This slice assigns and removes from the role side; `backoffice/users` shows a person's roles read-only through `GET /users/:id/roles`. | Yes (maintainer, 2026-12-18) |
| `N7` | System roles can be assigned by hand (no `systemDefault` guard in `addUserRole`, `controller/user-controller.ts:1891-1908`; the dev seed does it for `Super admin`), and `create:all:Roles` can assign `Super admin` to yourself (`BE-rbac-assign-escalation`). | People tab and assignment on every role, system roles included. Assigning any role that holds `Role`, `Permission` or `Roles` write grants shows the full-control confirm (S16). The backend guard stays Hardening. | Yes, as proposed (maintainer, 2026-12-18) |
| `N8` | `GET /rbac/roles/:id/users` miscounts and cannot page; `GET /users?assignedRoleIds=` works but is undocumented (`BE-rbac-role-users-list`). | Document `assignedRoleIds`, `take` and `skip` on `GET /users` (a JSDoc-only change on `develop`) and use it; leave `getRoleUsers` for a later fix. | Yes, as proposed (maintainer, 2026-12-18) |
| `N9` | Removing a person from a role never takes effect while their session stays active, because the sliding refresh keeps the role names (`BE-12`). Only permission removal, rename or delete revoke at once. | Ship removal with the honest copy (section 4c) that points to permission removal for urgent cases. Make `BE-12` a Blocker before the backoffice cutover, not before this slice. | Yes, as proposed (maintainer, 2026-12-18) |

### Decisions taken without a question (review in the PR)

- **D1.** The page is for admins with role-management write grants only, even though anyone may read roles and every organ member holds `get:all:User:*`. People without the grants get the shell's forbidden state (S11).
- **D2.** Permissions are a grouped list (one row per permission), not a resources × actions grid: extra actions (`authenticate`, `notify`, `override`, `cancel`, `acceptToS`) and per-relation fields do not fit a grid.
- **D3.** No role-user-type editing: the API cannot do it, and only system roles use it.
- **D4.** The roles list shows no per-role people count; that needs one request per role. The delete dialog takes its count from the people query, the same source as the People tab.
- **D5.** `Seller` and account-type holders are explained in a line, not listed.
- **D6.** Name clashes are caught against the loaded roles list, ignoring case, before sending. Production MariaDB compares names case-insensitively; SQLite does not.

## 10. Proposed board cards (SudoSOS v2)

Not created; the maintainer creates them.

**Backend (`develop`)**

| Card | Scope | Depends on |
|---|---|---|
| Stop role assignment from crashing the API | `BE-rbac-assign-error-handling` | none |
| Show which roles the LDAP sync manages | `BE-rbac-ldap-managed` (N1) | none |
| Document role filtering and paging on the user list | `BE-rbac-role-users-list` (N8) | none |
| Validate RBAC requests | `BE-rbac-request-validation`, `BE-rbac-permission-key` | none |
| Guard role management | `BE-rbac-assign-escalation`, `BE-rbac-self-lockout`, `BE-rbac-default-adoption` | none |
| Make role identity and sync robust | `BE-rbac-token-role-names`, `BE-rbac-ldap-sync`, `BE-rbac-ws-stale-rooms` | none |
| Audit role and permission changes | `BE-rbac-audit` (N5) | none |
| Expose the permission vocabulary | `BE-rbac-vocabulary` | none |

**Backoffice and packages (`next`)**

| Card | Scope | Depends on |
|---|---|---|
| Match the client permission check to the backend | `packages/api/src/rbac.ts` exact semantics with unit tests; `RbacAction` widened to every backend action (`notify`, `cancel`, `authenticate`, `override`, …) and without `*` | none |
| Add a Combobox to the UI kit | `@sudosos/ui` `Combobox` + stories | none |
| Browse roles and permissions | S1, S2, S11, S13; Scenario CLI | `backoffice/shell`, client check |
| Create, rename and delete custom roles; edit permissions | S3, S4, S5, S8, S9, S12, S14 | browse card |
| Assign people to roles | S6, S7, S10, S15, S16 | browse card, Combobox, `BE-rbac-assign-error-handling`, `BE-rbac-ldap-managed`, `BE-rbac-role-users-list` |
