# SudoSOS Frontend Slice Status

Checked-in status mirror of the GitHub Project v2 Draft board. Update the row for your slice in the same PR.

## Wave 0: Foundations

| Step | Scope | Status |
|---|---|---|
| `w0-workspace` | pnpm workspaces, strict TS, `pnpm check`, `apps/AGENTS.md` | Done |
| `w0-packages` | `@sudosos/{eslint-config,i18n,api,ui,auth}` + Hey API codegen + 3 app shells | Done |
| `w0-harness` | Core Scenario CLI (Stop 16) + Playwright `pnpm verify` runner | Done |
| `w0-golden-slice` | `wallet/balance-and-topup` reference slice | Backlog |

## Wave 1: `apps/wallet` (`public` + `pre-tos` + `own` scopes)

| Slice | Spec | Status |
|---|---|---|
| `wallet/session` | `specs/wallet/session.md` | Backlog |
| `wallet/public-pay` | `specs/wallet/public-pay.md` | Backlog |
| `wallet/balance-and-topup` | `specs/wallet/balance-and-topup.md` | Backlog |
| `wallet/activity` | `specs/wallet/activity.md` | Backlog |
| `wallet/account` | `specs/wallet/account.md` | Backlog |

## Wave 2: `apps/pos` (`POINT_OF_SALE` scope)

| Slice | Spec | Status |
|---|---|---|
| `pos/till-pairing` | `specs/pos/till-pairing.md` | Backlog |
| `pos/operator-unlock` | `specs/pos/operator-unlock.md` | Backlog |
| `pos/checkout` | `specs/pos/checkout.md` | Backlog |

## Wave 3: `apps/backoffice` (`organ` + `all` scope)

| Domain | Slice | Spec | Status |
|---|---|---|---|
| Shell | `backoffice/shell` | `specs/backoffice/shell.md` | Backlog |
| People & Access | `backoffice/users` | `specs/backoffice/users.md` | Backlog |
| People & Access | `backoffice/access-control` | `specs/backoffice/access-control.md` | Backlog |
| Catalog & Tills | `backoffice/catalog` | `specs/backoffice/catalog.md` | Backlog |
| Catalog & Tills | `backoffice/points-of-sale` | `specs/backoffice/points-of-sale.md` | Backlog |
| Money In | `backoffice/invoices` | `specs/backoffice/invoices.md` | Backlog |
| Money In | `backoffice/payment-requests` | `specs/backoffice/payment-requests.md` | Backlog |
| Money In | `backoffice/debt-and-fines` | `specs/backoffice/debt-and-fines.md` | Backlog |
| Money Out | `backoffice/member-payouts` | `specs/backoffice/member-payouts.md` | Backlog |
| Money Out | `backoffice/seller-settlements` | `specs/backoffice/seller-settlements.md` | Backlog |
| Ledger & Accounting | `backoffice/transactions-transfers` | `specs/backoffice/transactions-transfers.md` | Backlog |
| Ledger & Accounting | `backoffice/financial-reporting` | `specs/backoffice/financial-reporting.md` | Backlog |
| Operations | `backoffice/operations` | `specs/backoffice/operations.md` | Backlog |
