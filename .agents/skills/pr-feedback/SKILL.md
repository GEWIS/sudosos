---
name: pr-feedback
description: Handle review feedback on a SudoSOS pull request. Use when asked to "go over PR feedback", "handle PR comments" or address review threads (Copilot or human) on a PR in GEWIS/sudosos.
---

# Handle PR feedback

Work through every open review comment on one pull request, fold the fixes into the commits that introduced the problems, verify, force-push, and resolve the Copilot threads.

Uses only `git` and the `gh` CLI, so it works without a GitHub MCP server. If the user gave no PR number, find the PR for the current branch:

```bash
gh api "repos/GEWIS/sudosos/pulls?head=GEWIS:$(git branch --show-current)&state=open" --jq '.[] | "\(.number) \(.base.ref) \(.title)"'
```

Note the PR's base branch (`develop` or `next`). It decides the reply rules in step 7.

## 1. Sync the branch

```bash
git switch <branch> && git pull --rebase
```

## 2. Read all feedback

Review threads, with the node IDs you need to resolve them later:

```bash
gh api graphql -F owner=GEWIS -F name=sudosos -F number=<PR> -f query='
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) {
        nodes {
          id isResolved isOutdated path line
          comments(first: 20) { nodes { author { login } body url } }
        }
      }
    }
  }
}' --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)'
```

Also read review summaries and plain PR comments, which are not threads:

```bash
gh api "repos/GEWIS/sudosos/pulls/<PR>/reviews?per_page=100" --jq '.[] | select(.body != "") | "\(.user.login) [\(.state)]: \(.body)"'
gh api "repos/GEWIS/sudosos/issues/<PR>/comments?per_page=100" --jq '.[] | "\(.user.login): \(.body)"'
```

Copilot's author login starts with `copilot` (for example `copilot-pull-request-reviewer`). Everyone else is a human reviewer.

## 3. Triage each comment critically

Copilot can hallucinate or give bad advice. Check each claim against the code before acting.

- **Valid and useful:** apply the fix.
- **Wrong or hallucinated:** ignore it.
- **Nitpick but correct:** apply if trivial, skip if noisy.
- **Out of scope:** skip pre-existing patterns unrelated to this PR.

## 4. Fold fixes into the original commits

Never add a `fix: apply PR review feedback` commit. Amend the commit that introduced the problem, so the PR still reads as a clean story (see "Commit history philosophy" in `AGENTS.md`):

```bash
git add <files>
git commit --fixup=<target-commit-sha>
GIT_SEQUENCE_EDITOR=true git rebase --autosquash --autostash <target-commit-sha>~1
```

## 5. Verify the area you touched

- `apps/`, `packages/`, `e2e/`, `specs/`: `pnpm check:changed` (runs `pnpm check` when needed)
- `backend/`: `pnpm backend:lint && pnpm --filter sudosos-backend exec tsc --noEmit`
- legacy `frontend/`: `pnpm frontend:lint && pnpm --filter sudosos-dashboard exec vue-tsc --noEmit -p tsconfig.app.json`

## 6. Force-push

```bash
git push --force-with-lease
```

## 7. Close the loop

**Copilot threads:** resolve every one after triage, whether you fixed it, judged it wrong or skipped it. Never reply to Copilot. Resolve each thread by its node ID from step 2:

```bash
gh api graphql -f query='mutation { resolveReviewThread(input: { threadId: "<THREAD_NODE_ID>" }) { thread { isResolved } } }'
```

**Human reviewers:** leave their threads open; the reviewer resolves them.

- PR based on `develop`: do not reply. The AI Contribution Policy applies, so give the user a list of which comments you addressed and how, for them to answer in their own words.
- PR based on `next`: the AI Contribution Policy does not apply, so you may reply to each human comment yourself, saying what changed. Use `gh api -X POST repos/GEWIS/sudosos/pulls/<PR>/comments/<comment_id>/replies -f body='...'` with the numeric comment ID from `gh api repos/GEWIS/sudosos/pulls/<PR>/comments`.

End with a short summary for the user: what you fixed and in which commit, what you skipped and why, and which threads you resolved.
