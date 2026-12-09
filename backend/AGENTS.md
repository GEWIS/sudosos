# SudoSOS Backend — Agent Guidelines

**Last updated:** 2026-12-07

Backend-specific patterns. Repo-wide rules, verification commands and the Rule Ledger live in [../AGENTS.md](../AGENTS.md).

---

## Domain Recap

Full documentation lives in `docs/content/general/`. This section is a cheat sheet.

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
│   ├── rbac/                 # Roles, permissions, enforcement helpers
│   ├── gewis/                # GEWIS-specific integration (LDAP, JWTs, MemberUser)
│   ├── migrations/           # TypeORM migrations
│   ├── start/                # Swagger/OpenAPI generation entry point
│   └── ...                   # helpers, middleware, mailer, notifications, subscriber, workers, ...
├── test/
│   ├── unit/                 # Unit tests per src/ area
│   ├── integration/          # End-to-end style tests against a real app instance
│   ├── helpers/              # Shared test utilities
│   ├── setup.ts              # Global test setup (picks the test database)
│   └── seed/                 # Test fixtures & seeders (not production code)
├── cli/                      # CLI entry points (seed, dev-seed, stripe-terminal)
└── Dockerfile
```

Run `pnpm <script>` from `backend/`, or `pnpm --filter sudosos-backend <script>` from the repo root.

---

## Architecture Conventions

### Request Lifecycle

Middleware (auth) → Controller (RBAC, HTTP translation) → Service (business rules) → Entity (persistence)

**Controllers stay thin.** Business rules belong in services.

### Service ↔ Controller Contract

Services return **entities** (or `[entities, count]` for lists). Controllers convert to response DTOs:

```typescript
const [foos, count] = await fooService.listFoos();
res.json(toResponse(foos.map(FooService.asFooResponse), count, pagination));
```

### Entity Access

**Always use the service's access filter**, never raw `Entity.findOne()`:

```typescript
// ❌ Bypasses soft-delete and POS filtering
const user = await User.findOne({ where: { id } });

// ✅
const user = await User.findOne(UserService.getOptions({ id }));
// Pass allowPos: true for auth flows where POS users are valid
```

Existing code does not always follow this (see the Rule Ledger in [../AGENTS.md](../AGENTS.md)). Do not copy those call sites.

### RBAC Field Gating

Gate response fields in the **controller** (has `req.token.roles`, can strip before `res.json()`):

```typescript
if (!roleManager.can(req.token.roles, 'get', 'relation', 'User', ['email'])) {
  delete response.email;
}
```

### Boundary Rule

`src/` never imports from `test/`; ESLint enforces it. Seeders live in `test/seed/`. Scripts in `cli/` may import from both.

### JSDoc & Swagger

`@typedef` JSDoc blocks drive Swagger spec generation. Never remove them. Extra prose goes above the `@typedef` line, not in place of it.

---

## Testing

### Running Tests

```bash
pnpm test                                          # full suite (`pnpm backend:test` from root)
pnpm exec vitest run 'test/unit/controller/foo.ts' # single file
```

`test/setup.ts` switches to an in-memory SQLite database (`better-sqlite3`, `:memory:`, synchronize) unless `TYPEORM_CONNECTION` is set to another driver or `SKIP_SQLITE_DEFAULTS=true`. A default `backend/.env` leaves `TYPEORM_CONNECTION` unset, so no env vars are needed.

### Seeding

**`.seed()`** = bulk anonymous test data. **`.init()`** = named dev data. Both on the same seeder class.

```typescript
// Test seeding — never reuse role names across .seed() calls (Role.name is unique)
const roles = await new RbacSeeder().seed([{ name: 'Test Role', ... }]);

// Production-like RBAC for realistic token testing
await ensureProductionRoles();
const token = signTokenFor(user);
```

### Known test-isolation gap

`test/unit/controller/terminal-payment-controller.ts` passes in isolation but has failed as part of the full suite. Another file's state leaks in; the cause is unknown. If it fails, run that file alone before assuming your change broke it.

---

## Do / Don't

| ✅ Do | ❌ Don't |
|-------|---------|
| Return entities from services, DTOs from controllers | Put business rules in controllers |
| Use `UserService.getOptions()` for user lookups | Call `Entity.findOne()` directly |
| Gate fields via `roleManager.can()` in controller | Put RBAC field logic in services or middleware |
| Prefer soft deletion for financial records | Hard-delete audit trail data |
