# Key Workflows

This chapter shows how SudoSOS behaves in practice. It does not try to document every endpoint; it explains the flows that keep the system correct.

**After reading this page, you should know** which entities and services are involved when money moves.

## Personal data export (GDPR access request)

**Trigger + actor**
- A member or local user asks for all data SudoSOS holds about them (GDPR Art. 15 and 20). They download it themselves, or an admin downloads it for them.

**API surface**
- `GET /users/:id/export` returns a `UserDataExportResponse`. The RBAC resource is `UserDataExport`, separate from `User`, so a role that may read other users (such as sellers) cannot export them.
- The `User` role may export its own data. The admin role may export anyone.
- Only `MEMBER`, `LOCAL_USER` and `LOCAL_ADMIN` users can be exported (`DataExportUserTypes`). Other types return 400. Deleted users can still be exported by an admin.

**What is included**
- Profile, authenticator status (never secrets), roles, organ memberships, settings, notification preferences and terms of service history.
- Current balance, purchases, transfers, online deposits (also ones that never completed), payout requests, payment requests for and by the user, Wrapped, and the log of notifications sent.
- Transactions the user rang up for someone else, and sales credited to the user as container owner. These only hold id, date, point of sale and total, without buyer or products.
- Audit log entries the user performed, without `changes`.
- The API keys the user created that are not revoked: id, name and creation date.

**Redaction** (`redactOtherUsers` in `user-data-export-service.ts`)
- Every user reference that is not the subject or an `ORGAN`, `POINT_OF_SALE`, `INTEGRATION` or `API_KEY` account becomes `Redacted` with id 0. Unknown ids and user types are redacted too.
- Free text typed by someone else is replaced with `Redacted`: the description of a manual transfer (one not linked to any record), the description of a payment request the subject did not create, the reason of an external payment request fulfilment the subject did not do, invoice `attention` and `description`, seller payout `reference`, and the reference suffix (or full non-standard description) of a seller payout transfer.

**Not included**
- Terminal payments that never got a final transaction, and files the user uploaded (`BaseFile.createdBy`).
- Sales of organs the user is a member of, since those hold other people's purchases.

## Next pages

- **[System Architecture](/general/3-system-architecture)**
- **[External Integrations](/general/4-external-integrations)**
- **[Understanding the Codebase](/general/5-understanding-codebase)**
