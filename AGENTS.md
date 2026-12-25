# SudoSOS — Claude Code Guidelines

**Last updated:** 2026-12-25

**Monorepo layout:**
- `backend/` — Express API, TypeORM, RBAC, TypeScript.
- `frontend/apps/dashboard/` — Admin/seller dashboard (Vue 3, OpenVue, Pinia).
- `frontend/apps/point-of-sale/` — POS kiosk app.
- `frontend/lib/common/`, `frontend/lib/themes/` — shared frontend libraries.
- `packages/sudosos-client/` — generated API client (`@gewis/sudosos-client`), published to npm.

> **SudoSOS v2 (`next` trunk):** New React 19 frontend work lives in `apps/{wallet,pos,backoffice}`, `packages/{api,auth,ledger,ui,i18n,eslint-config}`, `specs/`, and `e2e/`.
> - **Read [apps/AGENTS.md](./apps/AGENTS.md) and [docs/frontend-architecture.md](./docs/frontend-architecture.md) first.**
> - **Hard quarantine:** Never read, copy, or import anything under legacy `frontend/` when working on `apps/`, `packages/`, or `specs/`.
> - **Branching on `next`:** Branch feature work from `next` (not `develop`) and target PRs at `next`.
> - **Verification:** Run `pnpm check` (typecheck + lint + unit + Storybook a11y), `pnpm build:apps`, and `pnpm verify` (isolated `NODE_ENV=test` RBAC + Scenario CLI + Playwright).
> - **Agent tooling (any agent):** Skills live in [`.agents/skills/`](./.agents/skills/) in the open `SKILL.md` format: `pr-feedback` and `nuance-audit`. Before you finish a turn that changed code, run `pnpm check:changed`, which runs `pnpm check` only when your changes need it. Tool-specific adapters such as `.claude/` only point at these files.
> - **Coordination board:** [SudoSOS v2](https://github.com/orgs/GEWIS/projects/14) (Draft cards, zero issue spam).
> - **No AI Contribution Policy on `next`:** For PRs targeting `next`, agents write the PR description, PR comments and review replies themselves. Remove the AI Contribution Policy item from the PR checklist. This overrides the [AI Contribution Policy](#ai-contribution-policy) section and the reviewer-reply rules under [Handling PR Feedback](#handling-pr-feedback) below. PRs targeting `develop` still follow them, and Copilot threads are still resolved without a reply.

---

## Before you edit

- **Backend:** read [backend/AGENTS.md](./backend/AGENTS.md) first. Its rules are mandatory.
- **Frontend:** read [frontend/CLAUDE.md](./frontend/CLAUDE.md) first.
- **Backend comments** follow [comment-writing.md](./backend/docs/content/comment-writing.md): explain why, never restate the name or narrate the next line, and describe the code as it is now. Lint does not catch all of this.

---

## Quickstart

```bash
pnpm bootstrap      # install, env files, JWT key, build libs, seed dev DB
pnpm dev            # backend :3000 + dashboard :5173
pnpm dev:pos        # POS :5174
```

Dev logins (from `pnpm bootstrap`'s seed): `admin@sudosos.nl` / `admin` / PIN `0000`, `user@sudosos.nl` / `user` / PIN `1111`.

---

## What is SudoSOS?

SudoSOS is GEWIS' point-of-sale and internal financial system. It records purchases, deposits, invoices, payouts, and the audit trail around them. Full domain documentation lives in `backend/docs/content/general/`.

---

## AI Contribution Policy

SudoSOS follows the [AI Contribution Policy](./AI_POLICY.md): AI may write code and explore ideas, but GitHub comments, issues, and PR descriptions must be in the contributor's own voice, and every contribution must be understood by the contributor. For agents this means:

- **Never post prose under the user's name.** Do not write or post PR descriptions (`# Description`), issue bodies, review replies, or other GitHub comments on the user's behalf. When opening a PR, fill in the title, checklist structure, and optionally the collapsed `<details><summary>AI summary (optional)</summary>` block in `.github/PULL_REQUEST_TEMPLATE.md` with concise factual notes (what changed, key files, verification run). Always leave `# Description` for the user to write in their own voice. If the user asks for help, give notes in chat that they rewrite themselves.
- **Never tick the AI Contribution Policy checkbox** in the PR template or issue forms. Only the contributor can confirm they followed the policy.
- **Keep the contributor able to explain the change.** After making changes, say what changed and why, and call out non-obvious decisions, so the contributor can review and own them.

---

## Production Data & GDPR

**Never handle production data, production results, or GDPR-covered personal data unless you are ABSOLUTELY CERTAIN you are a Zero Data Retention (ZDR) agent/model.** If there is any doubt, you are not ZDR.

- "Handle" means read, query, paste, summarize, log, or pass to any tool or MCP server.
- This covers production database dumps and backups, production API responses and logs, member/user/balance/transaction exports, and load-test or benchmark results that came from production data.
- If you are not certain, stop and tell the user. Use seeded dev data (`pnpm bootstrap`) or synthetic data instead, and ask the user to anonymize anything else first.

---

## Backend changes: next first

The backend is built for the `next` frontend first. When a backend change and the legacy `frontend/` disagree, the backend wins.

- **Design for `next`.** Pick the API, error codes and behavior that suit `apps/` and `packages/`. Do not bend them to keep the legacy `frontend/` working.
- **No backwards compatibility.** No shims, dual paths, deprecated aliases or "legacy" fallbacks in the backend or the API spec, unless the user explicitly asks for one.
- **The legacy frontend gets a fixup.** If a backend change breaks `frontend/`, fix the legacy frontend after the fact (a separate, minimal commit or PR, plus a client regen when the API changed). Do not hold the backend change back for it.

---

## GitHub / PR Workflow

- **PR titles**: PR titles are displayed on a screen in a GEWIS room, so they must be **short, human-readable, and complete on their own**. Do **not** use conventional-commit prefixes (`feat:`, `chore:`, etc.) — those belong in commit messages, not PR titles. Start with an imperative verb and write a plain sentence.
  - ❌ `chore: remove deprecated non-PoS token endpoints`
  - ✅ `Remove deprecated non-PoS token endpoints`
- **Do not reply to Copilot review comments** — they are automated feedback. Address findings by fixing code. Only reply to human reviewers.
- **Resolving Copilot threads**: **Always resolve every Copilot thread after triage** — addressed, hallucination, or skipped nitpick. Copilot is automated noise; we never reply to it, so an open thread communicates nothing and just clutters the review. The [`pr-feedback` skill](./.agents/skills/pr-feedback/SKILL.md) has the `gh` commands to list thread node IDs and resolve them.
- **PR template checklist**: Check each item `[x]` if completed or not applicable. Leave `[ ]` only if it genuinely still needs work. **Exception:** never check the **AI Contribution Policy** item, the contributor checks it themselves (see [AI Contribution Policy](#ai-contribution-policy)).
  - For docs-only PRs: the Test Coverage, Documentation, and Database Changes items can be `[x]` (no new tests needed, docs are the change, no DB migration).

### Handling PR Feedback

When asked to "go over PR feedback" or "handle PR comments", follow the [`pr-feedback` skill](./.agents/skills/pr-feedback/SKILL.md) (load it as a skill if your agent supports `SKILL.md`, or read the file). It uses only `git` and the `gh` CLI. In short:

1. Sync the branch, then read every review thread, review summary and PR comment.
2. Triage each comment critically: Copilot can hallucinate. Fix what is valid, skip what is wrong, noisy or out of scope.
3. Fold each fix into the commit that introduced the problem. Never add a `fix: apply PR review feedback` commit. See [Commit history philosophy](#commit-history-philosophy).
4. Verify the area you touched (including `pnpm --filter sudosos-backend ratchet` for backend), then `git push --force-with-lease`.
5. Resolve every Copilot thread without replying. Leave human threads to the reviewer. On `develop`, do not reply to humans: list for the user which comments you addressed and how, so they can reply in their own words (see [AI Contribution Policy](#ai-contribution-policy)). On `next`, you may reply yourself.

---

## Git Workflow

- **Always branch from `develop`** (not `main`).
- **PR base branch**: Always `develop`.
- **Branch naming**: `feat/`, `fix/`, `refactor/`, `chore/`, `docs/` prefixes matching semantic commits.
- **Commit messages**: Use semantic prefixes (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, etc.).
- **Rebase, always.** Never merge commits. Rebase is the only true git approach.

### Commit history philosophy

A PR's commit history should tell a clean, logical **story**. Each commit is a self-contained, purposeful step. History can and should be rewritten to maintain this.

**The rule:** if a later change logically belongs to an earlier commit, amend that commit — don't add a new one.

Example of a **clean** PR history:
```
feat: add user export endpoint
test: add user export tests
docs: document user export API
```

If PR review finds a bug in the `feat` commit, or you realize you missed an edge case — **amend the `feat` commit**, don't append `fix: address PR feedback`. The final history should look identical to the list above, just with better code inside.

Same principle applies during development: if you wrote a `feat` commit, then a `test` commit, then realize the `feat` commit has a bug — go back and fix it in the `feat` commit, not as a new commit.

### Rewriting history without interactive rebase

Since `git rebase -i` requires interactive input, use these non-interactive patterns:

**Amend the most recent commit:**
```bash
git add <files>
git commit --amend --no-edit
```

**Amend an older commit (e.g. 3 commits back):**
```bash
# 1. Create a fixup commit
git add <files>
git commit --fixup=<target-commit-sha>

# 2. Auto-squash it into the target commit
GIT_SEQUENCE_EDITOR=true git rebase --autosquash --autostash <target-commit-sha>~1
```

The `GIT_SEQUENCE_EDITOR=true` trick skips the interactive editor — it accepts the auto-generated rebase plan as-is, which is exactly what `--autosquash` needs.

**Squash all commits into one:**
```bash
git reset --soft HEAD~N   # undo N commits, keep changes staged
git commit -m "new combined message"
```

### Force-push safely

**Always use `--force-with-lease`** over `--force`. This flag refuses if the remote has commits you haven't seen, preventing accidental overwrites of others' work.

---

## Environment Setup

**One package manager: `pnpm`.** Install only at the repo root — never run `npm install` or `yarn` anywhere in this tree.

```bash
pnpm install              # root only, once (or via pnpm bootstrap)
pnpm backend:test          # backend full suite
pnpm backend:lint          # backend eslint
pnpm backend:build         # backend tsc
pnpm --filter sudosos-backend ratchet          # compare tech-debt counts with backend/cli/metric-ratchet.json
pnpm --filter sudosos-backend ratchet:update   # lower the baseline after removing debt
pnpm frontend:lint         # all frontend workspaces
pnpm frontend:build        # client + libs + apps, in topo order
pnpm generate:client       # regenerate @gewis/sudosos-client from the current backend swagger
                           #   (needs Java 11+ — only run this when the backend API changed;
                           #   the generated src/ is committed, so day-to-day work never needs Java)
pnpm --filter <pkg> <script>   # anything narrower than the above
```

The shell auto-loads nvm; `.nvmrc` pins Node 24. If a command ever fails with "not found": `source ~/.zshrc`.

---

## Code Quality Checklist

Before committing:

- [ ] Run the linter (`pnpm lint` for the whole repo, or `pnpm backend:lint` / `pnpm frontend:lint`).
- [ ] Check for cascading import cleanup when removing an export (e.g., removing `UserType` from a named import may leave `User` unused too).
- [ ] Watch for duplicate import statements from the same module.
- [ ] Type-check: `pnpm --filter sudosos-backend exec tsc --noEmit` (backend) or `pnpm --filter sudosos-dashboard exec vue-tsc --noEmit -p tsconfig.app.json` (frontend apps — swap the filter for `@sudosos/point-of-sale` as needed).
- [ ] Backend: run `pnpm --filter sudosos-backend ratchet`. CI fails if a tech-debt count goes **up** and also if it goes **down** without a baseline update. If you removed debt (for example, moved a raw `User` lookup onto `UserService.getOptions()`), run `ratchet:update` and commit the new `metric-ratchet.json` in the same commit. If two open PRs both lower a count, the one that merges second has to rebase and run `ratchet:update` again.

---

## Agent Environment Notes

### What works

- `pnpm` (the only package manager in this repo)
- `git push` / `git fetch` / `git clone`
- `pnpm lint` (ESLint, backend + frontend)
- `pnpm format` / `pnpm format:fix` (Prettier, frontend)
- `pnpm --filter <pkg> exec tsc --noEmit` / `vue-tsc --noEmit`
- `pnpm backend:test` (backend full suite)

### Native modules

- **`bcrypt` and other native modules** compiled for macOS cannot run in a Linux VM environment.
  - **Workaround**: Use `tsc --noEmit` and `pnpm backend:lint` for verification. Full test suite must run on your machine or in CI.

### Stale `.git/index.lock`

If a previous git operation crashed, `.git/index.lock` blocks all git commands. Recovery:

```bash
rm .git/index.lock
```

Safe to remove if no git process is running.

---

## Documentation Conventions

When editing docs in `backend/docs/content/`:

- Write short sentences. Prefer concrete nouns (name the controller/service/entity).
- Use the same domain terms everywhere: "transaction", "transfer", "balance", "revision", "point of sale", "container".
- Tie claims to something verifiable: an endpoint, an entity, a file path.
- **`@typedef` JSDoc blocks are load-bearing for Swagger generation** — never remove them from entity files.

---

## Backend-Specific Patterns

See **[backend/CLAUDE.md](./backend/CLAUDE.md)** for:

- Domain model recap (with links to full docs)
- Architecture conventions (service layer, controller layer, entity access, RBAC)
- Testing patterns (env vars, seeding, known failures)
- JSDoc & Swagger conventions
- CLI entry points and the `src/` → `test/` import rule
- Redis/ioredis patterns
- Dockerfile best practices
- Domain-specific gotchas

## Frontend-Specific Patterns

See **[frontend/CLAUDE.md](./frontend/CLAUDE.md)** for:

- Vue composable and component patterns
- OpenVue conventions (global registration, confirm dialogs)
- Pinia store patterns and API client bumps
- i18n/locale handling
- WebSocket token management
- Prettier & `.editorconfig` line-ending pitfalls
- View mode toggle pattern
