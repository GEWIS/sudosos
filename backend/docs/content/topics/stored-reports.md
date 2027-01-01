# Stored reports

A stored report is a fixed record of money over a period, made for the bookkeeping. There are two kinds, and they follow the same rules.

## What it is

| Report | Number | Covers |
|---|---|---|
| Fine report | `SDS-FR-####` | [Fines](/topics/fines) and waivers with a transfer in the period |
| Inactive administrative cost report | `SDS-IC-####` | [Administrative costs](/topics/inactive-administrative-costs) with a transfer in the period |

A period includes its start and excludes its end. A preview shows the same figures without storing anything.

A report never moves money. The fines, waivers and costs in it already did.

## Rules

### Storing

- Fine reports use `Fine` permissions, and inactive administrative cost reports use `InactiveAdministrativeCost` permissions. There are no separate report permissions.
- The period cannot lie in the future or overlap another report of the same kind. Cancelled reports do not count.
- The period, the totals, the counts and the VAT percentage are frozen when the report is stored.
- The VAT percentage comes from the VAT group in the `highVatGroupId` server setting. Without a valid group there, no preview or report can be made.
- VAT is split over the total of the period, not per unit as for purchases. For a fine report, that total is the fines minus the waivers.
- The PDF prints the first and last included day in Dutch time, so a report over March says `1-3` till `31-3`.

### Correcting and cancelling

- Only the reference can be corrected. Changing it adds a PDF version.
- To correct anything else, cancel the report and store a new one.
- A cancelled report stays visible with its number and its PDFs, and gets a PDF version marked CANCELLED. Its period is free again. It cannot be changed any more, and its number is not used again.
- Stored PDFs are never overwritten.

### What a report protects

- A fine, fine handout or cost in a report cannot be deleted.
- Waivers in a report cannot be lowered. A fine or fine handout cannot be deleted either if the reported waivers would become higher than the fines that are left.
- Cancelling the report lifts this protection.

## Why it works this way

- **Frozen figures:** the treasurer copies them to the books. A later change to the ledger or to the VAT setting must not change them.
- **Protected records:** without them, the report would no longer match the ledger.
- **One lock for all of it:** storing or cancelling a report locks the `highVatGroupId` setting. So does everything that adds, changes or removes a fine, waiver or cost. A report therefore never misses one that is being saved at the same time.
- **No PDF for a preview:** only a stored report has a number and fixed figures.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Stored reports | `entity/report/` |
| Fine reports | `service/debtor-service.ts` |
| Cost reports | `service/inactive-administrative-cost-service.ts` |
| Fine report endpoints and policies | `controller/debtor-controller.ts` |
| Cost report endpoints and policies | `controller/inactive-administrative-cost-controller.ts` |
| PDFs | `service/pdf/fine-report-pdf-service.ts`, `service/pdf/inactive-administrative-cost-report-pdf-service.ts` |
| Lock on the setting | `helpers/lock-server-setting.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
