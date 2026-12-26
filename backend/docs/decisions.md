# Backend baseline rules

How to apply them is in [AGENTS.md](../AGENTS.md).

## API

- Change the API in place on `/v1`: no `/v2`, no compatibility paths.
- Build for the `next` frontend. The legacy `frontend/` gets a fixup afterwards.
- GEWISWeb and `INTEGRATION` accounts are outside callers. Tell their owners before you release a change to an endpoint they use.
- An API change regenerates the client in the same PR. A refactor leaves the client unchanged.
- `400` is a wrong request, `409` is a request the current state blocks. `422` is not used.
- `401` is a missing, wrong or expired login. `403` is a known caller who may not do this. `502` is an external service that failed.
- `201` answers a create, an empty `204` answers a delete.
- `PUT` replaces every editable field, `PATCH` changes some, and `POST /{resource}/{id}/{action}` changes the state.
- Paths are kebab-case plural nouns. Endpoints without a login live under `/public/*`.
- Lists that can grow are paginated.

## Services and layers

- Controllers handle HTTP and permissions. Services hold the business rules.
- Services import nothing from the HTTP layer except the request and response types.
- Services return entities. Static, synchronous `as<Entity>Response` methods on the service turn them into responses, because WebSockets, mails and exports need them too.
- Services open the transactions, controllers never do.
- Errors are classes in `src/errors/` without an HTTP status. The controller picks the status.
- User lookups go through `UserService.getOptions()`, which leaves out deleted users and the accounts of points of sale and API keys. History, audit and export lookups ask for them explicitly.

## Money

- Lock before you check a balance or state that you then change. Lock several rows in ascending id order.
- A change to locking gets a test with simultaneous requests. Only the MariaDB job in CI tests row locks.
- Never call an external service inside a transaction.
- Effects that others can see happen after the commit.
- Answer a Stripe webhook after the commit, so Stripe sends a failed one again.
- Changing or deleting a transfer invalidates the cached balance of both users.
- A purchase on an invoice cannot be changed or deleted.
- Split VAT with `splitVat`: per unit, then times the quantity. The fine and administrative cost reports split the total of the period. Changing either changes documents that are already issued.
- A fine report is stored when issued, not computed again later. The number is `SDS-FR-####`; the period, totals, counts and VAT percentage (from the `highVatGroupId` setting) are frozen when it is stored. Only the `reference` can be corrected, with `PATCH /fines/reports/:id` (permission `update` on `Fine`), which adds a PDF version. `DELETE /fines/reports/:id` (permission `delete` on `Fine`) cancels the report: it stays visible with `cancelledAt`, keeps its PDFs and gets a version with a CANCELLED watermark. No transfer is made, because a report never moved money. Its period is free, and its fines, fine handouts and waivers are unreported again. A cancelled report is final: changing or deleting it again answers `409 FINE_REPORT_CANCELLED`. A wrong period is corrected by deleting the report and storing a new one, which gets a new number; the number of a cancelled report is not used again. `GET /fines/report` remains a live preview, and changing the VAT setting only affects later previews and reports. The preview and storing a report answer `409 VAT_GROUP_NOT_CONFIGURED` when the setting has no valid VAT group.
- Fine report periods may not overlap a stored report that is not cancelled, or lie in the future. Storing a report, deleting a fine or fine handout, changing a waiver and `POST /fines/handouts` lock the `highVatGroupId` setting first.
- An inactive administrative cost report is stored when issued, not computed again later. `GET /inactive-administrative-costs/report` is a live preview; `POST /inactive-administrative-costs/reports` stores a report (`GET /inactive-administrative-costs/reports`, `GET /inactive-administrative-costs/reports/:id`, `GET /inactive-administrative-costs/reports/:id/pdf`). The number is `SDS-IC-####`; the period, totals, count and VAT percentage (from the `highVatGroupId` setting) are frozen when it is stored. There is no `/inactive-administrative-costs/report/pdf`. Only the `reference` can be corrected, with `PATCH /inactive-administrative-costs/reports/:id` (permission `update` on `InactiveAdministrativeCost`), which adds a PDF version. `DELETE /inactive-administrative-costs/reports/:id` (permission `delete` on `InactiveAdministrativeCost`) cancels the report: it stays visible with `cancelledAt`, keeps its PDFs and gets a version with a CANCELLED watermark. No transfer is made, because a report never moved money. Its period is free, and its costs are unreported again. A cancelled report is final: changing or deleting it again answers `409 COST_REPORT_CANCELLED`. A wrong period is corrected by deleting the report and storing a new one; the number of a cancelled report is not used again. The preview and storing a report answer `409 VAT_GROUP_NOT_CONFIGURED` when the setting has no valid VAT group.
- Inactive administrative cost report periods may not overlap a stored report that is not cancelled, or lie in the future. A cost in a stored report that is not cancelled cannot be deleted (`409 REPORTED_COST`). Storing or cancelling a report, and charging or deleting an inactive administrative cost, lock the `highVatGroupId` setting first.
- A fine group keeps each waiver as its own transfer. Raising a waiver adds a transfer for the difference. Lowering it removes only unreported waiver transfers; dropping below the amount reported by a report that is not cancelled is `409 REPORTED_WAIVER`. Rolling back migration `1798900000003-fine-reports` is refused while a fine group has several waivers.

## Deleting

- Undo a manual transfer, seller payout, fine or inactive administrative cost with a reversal: keep the record and post the opposite transfer, dated now. Some older code still hard-deletes them.
- A fine or fine handout that appears in a stored fine report that is not cancelled cannot be deleted (`409`); waivers covered by such a report stay on the group, even when a later waiver change lowers the total. Deleting a fine or fine handout is also refused with `409 REPORTED_WAIVER` when a waiver in such a report would become higher than the fines that are left.
- A reversal never gets a PDF and cannot be reversed itself.
- Never soft-delete a financial record. That changes past totals, just like a hard delete.
- A fine report or inactive administrative cost report is a document, not a ledger entry: deleting it cancels it, like an invoice, and adds a PDF version with a CANCELLED watermark; it changes no past totals, and a reversal still gets no PDF.
- Purchases are the exception: they are hard-deleted with an audit entry, because a correction already rewrites them in place.

## Audit log

- Every mutation writes an audit entry in the same transaction, except purchases. Creating, changing and cancelling fine reports and inactive administrative cost reports are recorded too.
- A change without a signed-in user names a `SystemActor`. So does a request for a password reset, because anyone can make one. Setting the new password or a first login names the account owner.
- An entry never holds a secret or its hash.
- A changed name or email address of a user is recorded without its value, because entries are never deleted.

## Security

- Whether a record is `own` follows from the stored record, never from the request body.
- Permissions also apply in development.
- Logs hold ids, never personal data.
- Raw SQL binds its values.
- HTML for PDFs and mails escapes every value.
- PIN hashes use one bcrypt round on purpose. Do not raise it.

## Operations

- `GET /ping` never touches the database or Redis. `GET /ready` checks both.
