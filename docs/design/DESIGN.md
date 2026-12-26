# SudoSOS design charter

Start with the task. Who is using this screen, what do they need to know before acting, and what would a mistake cost? Use those answers to choose the layout. The [slice spec](../../specs/) owns screen content, defaults, business rules and acceptance scenarios. The [UI package](../../packages/ui/) and its Storybook stories own tokens, sizing and component behavior.

## Choose density by context

| App | Design for | Tradeoff |
| --- | --- | --- |
| Wallet | One-handed use on a phone, often for a quick check | Put the answer and the next action within easy reach. Keep secondary tasks out of the way. On desktop, limit reading width unless the task benefits from comparison. |
| POS | Repeated taps at a busy till | Preserve familiar positions and large touch targets. Keep the operator's context visible. When a state changes, explain what is blocked without moving the controls under someone's finger. |
| Backoffice | Frequent keyboard use and comparison across many records | Use the available width. Align columns, keep filters and selection in context, and preserve the user's place on return. Redesign freely when it saves work. |

For example, an invoice queue should let a treasurer compare due dates and totals down a column. A card per invoice would make that harder. At narrow widths, keep the identifying fields and actions visible and move secondary fields into details.

## Group by task

- Give the page a clear heading. Make the most important value or decision easy to find before adding labels, badges or supporting copy.
- Never put subtext under the page title (the hero). No tagline, account type or explanation under it: the content says it. `PageHeader` has no `description` for this reason. A notice the person must act on, such as an inactive account, is an `Alert`, not subtext.
- Use cards for distinct groups of work. Align adjacent edges and match padding, outlines and corner radii. Use less space within a group than between groups. Separate rows with spacing or fine rules, not nested cards.
- Give each task one primary action. Reveal less common controls when needed, but keep consequences, restrictions and recovery visible. Remove copy and decoration that repeat information. Use a badge only when it helps someone scan for a meaningful distinction.

Keep seller and container structure in seller tools. Buyer receipts show what the person bought in one product list with quantities, prices and a total. Show the configured purchase context once, for example “BAC Borrel” or “BAC Verkoop”.

## Share a visual language

- Use the SudoSOS wordmark and official GEWIS crest in the app shell. Keep navigation and utilities predictable. Use the shared brand assets rather than redrawing them.
- Frame every wallet and backoffice page in `PageShell` (`@sudosos/ui`): the shell fills the viewport (`h-dvh`), pins the nav (`Topbar`) at the top and footer (`AppFooter`) at the bottom, and scrolls only the content inside `<main>`. The document itself does not scroll. On phone layouts (`< 48rem`), when the page is scrollable, scrolling down hides the top nav and shows the footer, and scrolling up hides the footer and shows the top nav; wider layouts keep both pinned. Full-screen experiences without nav or footer (such as SudoSOS Wrapped) are explicit exceptions.
- Compose `@sudosos/ui` before adding components. Keep single-use compositions in the feature. When another slice needs the same behavior, extract it into the UI package with Storybook interaction and accessibility coverage.
- Use semantic Tailwind tokens across all eight GEWIS themes, in light and neutral charcoal dark modes. Reserve brand emphasis for navigation and primary actions. A negative value is not an error. Pair status color with understandable text, never a raw enum or color alone.
- Title every card with `CardTitle` and its defaults: bold, uppercase, left-aligned, 18px, slightly wide tracking, in the `accent-text` token (GEWIS red in the default theme). Uppercase comes from CSS, so write translations in normal case. `accent-text` passes WCAG AA against the card and page backgrounds in all eight themes and both modes, which `primary` does not (for example lime in boom-mango), so do not swap it for `primary`. Keep the title smaller than the figure it labels, such as the hero balance, and do not restyle it per screen.
- Use the system font, tighter tracking for large headings and normal tracking for body copy. Format currency with `Money`. Keep signs and units readable, use tabular digits and right-align comparable figures.
- Put a status badge right after the page title, through the `badge` slot of `PageHeader`. The `actions` slot is only for buttons.
- Put every action on a record in the page header of its detail page, also when the page has a form. Only the save button stays with its form. There is no `Actions` card and no delete button at the bottom of another card. `DetailPage` (`apps/backoffice/src/lib/`) owns the frame: breadcrumb, `PageHeader`, content and an optional 22rem side rail (`DetailColumns`). It gives each action the default `Button` size and a leading 16px icon, and orders them by `tone`: `safe` (`Download PDF`), `primary` (the main action), `other`, then `destructive` (delete, cancel, deny or reverse).
- A destructive action in a header or a row is `outline` with only its icon in `text-destructive`. The solid `destructive` button is for confirming it in the dialog.
- Label an action with a verb that says what happens, such as `Mark paid`. A label never equals a status.
- Show a backoffice list in a `TableCard` (`apps/backoffice/src/lib/`). It owns the loading rows, empty and failed states, refetch mark and pager. Rows are 44px high, or 56px when a cell holds a button or an image, and a loading row is exactly as high as the row that replaces it. Money and numbers align right. The status column is the last one before the amount or actions, and the actions column is last. A row that opens something has a chevron at its end; the name in it is black and only takes the accent color on hover.
- Every pager reads `Page 1 of 3 (42 total)`, with `Rows per page` offering 20, 50 and 100, and 20 as the default.
- Use `ClearFiltersButton` (`apps/backoffice/src/lib/`) for every button that clears a backoffice list's filters: `outline`, no icon, the same 40px height as the filter fields, at the trailing edge of the filter bar. Keep it in place and disabled while no filter is active. An empty state that offers the same action uses the same button.
- Place standalone card, form, dialog, and receipt footer CTAs at the bottom-right (trailing edge), with supporting hints or saved status on the left. Keep wallet touch targets at least 44 CSS pixels high.
- End a dialog with `DialogFooter`: the way out (`outline`) first, then the action, both at the default `Button` height. It puts them at the right, and stacks them full width with the action on top on a phone. An extra action, such as deleting what the form edits, goes first with `sm:mr-auto`. Use `sticky` when the form is taller than the window.
- Ask before a destructive or far-reaching action with `ConfirmDialog`, never inside the form or row itself. The way out reads `Cancel`, or `Keep …` when the action is itself a cancel ("Cancel request" next to "Keep request"). The confirm button names the action, has no icon, and is the only solid red button (`tone="primary"` when nothing is lost).
- Give ledger rows a consistent 4 rem height, including the first and last rows. Keep 0.75 rem between either edge of the interactive surface and its content. Use that space for hover, press and keyboard focus, and line up labels with the day headings. Use single-line ellipses if a row opens a detail with the full text. Let read-only text wrap and grow past the standard height if it needs more room to stay readable.

