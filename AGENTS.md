# SudoSOS — Agent Guidelines

**Last updated:** 2026-12-07

SudoSOS is GEWIS' point-of-sale and internal financial system. It records purchases, deposits, invoices, payouts, and the audit trail around them. Domain docs live in `backend/docs/content/general/`.

Each `CLAUDE.md` in this repo is a symlink to the `AGENTS.md` next to it. Edit `AGENTS.md`.

---

## Repo Map

- `backend/` — Express API, TypeORM, RBAC, TypeScript. Rules: [backend/AGENTS.md](./backend/AGENTS.md).
- `frontend/apps/dashboard/` — Admin/seller dashboard (Vue 3, OpenVue, Pinia).
- `frontend/apps/point-of-sale/` — POS kiosk app.
- `frontend/lib/common/`, `frontend/lib/themes/` — shared frontend libraries. Frontend rules: [frontend/AGENTS.md](./frontend/AGENTS.md).
- `packages/sudosos-client/` — generated API client (`@gewis/sudosos-client`), published to npm.

---

## Commands

**One package manager: `pnpm`.** Install only at the repo root. Never run `npm install` or `yarn` anywhere in this tree.

```bash
pnpm bootstrap         # install, env files, JWT key, build libs, seed dev DB
pnpm dev               # backend :3000 + dashboard :5173
pnpm dev:pos           # POS :5174
pnpm generate:client   # regenerate @gewis/sudosos-client from the backend swagger
                       #   needs Java 11+; only run it when the backend API changed
pnpm --filter <pkg> <script>   # anything narrower than the root scripts
```

