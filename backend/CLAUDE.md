# SudoSOS Backend — Agent Patterns & Conventions

**Last updated:** 2026-12-21

This file documents backend-specific patterns. For general project guidelines see [../CLAUDE.md](../CLAUDE.md).

---

## Domain Recap

Full documentation lives in `docs/content/general/`. Read those for the complete picture — this is just a cheat sheet.

**Key docs:**
- [0-overview.md](./docs/content/general/0-overview.md) — what SudoSOS is, who uses it, glossary
- [1-core-concepts.md](./docs/content/general/1-core-concepts.md) — domain model: transactions, transfers, balance, revisions, invoices, RBAC
- [2-key-workflows.md](./docs/content/general/2-key-workflows.md) — purchase, invoice, deposit (Stripe), payout flows
- [3-system-architecture.md](./docs/content/general/3-system-architecture.md) — request lifecycle, where correctness is enforced
- [4-external-integrations.md](./docs/content/general/4-external-integrations.md) — GEWISDB, LDAP, Stripe, mail
- [5-understanding-codebase.md](./docs/content/general/5-understanding-codebase.md) — file map, common task checklists

**Domain essentials:**

- **Transaction** = purchase. `Transaction` (buyer) → `SubTransaction` (per seller/container) → `SubTransactionRow` (per product revision). **Container owner = seller.**
- **Transfer** = non-purchase money movement. Void→user = top-up; user→void = payout.
- **Balance** = cache derived from transactions + transfers. Not a source of truth.
- **Revisions** = immutable snapshots (Product, Container, POS). Updates create new revisions; past transactions reference old ones.
- **RBAC** = `<action>:<relation>:<resource>:<attributes>`. Relation (`all/organ/own`) computed per request in controller policies.
- **Dinero** = all money as integers, no floats. VAT explicit, per product revision.
- **Soft deletion** preferred — financial history must remain auditable.

---

## Project Structure

```
backend/
├── src/
│   ├── controller/           # Express routes, RBAC policy, request/response DTOs
│   ├── service/              # Business logic (returns entities, not responses)
│   ├── entity/               # TypeORM entities (including revisioned entities)
│   ├── authentication/       # Login strategies (local, LDAP, PIN, NFC, EAN, QR)
│   ├── helpers/              # Shared utilities (pagination, validators)
│   ├── middleware/           # Express middleware (auth/token)
│   ├── rbac/                 # Roles, permissions, enforcement helpers
│   ├── mailer/               # Email templates and sending
│   ├── notifications/        # Notification dispatch
│   ├── subscriber/           # TypeORM entity subscribers
│   ├── workers/              # Background/queue workers
│   ├── migrations/           # TypeORM migrations
│   ├── database/             # DB connection setup
│   ├── server-settings/      # Runtime-configurable server settings
│   ├── user-settings/        # Per-user settings
│   ├── files/                # File storage handling
│   ├── errors/                # Shared error types
│   ├── start/                 # Swagger/OpenAPI generation entry point
│   └── gewis/                # GEWIS-specific integration (LDAP, JWTs, MemberUser)
├── test/
│   ├── unit/{controller,service}/
│   ├── integration/          # End-to-end style tests against a real app instance
│   ├── helpers/              # Shared test utilities
│   ├── setup.ts              # Global test setup
│   └── seed/                 # Test fixtures & seeders (NOT production code)
├── cli/                      # CLI entry points (seed, maintenance)
└── Dockerfile
```

Run all commands below from `backend/`, or from the repo root via `pnpm --filter sudosos-backend <script>` / the `pnpm backend:*` shortcuts documented in [../CLAUDE.md](../CLAUDE.md).

---

## Architecture Conventions

### Request Lifecycle

Middleware (auth) → Controller (RBAC, HTTP translation) → Service (business rules) → Entity (persistence)

**Controllers stay thin.** Business rules belong in services.

URL paths use kebab-case plural nouns (`/points-of-sale`), never camelCase or run-together words. Endpoints without authentication that expose a trimmed view of a resource live under `/public/*`.

### Service ↔ Controller Contract

Services return **entities** (or `[entities, count]` for lists). Controllers convert to response DTOs:

```typescript
const [foos, count] = await fooService.listFoos();
res.json(toResponse(foos.map(FooService.asFooResponse), count, pagination));
```

Response mappers are static `as<Entity>Response` methods on the service, next to the entity they map. They do not move to the controller layer, because WebSockets, mails, subscribers and exports need them too.

Services may import the DTO types in `controller/request/` and `controller/response/`, but nothing else from the HTTP layer: no Express types, middleware, controllers, request filters or validators, and no `sendError`. Throw an error from `src/errors/` and let the controller map it to a status. ESLint enforces this for `src/service/`.

For picking an error status, see the 'Error status codes' table in `docs/content/general/3-system-architecture.md`.

A `POST` that creates a resource answers `201` with the resource. A `POST` that performs an action answers `200` with a typed object or `204`. `DELETE` answers `204` with an empty body. For JSON endpoints, never send a bare primitive or an ad-hoc `{ message }` (only the PEM public-key `GET` endpoints return a plain string).

### Pagination

