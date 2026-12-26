# Writing code comments

This page is the standard for comments in all of `backend/`: the source, the tests, the CLI scripts and the config files.
After reading it, you know when to write a comment, which syntax to use, and why Swagger blocks look different.

The syntax is [TSDoc](https://tsdoc.org/). The rules on content follow the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html#comments-documentation).
The style rules in the [documentation writing checklist](./documentation-writing.md) also apply to comments.

## Which comment to use

| Comment | Use it for |
|---|---|
| `/** */` above a class, function, property or type | What a caller needs to know. TypeDoc and editors show it. |
| `//` inside the code | Why the implementation works the way it does. |
| `/** */` with `@module` at the top of the file | The module the file belongs to. See [TypeDoc](./typedoc.md). |
| `/** */` with `@typedef` or `@operationId` | The API specification. See [Swagger blocks](#swagger-blocks). |

## What to write

- Explain what the name and the signature do not say: invariants, units, side effects, permission rules, and what happens in edge cases.
- Do not restate the name. `Gets the user` above `getUser` adds nothing, so leave it out.
- A comment is not mandatory. A clear name without a comment is better than a comment without information.
- Explain a domain concept once, on the `@module` page, and point to it with `{@link}`. `src/entity/transactions/transaction.ts` is an example.
- Describe the code as it is now. History belongs in the commit message.

## Syntax

- Start with a sentence that says what the symbol does.
- Write parameters as `@param name - Description`, with the hyphen.
- Do not write types. TypeScript already has them, and a type in a comment goes stale.
- Leave out a `@param` or `@returns` that has nothing to add.
- If you describe one parameter, describe them all. A partial list looks like a mistake. Say something the name does not: the unit, whether a bound is inclusive, what must be loaded, or what happens when it is missing.
- Use `@returns`, not `@return`, and `@inheritDoc`, not `@inheritdoc`.
- Use `@throws` for errors that a caller is expected to handle, and say when they are thrown.
- Link to a symbol in another module with its module name. See [Linking across modules](./typedoc.md#linking-across-modules).

This comment repeats the signature:

```ts
/**
 * Creates a banner from a banner request
 * @param {BannerRequest.model} bannerReq - banner request
 * @returns {Banner.model} - a banner entity created with the banner request
 */
public static asBanner(bannerReq: BannerRequest): Banner
```

This comment says what the signature does not:

```ts
/**
 * Maps a request to an unsaved banner, parsing its ISO 8601 dates.
 * @returns `undefined` if no request is given.
 */
public static asBanner(bannerReq: BannerRequest): Banner
```

## Comments inside code

- Explain why: a constraint, a workaround, an ordering or locking requirement, or a security choice.
- Do not narrate the next line. `// Save the user` above `manager.save(user)` adds nothing.
- Say what breaks if someone changes the code, when that is not obvious.
- Start with a capital letter, unless the first word is an identifier. Use `//`, and put the comment above the code.
- Do not keep commented-out code. Git has the old version.
- Give a reason with every directive: `// @ts-expect-error - <reason>` or `// eslint-disable-next-line <rule> -- <reason>`. Do not use `@ts-ignore`, because it stays silent when the error is gone.
- Link an issue in every `TODO`.
- In tests, keep comments that explain the scenario or an expected number. Arrange, act and assert labels are not needed.

## Swagger blocks

`express-jsdoc-swagger` builds the API specification from two kinds of comments: `@typedef` blocks on models, and blocks with an `@operationId` on controller methods.
These blocks are code. The generated client depends on them, so the syntax rules above do not apply to them:

- Types are required: `@property {string} name.required - The name of the banner`.
- Responses use `@return` by convention, one per status code: `@return {BannerResponse} 200 - The requested banner`.
- Parameters state their location: `@param {integer} id.path.required - The id of the banner`.

Put extra explanation above the first tag. Never remove a `@typedef` block.

A change to one of these blocks changes the API. Run `pnpm swagger` in `backend/` and check the difference in `out/swagger.json`.

## What the linter checks

`pnpm lint` checks the syntax rules in `src/` and `test/` with `eslint-plugin-jsdoc`:

- no types
- a description after every `@param` and `@returns`
- the hyphen after a `@param` name
- `@param` names that match the signature
- `@returns` and `@inheritDoc` instead of `@return` and `@inheritdoc`
- aligned asterisks

It skips Swagger blocks. A second rule reports comments that only restate the name. It cannot skip single blocks, so it does not run on controllers, entities, `src/helpers/pagination.ts` and `test/unit/entity/transformer/test-model.ts`.
If you add a Swagger block to another file, add that file to the `ignores` of this rule in `eslint.config.mjs`.

It also reports `@ts-ignore`, a `@ts-expect-error` without a description, and an `eslint-disable` that is no longer needed.
It does not check that an `eslint-disable` gives a reason. `cli/` and the config files are not linted.

The linter does not require comments. Whether a comment is useful is up to you and the reviewer.
