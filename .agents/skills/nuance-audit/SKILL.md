---
name: nuance-audit
description: Run the Stage A Nuance Auditor on a draft SudoSOS slice spec (specs/<app>/<slice>.md) and fold its findings into the spec. Use before opening any Stage A spec PR on next.
---

# Nuance audit for a Stage A spec

1. Start a **fresh, read-only** subagent or session that shares no history with whoever wrote the spec. Give it the prompt under "Prompt" in [`docs/nuance-auditor-prompt.md`](../../../docs/nuance-auditor-prompt.md) and the spec path. In Claude Code, the `nuance-auditor` subagent does this for you.
2. Check each finding's `file:line` evidence yourself. Drop any you cannot confirm.
3. Fold every confirmed finding into the spec.
4. Log backend bugs it found in `specs/BACKEND_ISSUES.md` (descriptive `BE-*` keys), and reference them from the spec.
5. Copy the 3 to 5 Maintainer Nuance Questions into section 5 of the spec ([SLICE_TEMPLATE.md](../../../specs/SLICE_TEMPLATE.md)).
6. Run `pnpm check:changed` (the ledger check runs as part of `pnpm check`).