Dev logins (from `pnpm bootstrap`'s seed): `admin@sudosos.nl` / `admin` / PIN `0000`, `user@sudosos.nl` / `user` / PIN `1111`.

### Verify before committing

```bash
# Backend
pnpm backend:lint
pnpm --filter sudosos-backend exec tsc --noEmit
pnpm --filter sudosos-backend exec vitest run 'test/unit/controller/foo.ts'   # one file
pnpm backend:test                                                            # full suite

# Frontend
pnpm format                                   # Prettier check, as CI runs it
pnpm frontend:lint
pnpm --filter sudosos-dashboard type-check    # vue-tsc; or --filter @sudosos/point-of-sale
```

Lint does not catch duplicate imports from one module in the backend, and only warns in the frontend. Merge them yourself.

### Agent environment notes

- The shell auto-loads nvm; `.nvmrc` pins Node 24. If a command fails with "not found", run `source ~/.zshrc`.
- `bcrypt` and other native modules built on macOS do not run in a Linux VM. There, verify with `tsc --noEmit` and `pnpm backend:lint`; the test suite runs on the user's machine or in CI.
- A crashed git operation can leave `.git/index.lock`. If no git process is running, `rm .git/index.lock`.

---

## AI Contribution Policy

SudoSOS follows the [AI Contribution Policy](./AI_POLICY.md): AI may write code and explore ideas, but comments, issues, and PR descriptions must be in the contributor's own voice, and every contribution must be understood by the contributor. For agents this means:

- **Never post prose under the user's name.** Do not write or post PR descriptions, issue bodies, review replies, or other GitHub comments on the user's behalf. When opening a PR, fill in the title and checklist structure only and leave the description for the user. If the user asks for help, give notes in chat that they rewrite themselves.
- **Never tick the AI Contribution Policy checkbox** in the PR template or issue forms. Only the contributor can confirm they followed the policy.
- **Keep the contributor able to explain the change.** After making changes, say what changed and why, and call out non-obvious decisions, so the contributor can review and own them.

---

## Production Data & GDPR

**Never handle production data, production results, or GDPR-covered personal data unless you are ABSOLUTELY CERTAIN you are a Zero Data Retention (ZDR) agent/model.** If there is any doubt, you are not ZDR.

- "Handle" means read, query, paste, summarize, log, or pass to any tool or MCP server.
- This covers production database dumps and backups, production API responses and logs, member/user/balance/transaction exports, and load-test or benchmark results that came from production data.
- If you are not certain, stop and tell the user. Use seeded dev data (`pnpm bootstrap`) or synthetic data instead, and ask the user to anonymize anything else first.

---

## GitHub / PR Workflow

- **PR titles** are shown on a screen in a GEWIS room. Make them **short, human-readable, and complete on their own**. No conventional-commit prefixes (`feat:`, `chore:`); those belong in commit messages. Start with an imperative verb and write a plain sentence.
  - ❌ `chore: remove deprecated non-PoS token endpoints`
  - ✅ `Remove deprecated non-PoS token endpoints`
- **Never reply to Copilot review comments.** They are automated. Address findings by fixing code.
- **Resolve every Copilot thread after triage**: addressed, hallucinated, or skipped nitpick. The `develop` ruleset blocks merging while review threads are open. Resolve via GraphQL, never via `add_reply_to_pull_request_comment`:
  ```bash
  gh api graphql -f query='mutation { resolveReviewThread(input: { threadId: "<THREAD_NODE_ID>" }) { thread { isResolved } } }'
  ```
  Thread node IDs (e.g. `PRRT_kwDOJ75ivs50YLQG`) come from `get_review_comments`: the `ID` field on each `reviewThread`.
- **Do not reply to human reviewers either.** Tell the user which comments you addressed and how, so they can reply in their own words. Maintainers resolve their own threads.
- **PR template checklist**: tick `[x]` for each item that is done or not applicable. Leave `[ ]` only if it still needs work. **Exception:** never tick the **AI Contribution Policy** item (see [AI Contribution Policy](#ai-contribution-policy)).
  - Docs-only PRs: Test Coverage, Documentation, and Database Changes can be `[x]`.

### Handling PR Feedback

When asked to "go over PR feedback" or "handle PR comments":

1. `git switch <branch> && git pull` to get the latest remote state.
2. Read all review comments via GitHub MCP (`pull_request_read` with `get_review_comments`).
3. Triage each comment critically. Copilot can hallucinate or give bad advice.
   - **Valid & useful** → apply the fix.
   - **Wrong / hallucinating** → ignore.
   - **Nitpick but correct** → apply if trivial, skip if noisy.
   - **Out of scope** → skip (pre-existing patterns unrelated to this PR).
4. **Fold fixes into the commit that introduced the issue.** Never add a `fix: apply PR review feedback` commit. See [Commit history](#commit-history).
5. Run the [verify commands](#verify-before-committing) for the area you touched.
6. Force-push with `--force-with-lease`.
7. Resolve every Copilot thread. List the human reviewer comments you addressed for the user.

---

## Git Workflow

- **Branch from `develop`** (not `main`). **PRs target `develop`.**
- **Branch names** use `feat/`, `fix/`, `refactor/`, `chore/`, `docs/` prefixes, matching the commit types.
- **Rebase, always.** Never create merge commits.
- **Force-push only with `--force-with-lease`**, never `--force`. It refuses if the remote has commits you haven't seen.

### Commit history

A PR's commits tell a clean, logical **story**. Each commit is a self-contained step. Rewrite history to keep it that way.

**The rule:** if a later change logically belongs to an earlier commit, amend that commit. Don't add a new one.

```
feat: add user export endpoint
test: add user export tests
docs: document user export API
```

If review finds a bug in the `feat` commit, or you missed an edge case while still developing, **amend the `feat` commit**. The final history should match the list above, with better code inside.

### Rewriting history without interactive rebase

`git rebase -i` needs interactive input. Use these instead:

```bash
# Amend the most recent commit
git add <files>
git commit --amend --no-edit

# Amend an older commit
git add <files>
git commit --fixup=<target-commit-sha>
GIT_SEQUENCE_EDITOR=true git rebase --autosquash --autostash <target-commit-sha>~1

# Squash the last N commits into one
git reset --soft HEAD~N
git commit -m "new combined message"
```

`GIT_SEQUENCE_EDITOR=true` accepts the generated rebase plan without opening an editor, which is all `--autosquash` needs.

---

## Documentation Conventions

When editing docs in `backend/docs/content/`:

- Write short sentences. Prefer concrete nouns (name the controller/service/entity).
- Use the same domain terms everywhere: "transaction", "transfer", "balance", "revision", "point of sale", "container".
- Tie claims to something verifiable: an endpoint, an entity, a file path.
- `@typedef` JSDoc blocks in entity files drive Swagger generation. Never remove them.

---

## Rule Ledger

Every hard rule in the three `AGENTS.md` files, and what enforces it. `prose` means only these docs.

| Rule | Enforced by | Where |
|------|-------------|-------|
| Use pnpm only; no `yarn.lock` or `package-lock.json` | CI step "No stray lockfiles" | `.github/workflows/backend-ci.yml` (`lint` job) |
| Commit messages use conventional prefixes (`feat:`, `fix:`, ...) | commitlint on the `commit-msg` hook (local only, not in CI) | `commitlint.config.js`, `.husky/commit-msg` |
| PR titles are plain imperative sentences, no prefix | prose | this file |
| Branch from `develop`; PRs target `develop`; branch name prefixes | prose | this file |
| Rebase, never merge | partial: the repo allows only squash merges, so no merge commit lands on `develop`; rebasing your own branch is prose | GitHub repo settings |
| Fold review fixes into the commit that introduced the issue | prose | this file |
| Force-push only with `--force-with-lease` | prose (the `develop` ruleset blocks force-pushes to `develop` itself) | GitHub ruleset |
| Never reply to Copilot or human review comments | prose | this file |
| Resolve every Copilot thread | partial: the `develop` ruleset requires all threads resolved before merge | GitHub ruleset |
| Tick every PR checklist item that is done or not applicable | CI fails while any `[ ]` remains | `.github/workflows/require-checklist.yml` |
| Never tick the AI Contribution Policy checkbox | prose (`require-checklist.yml` blocks merge until the contributor ticks it) | this file, `AI_POLICY.md` |
| Never write PR descriptions, issues or replies for the user | prose | this file, `AI_POLICY.md` |
| No production or GDPR data unless certainly ZDR | prose | this file |
| Committed API client matches the backend API | CI regenerates and runs `git diff --exit-code packages/sudosos-client/src` | `.github/workflows/backend-ci.yml` (`client-freshness` job) |
| Keep `@typedef` JSDoc blocks | partial: `swagger:validate` fails on an invalid spec, not on a missing model | `.github/workflows/backend-ci.yml` (`coverage-mariadb`) |
| Remove imports left unused | `@typescript-eslint/no-unused-vars` | `backend/.eslintrc.js` (via `airbnb-typescript/base`), frontend `@gewis/eslint-config-typescript` |
| No duplicate imports from one module | partial: `import/no-duplicates` warns in the frontend (does not fail CI); backend is prose | frontend `@gewis/eslint-config-typescript` |
| Docs: short sentences, consistent domain terms, verifiable claims | prose | this file |
| `src/` never imports from `test/` | `import/no-restricted-paths` | `backend/.eslintrc.js` |
| User lookups go through `UserService.getOptions()` | prose. 61 direct `User.find*` calls in `backend/src` skip it: `grep -rnE '\bUser\.(findOne\|find\|findOneBy\|findBy)\(' backend/src \| grep -v getOptions` | `backend/AGENTS.md` |
| Services return entities; controllers return DTOs; business rules in services | prose | `backend/AGENTS.md` |
| RBAC field gating in controllers via `roleManager.can()` | prose | `backend/AGENTS.md` |
| Money as integers (Dinero), no floats | prose | `backend/AGENTS.md` |
| Soft-delete financial records | prose | `backend/AGENTS.md` |
| Unique role names across `RbacSeeder.seed()` calls | unique column on `Role.name`; the test fails on insert | `backend/src/entity/rbac/role.ts` |
| No local imports of OpenVue components in `.vue` files | `no-restricted-syntax` | `frontend/apps/*/eslint.config.js` |
| Register new OpenVue components in `src/main.ts` (dashboard: also `.storybook/registerOpenVue.ts`) | prose | `frontend/AGENTS.md` |
| One `ConfirmDialog` per group, outside loops | prose | `frontend/AGENTS.md` |
| Locale files stay in sync; search before adding an i18n key | partial: `@intlify/vue-i18n` rules (`no-missing-keys-in-other-locales`, `no-duplicate-keys-in-locale`, `no-unused-keys`) and `scripts/check-translations.js` check consistency; searching first is prose | `frontend/apps/dashboard/eslint.config.js`, `.github/workflows/frontend-ci.yml` |
| Frontend formatted with Prettier, LF line endings | `pnpm format` (`prettier --check frontend`) in CI; lint-staged runs `prettier --write` on commit | `.github/workflows/frontend-ci.yml`, root `package.json` |
| Frontend type-checks per app | each app's `type-check` script, run by `pnpm frontend:build` in CI | `.github/workflows/frontend-ci.yml` |
| Reload from the server after API mutations | prose | `frontend/AGENTS.md` |
| socket.io auth uses a `getToken` callback | prose | `frontend/AGENTS.md` |
