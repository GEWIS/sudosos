# Documentation writing checklist

Use this checklist when editing docs in `docs/content/`.

## Style

- Write short sentences in British English.
- Start with facts. Avoid filler (for example: “robust”, “comprehensive”, “this document explains…”).
- Prefer concrete nouns: name the controller/service/entity you mean.
- Use the same term everywhere (e.g. “point of sale”, “transaction”, “transfer”).

## Structure

- Say in one or two sentences at the top what the subject is.
- One idea per paragraph. Use lists when it scans better.
- Leave out “After reading this page” lines and “Next pages” lists. The sidebar shows the pages.

## Topic pages

Each topic has one page in `docs/content/topics/`, with these parts in this order. [Payment requests](./topics/payment-requests.md) is an example.

1. **Title and introduction**: one or two sentences that say what it is.
2. **What it is**: the model, with a table of the states if there are any.
3. **Rules**: what is and is not allowed, grouped by what someone does.
4. **Why it works this way**: only for rules that could surprise someone.
5. **Where the code is**: a table of files and a link to the API docs.

Add a new page to `docs/content/general/sidebar.ts`.

## Keeping the docs small

- **One home per rule.** Other pages link to it.
- **Change before you add.** Edit the sentence that states the rule instead of adding one next to it.
- **Limits.** A topic page has about 800 words, Core Concepts at most 1200. A page that is too long loses text or becomes two topics.
- **Leave out** endpoint lists, field lists, lists of error codes, lists that copy the code, plans and history. Name an error code only when it explains a rule.
- **A new topic gets a new page**, not a new section in Core Concepts.
- **Same PR.** Code that changes a rule changes its page.
- **Fix wrong claims.** If you find one, correct or remove it in the same PR.

## Correctness

- Tie claims to something verifiable in the “Where the code is” table (or inline when needed):
  - a file path (`src/service/transaction-service.ts`)
  - an entity (`Balance`, `Invoice`)
  - an endpoint (`POST /transactions`), when it clarifies a single rule
- If you are not sure, check the code before writing the claim.

## Examples and code

- Avoid template code that does not exist in this repo.
- Prefer links to Swagger/TypeDoc over copying large snippets.
- If an example is needed, keep it small and explain what it proves.

## Diagrams

- Only keep diagrams that add new understanding.
- Prefer one diagram per page, maximum.
- Avoid HTML in Mermaid labels; keep node ids simple.