Every list endpoint answers the standard envelope from `toResponse` (`{ _pagination, records }`) using `parseRequestPagination(req)`. Lists that stay tiny by nature are exempt and return a plain array: `GET /rbac/vocabulary`, `GET /rbac/roles`, `GET /users/{id}/roles`, `GET /terminal-payments/terminals`, `GET /transactions/{id}/invoices` and `GET /users/{id}/deposits` (only deposits in progress).

### Entity Access

**Always use the service's access filter**, never raw `Entity.findOne()`:

```typescript
// ❌ Bypasses soft-delete and POS filtering
const user = await User.findOne({ where: { id } });

// ✅
const user = await User.findOne(UserService.getOptions({ id }));
// Pass allowPos: true for auth flows where POS users are valid
```

A service's `getOptions` is a synchronous static method that builds `FindManyOptions` from one params object without database access. When a filter needs a lookup, the calling instance method resolves it first or the option uses a subquery.

### RBAC Field Gating

Gate response fields in the **controller** (has `req.token.roles`, can strip before `res.json()`):

```typescript
if (!roleManager.can(req.token.roles, 'get', 'relation', 'User', ['email'])) {
  delete response.email;
}
```

### HTTP Methods & State Changes

Use `PUT` when the body holds every editable field and all fields are required, so the request replaces them all. Use `PATCH` when fields can be left out and an omitted field keeps its current value.

State changes follow `POST /{resource}/{id}/{action}`. The response is `200` with the updated resource or `204`. Do not put a state in a `PATCH` body, and do not use `DELETE` unless the resource is removed.

One exception: invoices move `CREATED` -> `SENT` -> `PAID` through `PATCH /invoices/{id}`, because the state is edited together with the other invoice fields. `DELETE /invoices/{id}` cancels an invoice.

### Boundary Rule

**`src/` must never import from `test/`.** Seeders live in `test/seed/`. CLI scripts in `cli/` may import from both.

### Query Parameters

Use the same query parameter names across controllers:

- `fromDate` / `tillDate` — start and end of a date range. Seller payouts match payouts whose period overlaps the range.
- `orderBy` / `orderDirection` — column to sort by and direction (`ASC` or `DESC`).
- `includeDeleted` — include deleted records in addition to non-deleted records.
- `deleted` — filter on only deleted (`true`) or non-deleted (`false`) records.
- `status` — filter on resource status values.

### Entity Relations & Import Cycles

Relations point at the class: `@ManyToOne(() => User)`. Entity imports form cycles, which is harmless because the arrow runs only when TypeORM builds its metadata.

**Exception: an entity that other entities `extend`** (`BaseFile`, `BasePayout`, `Transaction`, `SubTransaction`, `SubTransactionRow`). `extends` needs the base class the moment the subclass loads, so a base class must not import anything that leads back to its subclasses. Its relations name the target as a string and import only the type:

```typescript
import type User from '../user/user';

@ManyToOne('User', { nullable: false })
public createdBy: User;
```

The compiler does not check the string: keep it equal to the property's type. Elsewhere, use a string target only when loading an entity crashes without one (as for `StripePaymentIntent.terminalPayment`).

### JSDoc & Swagger

**`@typedef` JSDoc blocks are load-bearing for Swagger spec generation — never remove them.** Extra prose goes above the `@typedef` line, not as a replacement.

- Money fields use `DineroObject` in requests and responses.
- Dates use ISO 8601 strings.
- A response for one stored entity with an integer id extends `BaseResponse`.
- Write arrays as `Array<T>`.
- Tags are camelCase with one fixed description per tag.

---

## Testing

### Running Tests

```bash
# Full suite (from backend/, or `pnpm backend:test` from root)
pnpm test

# Single file — vitest, not mocha (env vars are critical — without them, tests hit stale local.sqlite)
TYPEORM_CONNECTION=better-sqlite3 TYPEORM_DATABASE=':memory:' TYPEORM_SYNCHRONIZE=true \
  pnpm exec vitest run 'test/unit/controller/foo.ts'
```

Backend tests run on **vitest** (migrated off mocha) — `pnpm exec vitest run '<path>'` for a single file, `pnpm test` / `pnpm run coverage` for the full suite.

### Seeding

**`.seed()`** = bulk anonymous test data. **`.init()`** = named dev data. Both on the same seeder class.

```typescript
// Test seeding — never reuse role names across .seed() calls
const roles = await new RbacSeeder().seed([{ name: 'Test Role', ... }]);

// Production-like RBAC for realistic token testing
await ensureProductionRoles();
const token = signTokenFor(user);
```

### Known test-isolation gap

`test/unit/controller/terminal-payment-controller.ts` passes cleanly in isolation but has been observed failing when run as part of the full suite (some other file's state leaks in — not yet root-caused). If you hit unexplained failures there, try running that file alone before assuming your change broke it.

---

## Do / Don't

| ✅ Do | ❌ Don't |
|-------|---------|
| Return entities from services, DTOs from controllers | Put business rules in controllers |
| Use `UserService.getOptions()` for user lookups | Call `Entity.findOne()` directly |
| Gate fields via `roleManager.can()` in controller | Put RBAC field logic in services or middleware |
| Put seed scripts in `cli/` | Import from `test/` in `src/` |
| Run `pnpm lint` before committing | Remove `@typedef` JSDoc blocks |
| Prefer soft deletion for financial records | Hard-delete audit trail data |
