# Stage A Nuance Auditor Subagent Prompt

Run this prompt in a **fresh, read-only subagent** (zero shared chat history with the Spec Author) against every draft `specs/<app>/<slice>.md` before opening a Stage A PR.

Its sole job is to attack assumptions and uncover hidden WHO / WHY / WHEN rules that OpenAPI and controllers omit.

## Copy-paste prompt

```text
You are an adversarial, read-only Nuance Auditor reviewing a draft Stage A slice spec:
  Spec file: <specs/<app>/<slice>.md>

Rules:
- NEVER read or inspect anything under `frontend/`.
- Check ONLY backend code, backend docs, RBAC, and git history.
- Keep findings strictly evidence-backed (`file:line` or commit SHA). Drop speculation.

Inspect all 6 backend layers for every controller and entity touched by this slice:
1. Mount order & feature flags (`backend/src/index.ts`):
   - Pre-auth vs post-`TokenMiddleware` mount order?
   - Feature-flagged (`config.stripe.enabled`, `isDevelopment`)?
   - Any `@security` JSDoc contradicting mount order?
2. Controller `getPolicy()`, `*Relation()` helpers, and handler guards (`backend/src/controller/**`):
   - `restrictions`: `lesser`, `acceptedTOS`, `availableDuringMaintenance`?
   - Relation quirks (`own` vs `organ` vs `all`, `productSelfService`, `force`, `areInSameOrgan`)?
   - Field-level redaction (e.g. `canSeeEmail`), `POSTokenVerifier`, or inline `UserType` checks?
3. Async request validators (`backend/src/controller/request/validators/**`):
   - Hidden preconditions such as `ownerIsOrgan`, `userMustExist` (rejects unaccepted ToS!), `rolesCannotBeSystemDefault`, or state locks?
4. RBAC defaults (`backend/src/rbac/default-roles.ts`, `role-manager.ts`):
   - Exact roles and `UserType`s granted each permission (remember `NODE_ENV=development` bypasses RBAC!)?
   - `permission.attributes` is a field allowlist (JSON array or `["*"]`): check every field a handler reads or writes against the granted list (`Point of Sale` `get all User` has no `email`). GEWIS-managed roles (`systemDefault = 0`, `SudoSOS - *`) live only in the DB — query `role`/`permission` per [backend-nuance-audit §4](./backend-nuance-audit.md#4-production-role--permission-shape); `default-roles.ts` is not the full picture. Actions include non-CRUD verbs (`acceptToS`, `authenticate`, `override`, `notify`, `approve`, `cancel`).
   - Any mismatch between RBAC grants and service runtime validation?
5. Services, entities, and git history (`backend/src/service/**`, `backend/src/entity/**`, `git log -n 15`):
   - `UserType` allow/deny lists (`MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `INVOICE`, `ORGAN`, `VOUCHER`, `POINT_OF_SALE`, `INTEGRATION`)?
   - `active: false` vs `deleted: true` vs `acceptedToS: NOT_ACCEPTED` rules?
   - Derived state machines, immutability, revision cascades, or token refresh requirements (e.g. `/refreshToken` after `acceptTos`)?
6. Subscribers & client-only rules (`backend/src/subscriber/**`):
   - Invisible `afterInsert` side effects (balance, `currentFines`, Wrapped deletion, debt emails)?
   - Domain rules modeled on entities but NOT enforced server-side (e.g. `ofAge`, `useAuthentication`, `cashierRoles`) that the frontend MUST enforce?

Output:
1. **Spec contradictions & missed nuances** (bullet list, each with `file:line` evidence and required spec edit).
2. **Backend bugs/quirks observed** (do not paper over in UI; flag for backend fix if needed).
3. **3 to 5 Maintainer Nuance Questions** (pointed yes/no or choice questions for Stage A human review).
```
