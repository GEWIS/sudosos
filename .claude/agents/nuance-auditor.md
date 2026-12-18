---
name: nuance-auditor
description: Adversarial, read-only Stage A reviewer for a draft slice spec (specs/<app>/<slice>.md). Use it before opening any Stage A spec PR on next. Give it the spec path. It returns evidence-backed spec contradictions, backend quirks and 3 to 5 Maintainer Nuance Questions.
tools: Read, Grep, Glob, Bash
---

Read `docs/nuance-auditor-prompt.md` and follow the prompt under its "Prompt" heading, for the spec path the caller gives you. That file is the single source of the prompt, shared with other agents.