## Make state changes clear

- Acknowledge a press immediately. Show progress while work is pending and prevent accidental repeats. A dialog cannot close while its request runs: ignore Escape, the close button and clicks outside, and disable the way out. Keep motion brief and respect reduced motion and transparency preferences.
- SudoSOS Wrapped is the one exception to brief motion: its cards may be loud, colourful and playful. Contrast, touch targets, keyboard use and reduced motion follow this charter there too ([spec](../../specs/wallet/wrapped.md#look)).
- Let content that opens in place unfold, never jump: use `Collapse`. Opening grows the height on a decelerating curve while the content fades in a beat later. Closing is quicker and fades the content first. The chevron turns on the same curve. Motion follows the hand; it never bounces or delays the next action.
- Distinguish loading, empty, stale and failed states. Never replace unknown data with zero. Explain how to recover without discarding user input.
- Design every state a view can be in before it ships: loading, empty, failed, stale and loaded, plus long text and the narrowest width. Each state has a Storybook story.
- Make states move as little as possible. A loading skeleton has the shape and size of the loaded content: the same card, row height, heading positions and money alignment. Keep static text such as titles, labels and actions real while loading; only the data is a placeholder. Empty and failed states take the same place in the same card. Swapping one state for another moves nothing outside the area that changes.
- Show a skeleton only when there is nothing to show yet. Keep data already on screen during a refetch, and mark it as checking instead.
- Show success only when the system confirms it. If the result is already unmistakable, avoid a duplicate banner. Announce important changes to assistive technology.
- **Switch vs Checkbox:** Use `Switch` only when toggling takes effect immediately with no Save or Submit button (such as live filters, consent toggles, or system-wide switches). Use `Checkbox` whenever a boolean waits for an explicit Save or Create button, for multi-select lists, or for opt-in confirmations.
- **Leaving a page with unsaved changes:** Every full-page detail form with an explicit Save button (such as Backoffice product, container, and user detail views) blocks both in-app navigation and browser unload when dirty, showing a "Leave without saving?" confirmation dialog (`UnsavedChangesGuard`). Instant-save controls, read-only views, dialogs with their own Save/Cancel buttons, and completed delete redirects do not block.

## Review before handoff

Walk through the main task and a failure path at the intended device size and a narrower width. Check long Dutch and English labels, realistic data, empty states, keyboard order, visible focus, touch targets and focus return. Check WCAG AA contrast in both modes. Record what you tested, any gaps and why a departure from a shared pattern helps this task.

### Backoffice screen sizes

Assume a **1920 x 1080** desktop monitor in a normal (non-fullscreen) browser window: roughly **1050-1200 x 850-950 CSS px** unmaximized, **~1920 x 900-960 CSS px** maximized at 100% scale, or **~1536 x 740-770 CSS px** at 125% scaling. Treat **1280-1440 x 720-900 CSS px** as the working desktop-first target.

Try to fit the primary task, key status, and main actions into that viewport without scrolling whenever practical: use multi-column desktop layouts (such as a sticky side rail for balance or summary state) instead of stacking stretched full-width cards vertically. Layouts must still hold up on larger monitors and smaller laptop, tablet, and phone screens, scaling cleanly up and stacking predictably down.

### POS screen sizes

Design for the **1280 x 1024** till (5:4) and check the **1333 x 800** Galaxy Tab S6 Lite viewport. These are landscape CSS pixels. The shorter tablet has more width but less room for rows. Keep the order total and primary controls reachable without scrolling the whole page. Scroll long lists within their own area.

The main controls on the till have locked positions, so people keep their muscle memory. Follow the [POS till layout contract](./pos-layout.md).

Put POS journeys in `e2e/specs/pos/`. `pnpm verify` runs each one under both touch-enabled Chromium profiles. Use the project viewport, not a per-test resize. Capture the visible viewport at CSS scale and include the project name in proof filenames.

## Visual references

Use these synthetic examples instead of inspecting legacy `frontend/`. They illustrate specific decisions, not templates for new slices.

- **POS:** Compare [18 states at both sizes](./references/pos/README.md), plus a 15-member cashier picker on the till. Start with [member checkout](./references/pos/1280x1024/pos-checkout.png) and [guest checkout](./references/pos/1280x1024/pos-guest-checkout.png). Preserve familiar keypad, product grid, order rail and action positions.
- **Wallet:** [Login](./references/wallet-login.png) and [dark home](./references/wallet-home-dark.png) show brand personality and contrast. Follow the relevant slice spec for layout and behavior.
