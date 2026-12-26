# Slice Spec: backoffice/points-of-sale

- **App:** `backoffice`
- **Domain:** Catalog & Tills
- **Wave:** 3
- **Status:** Implemented (Stage B, 2026-12-22). Every Tier 1 and Tier 2 item found in Stage A shipped on `develop` and synced to `next`. Amended on 2026-12-24 with "Unpair all devices" (`S11`, `N6`) and on 2026-12-25 with a theme per point of sale (`S12`, `N7`).
- **Backend controllers:** `backend/src/controller/point-of-sale-controller.ts`, `backend/src/controller/user-controller.ts`, `backend/src/controller/authentication-secure-controller.ts`, `backend/src/controller/rbac-controller.ts`, `backend/src/controller/container-controller.ts`
- **Domain docs:** `backend/docs/content/general/0-overview.md`, `backend/docs/content/general/1-core-concepts.md`, `backend/docs/content/general/2-key-workflows.md`, `backend/docs/content/general/3-system-architecture.md`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` (sections 1, 2, 3, 4, 6)

> **Quarantine reminder:** This spec was authored strictly from the four sources above (OpenAPI, backend controllers/services/entities, domain docs, and `docs/backend-nuance-audit.md`). Legacy `frontend/` was never read.

---

## 0. Intent, Roles, and Domain Realities

A **Point of Sale (POS)** in SudoSOS is a configured physical or event till (for example `BAC Borrel Bar`, `GEWIS Kiosk`, or `AV Terrace Till`). Admins and operators use `/backoffice/points-of-sale` to configure which product containers appear at a till, whether the till runs in **self-service** mode (`useAuthentication: true`, where each buyer signs in with PIN/NFC/QR) or **cashier / borrel** mode (`useAuthentication: false`, where an authorized cashier rings up members or confirmed guests), and which custom cashier roles can operate a staffed till.

Key domain realities from the backend (`backend/src/entity/point-of-sale/point-of-sale.ts:26-99`, `backend/src/service/point-of-sale-service.ts`, `backend/src/service/transaction-service.ts:368-460`, `backend/docs/content/general/1-core-concepts.md:27-44`):

1. **Revenue belongs to container owners, never the POS owner.** Each sub-transaction in a sale credits the `Container.owner` that holds the sold product, regardless of which organ owns the `PointOfSale` (`1-core-concepts.md:38-44`). The POS owner controls till configuration, ownership scope (`organ` relation), organ members' cashier authority, and (in cashier mode, unless the till has its own theme) the till's theme.
2. **Container visibility enforcement.** A POS can attach any active container owned by the POS's owner organ, plus any active container marked `public: true` (`backend/src/controller/request/validators/point-of-sale-request-spec.ts:62-88`). Private containers owned by other organs are rejected with `400 CONTAINER_NOT_PUBLIC`.
3. **Two operating modes (`useAuthentication`):**
   - **Self-service (`useAuthentication: true`):** Non-self purchases require a lesser buyer token bound to this till (`posId === pointOfSaleId`), the till's own `POINT_OF_SALE` user, or `LOCAL_ADMIN` (`403 POS_REQUIRES_AUTHENTICATION`). `cashierRoles` do not grant purchase authorization in this mode, and `PointOfSaleResponse.theme` is `null` (default GEWIS theme) unless `themeOverride` is set.
   - **Cashier / borrel mode (`useAuthentication: false`):** Authorized operators (`pos.owner`, `pos.owner` organ members, holders of any assigned `cashierRoles`, the POS dedicated user, or `LOCAL_ADMIN`) can ring up sales for other members (`403 NOT_POS_CASHIER`). `PointOfSaleResponse.theme` is `themeOverride`, or else the owner organ's `OrganSetting.theme`.
4. **Cashier roles are custom roles only.** `cashierRoleIds` only accepts non-default roles (`systemDefault === false`, `general-validators.ts:67-97`; `INVALID_CUSTOM_ROLE_ID` otherwise). Omitting `cashierRoleIds` on `PATCH` preserves existing roles; sending `[]` clears them. `cashierRoles` live on `PointOfSale`, not on `PointOfSaleRevision`.
5. **Immutable owner, automatic revisions, zero revision jargon in UI.** `PointOfSale.owner` cannot be changed after creation. Every `PATCH /v1/points-of-sale/:id` and every upstream `Container` or `Product` edit/delete creates a new immutable `PointOfSaleRevision` automatically so historical transactions preserve exact menus (`container-service.ts:224-291`, `product-service.ts:327-339`). The UI never exposes raw revision numbers (`v1`, `v2`) or "revision" wording in user-facing copy.
6. **Dedicated `POINT_OF_SALE` user account.** Creating a POS automatically creates an internal `User` (`type: UserType.POINT_OF_SALE`, `active: true`, `tosRequired: false`). It is hidden from `/backoffice/users`. Tills pair today via operator token exchange (`GET /v1/authentication/points-of-sale/:id`, `User:authenticate:<relation>:pointOfSale`), which is handled by `pos/till-pairing`; Backoffice does not manage POS API keys (`N3`).
7. **Committee `Seller` role is read-only on POS.** `Seller` holds `PointOfSale:get:{own,organ,all}:*`, zero `PointOfSale:{create,update,delete}` grants, and zero `Role:get:all` grants (`default-roles.ts:196-231`). Sellers can inspect tills, containers, associates, and transactions for their own organ's tills without firing any `403` requests.
8. **`ProductOrdering` is unused.** `backend/src/entity/point-of-sale/product-ordering.ts` has a DB table but zero controller/service references and is out of scope.

---

## 1. User Stories (Parity Checklist)

- [x] **S1:** As an admin or seller, I can browse, search, and filter Points of Sale by name, owner organ, and operating mode (`Self-service` / `Cashier mode`) with URL-synced filters and pagination.
- [x] **S2:** As an admin (or permitted writer), I can create a new Point of Sale for an active organ, choose its operating mode, attach eligible containers (owned by the selected organ or `public: true`), optionally assign custom cashier roles, and land directly on its detail view.
- [x] **S3:** As an admin, I can edit a Point of Sale's name, operating mode, assigned containers (adding/removing via modal picker and clicking through to `/catalog/containers/$containerId` with shared breadcrumbs), and custom cashier roles, with unsaved-changes leave protection.
- [x] **S4:** As an admin, I can soft-delete a Point of Sale after confirmation; its dedicated `POINT_OF_SALE` user is deactivated/revoked (`BE-pos-delete-user-cleanup`), historical transactions remain intact, and I return to `/points-of-sale`.
- [x] **S5:** As an admin or seller, I can inspect a Point of Sale's **Associates** (owner organ, organ members, and assigned cashiers, with emails hidden when `User:get:all:email` is absent) and click through to `/users/$userId` when permitted.
- [x] **S6:** As an admin or seller with `Transaction:get` permission for the POS, I can inspect recent paginated **Transactions** rung up on a Point of Sale without firing `403` requests when transaction read access is absent.
- [x] **S7:** As a committee `Seller`, I can open `/points-of-sale` and any POS detail in read-only mode (seeing containers, associates, and transactions on my organ's tills) with zero write controls and zero `403` responses.
- [x] **S8:** As a user with a narrow custom RBAC role (for example `PointOfSale:get:all` + `PointOfSale:update:all` without `Role:get:all`, `Container:get:all`, or `Transaction:get:all`), every gated lookup is skipped, current `cashierRoles` are preserved on save, and zero `403` requests are fired.
- [x] **S9:** As an admin or seller using Dutch (`nl`), every heading, mode label, helper, validation error, and dialog renders accurately in Dutch and English.
- [x] **S10:** As an admin or seller, I can expand a container on a till, open its products, the container itself or an owner, and return by breadcrumb or browser Back to the same tab, page, expanded containers and scroll position.
- [x] **S11:** As an admin (or permitted writer), I can unpair all devices of a point of sale after confirmation, for example when a tablet is stolen. Every device has to be paired again; the point of sale itself stays.
- [x] **S12:** As an admin (or permitted writer), I can give one point of sale its own theme, or let it pick the theme automatically again. Other tills, and the wallets of the owner's members, keep their theme.

---

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule | Backend Evidence (`file:line`) |
|---|---|---|
| Auth surface | Authenticated Backoffice JWT (non-lesser, `isBackofficeSession`). `GET /v1/points-of-sale` allows lesser tokens for POS till switching, but Backoffice itself rejects lesser tokens at the shell gate (`specs/backoffice/shell.md`). | `backend/src/controller/point-of-sale-controller.ts:86-143`, `packages/api/src/backoffice-access.ts` |
| RBAC permissions | Entry predicate (`canOpenPointsOfSale`): `PointOfSale:get:all:*` (narrowed per `N2`; default `Seller` already holds `PointOfSale:get:all:*` at `default-roles.ts:233`). Create: `PointOfSale:create:<postRelation>:*`. Read detail/associates/products: `PointOfSale:get:<getRelation>:*`. Edit: `PointOfSale:update:<getRelation>:*`. Unpair all devices: `PointOfSale:update:<mutateRelation>:*`, the same check as saving. Pairing a till again needs another grant, `User:authenticate:<relation>:pointOfSale`, so someone who may unpair cannot always pair. Delete: `PointOfSale:delete:<getRelation>:*`. Container picker: `Container:get:all:*`. Cashier roles picker: `Role:get:all:*` or `Roles:get:all:*`. Organ lookup: `User:get:all:[id,firstName,lastName]`. POS transactions tab: `Transaction:get:<getRelation>:*` (enabled only after `usePointOfSale` resolves `pos.owner.id` so non-`all` roles never fire a `403`). Email column on associates: `User:get:all:email`. | `backend/src/controller/point-of-sale-controller.ts:86-143,456-510,550-584`; `backend/src/controller/rbac-controller.ts:83-106`; `backend/src/rbac/default-roles.ts:192-233` |
| Allowed `UserTypes` | Any non-POS user with Backoffice access and `canOpenPointsOfSale(can)`: in default roles, `LOCAL_ADMIN` (`Super admin`, full CRUD) and `MEMBER` / `LOCAL_USER` / `ORGAN` with `Seller` role (read-only). `POINT_OF_SALE` users are rejected by the Backoffice shell. | `backend/src/rbac/default-roles.ts:69-231`; `packages/api/src/backoffice-access.ts` |
| `active: false` behavior | `TokenMiddleware` (`backend/src/middleware/token-middleware.ts:103-108`) and `resolveRefreshPayload` (`backend/src/index.ts:173-175`) block `deleted: true` users and `active: false` `LOCAL_ADMIN` accounts (`401 INVALID_TOKEN`). Inactive non-admin accounts with Backoffice grants still pass `TokenMiddleware` (`docs/backend-nuance-audit.md:19,50`). | `backend/src/middleware/token-middleware.ts:103-108`; `backend/src/index.ts:173-175` |
| `acceptedToS: NOT_ACCEPTED` | All POS endpoints require accepted ToS (`restrictions.acceptedTOS` defaults to `true`); Backoffice shell intercepts at `/tos`. | `backend/src/controller/base-controller.ts:75-91`; `specs/backoffice/shell.md` |
| `deleted: true` behavior | Soft-deleted users cannot authenticate. Soft-deleted POSs are excluded from `GET /v1/points-of-sale` and return `404 POS_NOT_FOUND` on `GET`/`PATCH`/`DELETE /:id` (`BE-pos-audit-and-relations`). Soft-deleted owners/organs are excluded from organ pickers and rejected on create. | `backend/src/service/point-of-sale-service.ts:278-284`; `backend/src/controller/point-of-sale-controller.ts:221-241,520-541,565-584` |
| Maintenance mode (`503`) | All POS endpoints return `503` during maintenance unless the caller has `overrideMaintenance` (`LOCAL_ADMIN`). Handled globally by the Backoffice shell. | `backend/src/controller/base-controller.ts:75-91`; `specs/backoffice/shell.md` |
| Client-enforced-only rules | None for POS configuration once Tier 1 blockers land (`Container.public` is enforced server-side in `point-of-sale-request-spec.ts:62-88`; `cashierRoleIds` custom-role check in `general-validators.ts:67-97`; `useAuthentication` and `cashierRoles` enforced on transactions in PR #405). Only buyer `ofAge` alcohol check at checkout remains client-enforced (`BE-10`, owned by `pos/checkout`). | `backend/src/controller/request/validators/point-of-sale-request-spec.ts:62-104`; `backend/src/service/transaction-service.ts:368-460` |

---

## 3. Scope & Non-Goals

### In scope
- Backoffice navigation item under **Catalog & Tills** (`domain: 'catalog'`, `order: 2`, path `/backoffice/points-of-sale`, icon `Monitor` / `Store`, label EN `"Points of sale"` / NL `"Kassa's"`).
- Directory view (`/points-of-sale`): URL-synced search by name, owner organ filter, operating mode filter (`All modes`, `Self-service`, `Cashier mode`), and pagination (`take`/`skip`) in one shared `TableCard` (loading, failed and empty/no-matches states with `Clear filters`, row link and chevron, shared `PaginationFooter` with `Rows per page` of `20`/`50`/`100` and default `20` omitted from the URL), row click + link navigation seeding the shared `BackofficeBreadcrumb` trail, and `New point of sale` modal dialog. The owner column is never hidden; on phones the owner also appears under the till name.
  - Detail view (`/points-of-sale/$posId`) on the shared `DetailPage` frame (loading, not found and failed use the shared detail components):
    - Shared `BackofficeBreadcrumb` ending with the current page (`Catalog > Container > POS` or `Points of sale > POS` -> cross-links into `/catalog/containers/$containerId` and `/users/$userId`).
    - Header actions on every tab: **Unpair all devices** (`other`, `Unplug`) shown with `PointOfSale:update` on this point of sale, and **Delete point of sale** (`destructive`, `Trash2`) shown with `PointOfSale:delete`. No solid `destructive` button appears outside a dialog.
    - **Unpair all devices** (`POST /v1/points-of-sale/:id/unpair`), shown only with `PointOfSale:update` on this point of sale:
      - The confirmation says that a lost or stolen device can be unpaired here, that every device on this point of sale and every member signed in on one is signed out, that its API key stops working, that the point of sale itself stays, and that each device must be paired again.
      - It takes effect at once, apart from `Save changes`: unsaved edits stay on the page and are not saved; the unsaved-changes guard mounts whenever `isDirty && !isDeleting` and stays active after unpairing.
      - The UI does not say how many devices are paired, because the backend does not track them.
      - Success is confirmed under the header. A failure is shown there too as an alert under the header. Repeating the action gives no error, but also ends devices that were paired in the meantime.
      - The header action is disabled while deleting or unpairing; `Delete point of sale` is disabled while deleting or saving; both dialogs live at page level.
      - A device notices at its next request, so an idle screen can stay up until then. It can no longer read or sell anything (`backend/src/middleware/token-middleware.ts`, `ensureTokenNotRevoked`).
      - A payment already on the card reader is not cancelled. Stripe's webhook still books that sale (`backend/src/service/stripe-webhook-service.ts:150`).
    - Header with POS name and operating mode badge (`Self-service` or `Cashier mode`). The immutable owner (a link when `canOpenUsers`) is the first field of the overview settings card.
    - Three clean tabs (or two when `Transaction:get` is not granted):
      - 1. **Overview** (default): uses `DetailColumns` inside its form, with the containers card beside the settings rail:
        - Primary card (**Containers**): assigned containers as rows showing container name with the container owner beside it (noting revenue goes to the container owner), visibility (`Public` / `Private`), and product count. The whole row expands to a grid of product tiles (picture or initial, name, price, linking to `/catalog/products/$productId`). Beside it: `Edit` (`View` without `Container:update`) to `/catalog/containers/$containerId`, a quiet `x` remove button when editable, a note that sales are credited to each container's owner, and `Add container` modal picker filtered to eligible containers (owned by POS owner OR `public: true`).
        - Right rail (**Point of sale settings**): Owner (a link when `canOpenUsers`), Name input (max 64 chars), Operating mode (`Checkbox` for `Require buyer sign-in (self-service)`), Custom cashier roles multi-select (when switching an existing POS to Self-service, preserve assigned `cashierRoles` read-only with a note that they apply only in Cashier mode; hidden/read-only without `Role:get:all`), theme `Select` with `Automatic` and the eight GEWIS themes in both modes (a readout of the shown theme without `PointOfSale:update`), and bottom-right `Save changes`.
        - Mounts `UnsavedChangesGuard` whenever `isDirty && !isDeleting`.
    2. **Associates**: Clean read-only directory showing Owner organ, active Organ members sorted by `index` (clicking through to `/users/$userId` when `canOpenUsers`), and Cashiers from assigned custom roles (showing email only when `User:get:all:email` is granted).
    3. **Transactions** (shown only when `can('get', relation, 'Transaction', '*')`, gated until `usePointOfSale` resolves `pos.owner.id` so non-`all` roles never fire a `403`): One shared `TableCard` (`PosTransactionsTab`, fixed `20`-row page size without a size selector) of recent transactions on this POS (`GET /v1/points-of-sale/:id/transactions`, reading `BaseTransactionResponse.value` and `paidByTerminal`), showing date (with an `Open transaction {{id}}` button carrying the row action), buyer (without linking anonymous `POINT_OF_SALE` terminal buyers to `/users/$userId`, since `GET /v1/users/:id` returns `404` for `POINT_OF_SALE` users), a quiet `Card terminal` indicator when `paidByTerminal` is true, and formatted euro total (`Money`, right-aligned). A row opens a read-only receipt (`GET /v1/transactions/:id`): products, total, buyer, who entered it when that is someone else, and the amount credited to each container owner. From `lg` this tab fits the window (`data-viewport-fit`): the rows scroll inside the card, and the header, tabs and pagination stay in view. The other tabs scroll with the page.
- Cross-link from `backoffice/catalog` `ContainerDetailContent`: optional quiet reference or breadcrumb support when navigating between POS and Container.
- Full EN/NL translations, Storybook stories (loading, empty, error, loaded, narrow roles, dark mode, phone/tablet), unit tests (>= `apps/backoffice` coverage ratchet), Scenario CLI fixtures, and Playwright E2E `S1`-`S11`.

### Out of scope
- Till pairing, signing a physical kiosk into a POS (`GET /v1/authentication/points-of-sale/:id`), and live checkout flows (`pos/till-pairing`, `pos/operator-unlock`, `pos/checkout`).
- Managing API keys for `POINT_OF_SALE` users (deferred per `N3`; backend endpoints shipped in `BE-pos-api-key-management`).
- Historical revision diffing / browsing past `PointOfSaleRevision` snapshots (`GET /v1/points-of-sale/:id/:revision`).
- Custom product ordering inside a POS (`ProductOrdering` entity is unused in backend).
- Editing transactions or issuing refunds/corrections (owned by `backoffice/transactions-transfers`).
- Creating/editing custom roles (owned by `backoffice/access-control`).

---

## 4. Layout, Navigation & UX Standards

Follows `docs/design/DESIGN.md` and `docs/frontend-decisions.md` strictly:
- **No subtext under `PageHeader`.** Titles and badges stay in the header; record metadata such as the owner lives in a field of the content.
- **Shared breadcrumbs:** Use `BackofficeBreadcrumb` and `useBackofficeBreadcrumbTrail` (`apps/backoffice/src/layouts/BackofficeBreadcrumb.tsx`) on `/points-of-sale/$posId`, seeding `[{ label: t('pos.breadcrumb'), to: '/points-of-sale' }]` from the directory and extending the trail when clicking through to `/catalog/containers/$containerId` or `/users/$userId`. Preserve history state on detail tab switches (`state: (prev) => prev`).
- **Unsaved changes guard:** Mount `UnsavedChangesGuard` on the Overview edit form so unsaved name, operating mode, container assignment, or cashier role changes prompt before leaving or switching tabs, bypassed on confirmed delete.
- **Checkbox vs Switch:** Use `Checkbox` (never `Switch`) for every form-submitted boolean (`useAuthentication`, cashier role checkboxes in create/edit forms). Reserve `Switch` exclusively for instant-effect controls.
- **Bottom-right CTAs:** Place `Save changes` and `Create` at the bottom-right of their cards, with saved status or helper copy on the left. Record actions such as `Delete point of sale` live in the detail header and confirm inside their dialog.
- **Zero revision jargon:** Never display `v1`/`v2` badges or mention "revisions" in EN/NL UI copy. Use plain copy such as `"Point of sale saved."` and `"Changes take effect on the till automatically."`.
- **Responsive desktop-first (`1280-1440px` target):** Directory table keeps every column, may grow a row taller on phones for the owner line under the till name, and scrolls inside its `TableCard` on narrow viewports; detail uses `DetailColumns` (`lg:grid-cols-[minmax(0,1fr)_22rem]`) with sticky settings rail and stacks cleanly on tablet/phone.
- **Zero 403s for narrow roles:** Every lookup (`GET /v1/users?type=ORGAN`, `GET /v1/containers`, `GET /v1/rbac/roles`, `GET /v1/points-of-sale/:id/transactions`) is enabled strictly when the caller holds the matching `can(...)` grant.

---

## 5. Acceptance Scenarios (1-to-1 with Playwright `e2e/specs/backoffice/points-of-sale.spec.ts`)

### S1: Admin searches and filters points of sale on the server and in the URL
- **Preconditions (Scenario CLI):** Arrange two active organs (`S1 BAC`, `S1 Cie`), three POSs spanning both organs and both modes (`S1 Borrel Bar` with `useAuthentication: false`, `S1 Kiosk` with `useAuthentication: true`, `S1 Terrace` owned by `S1 Cie`), and an admin user.
- **Actions:** Open `/backoffice/points-of-sale`. Capture light, dark, tablet, and phone proof screenshots (`maskTimestamps: true`). Search `"Borrel"`, filter by owner `S1 BAC`, filter by mode `Self-service`, reload page to prove URL persistence, then click `Clear filters`.
- **Visible outcome:** Each filter narrows rows server-side without 403s; reload preserves exact URL params and rows; `Clear filters` restores all rows.
- **Backend check:** Every `GET /v1/points-of-sale` request carries the expected `name`, `ownerId`, and `useAuthentication` query params (`BE-pos-list-filters`).

### S2: Admin creates a point of sale with containers and cashier roles
- **Preconditions (Scenario CLI):** Arrange two active organs (`S2 BAC`, `S2 Cie`), one private container owned by `S2 BAC`, one private container owned by `S2 Cie`, one public container owned by `S2 Cie`, and one custom non-default role `S2 Bartender`.
- **Actions:** Click `New point of sale`. Select owner `S2 BAC`. Verify the container picker offers `S2 BAC`'s private container and `S2 Cie`'s public container, and excludes `S2 Cie`'s private container. Fill name `S2 Main Bar`, keep cashier mode (`useAuthentication: false`), attach both eligible containers, check custom role `S2 Bartender`, and submit.
- **Visible outcome:** Lands on `/backoffice/points-of-sale/$id` showing `S2 Main Bar`, `Cashier mode`, both attached containers, and `S2 Bartender` checked.
- **Backend check:** `POST /v1/points-of-sale` returns `201`, creates the POS + revision 1 + `POINT_OF_SALE` user, attaches both containers and `S2 Bartender`, and writes a `point_of_sale.create` audit entry (`BE-pos-swagger-and-validation`, `BE-pos-audit-and-relations`).

### S3: Admin edits a point of sale and is warned before losing changes
- **Preconditions (Scenario CLI):** Arrange organ `S3 BAC`, two containers (`S3 Drinks`, `S3 Snacks`), custom role `S3 Volunteer`, and POS `S3 Bar` initially holding `S3 Drinks`.
- **Actions:** Open `S3 Bar`. Capture desktop proof screenshot. Open `Add container`, add `S3 Snacks`, click `Done`. Attempt to click the `S3 Drinks` link -> verify `Leave without saving?` dialog appears, click `Cancel`. Rename to `S3 Bar Updated`, switch to `Self-service`, click `Save changes`. Click `S3 Drinks` -> verify breadcrumb reads `Points of sale > S3 Bar Updated` -> click `S3 Bar Updated` crumb to return directly to the POS.
- **Visible outcome:** Save succeeds (`Point of sale saved.`), mode updates to `Self-service`, breadcrumb round-trip returns directly to `S3 Bar Updated`.
- **Backend check:** `PATCH /v1/points-of-sale/:id` creates a new revision with both containers and `useAuthentication: true`, and records `point_of_sale.update` audit entry.

### S4: Admin deletes a point of sale and its account stops working
- **Preconditions (Scenario CLI):** Arrange organ `S4 BAC` and POS `S4 Temp Till`.
- **Actions:** Open `S4 Temp Till`, click `Delete point of sale`, confirm in dialog.
- **Visible outcome:** Returns to `/backoffice/points-of-sale` without triggering `UnsavedChangesGuard`; `S4 Temp Till` is gone from the list.
- **Backend check:** `DELETE /v1/points-of-sale/:id` returns `204`, sets `PointOfSale.deletedAt`, soft-deletes/deactivates `pos.user` (`BE-pos-delete-user-cleanup`), and records `point_of_sale.delete` audit entry.

### S5: Admin sees who can ring up sales and opens their account
- **Preconditions (Scenario CLI):** Arrange organ `S5 BAC` with an active member (`S5 Member`) and a soft-deleted member, plus a custom role `S5 CashierRole` assigned to `S5 Cashier`, and POS `S5 Bar` with `cashierRoles: [S5 CashierRole]`.
- **Actions:** Open `S5 Bar`, switch to `Associates` tab. Click `S5 Cashier`.
- **Visible outcome:** Shows `S5 BAC` as owner, `S5 Member` under organ members, and `S5 Cashier` under cashiers. Clicking `S5 Cashier` opens `/users/$id` with breadcrumb `Points of sale > S5 Bar`.

### S6: Admin sees purchases and card terminal payments on a point of sale
- **Preconditions (Scenario CLI):** Arrange organ `S6 BAC`, product, container, POS `S6 Bar`, buyer member, and one completed purchase on `S6 Bar`.
- **Actions:** Open `S6 Bar`, switch to `Transactions` tab.
- **Visible outcome:** Opening the purchase shows its receipt with products and seller. Shows the purchase row with buyer name and formatted euro total (`BaseTransactionResponse.value` via `Money`); anonymous `paidByTerminal: true` rows show a `Card terminal` indicator without linking the synthetic `POINT_OF_SALE` user to `/users/$userId`.

### S7: Committee seller reads points of sale without write controls or refusals
- **Preconditions (Scenario CLI):** Arrange organ `S7 BAC`, a `Seller` member of `S7 BAC`, and POS `S7 Bar` (owned by `S7 BAC`) plus `S7 Other` (owned by `S7 Cie`).
- **Actions:** Sign in as the `Seller`, open `/backoffice/points-of-sale`, open `S7 Bar` (check Overview, Associates, and Transactions), then open `S7 Other`.
- **Visible outcome:** No `New point of sale`, `Add container`, `Save changes`, `Unpair all devices`, or `Delete point of sale` buttons appear; `S7 Other` hides the `Transactions` tab (`Seller` only holds `Transaction:get:organ:*`); zero `403` network responses.

### S8: Narrow role renames a point of sale and leaves its cashier roles alone
- **Preconditions (Scenario CLI):** Arrange a custom role granting only `PointOfSale:get:all:*` and `PointOfSale:update:all:*`, assigned to a local user, plus POS `S8 Bar` with existing `cashierRoles: [S8 CashierRole]`.
- **Actions:** Sign in as that user, open `S8 Bar`, rename to `S8 Bar Renamed`, and save.
- **Visible outcome:** `Unpair all devices` is offered, because it needs the same permission as saving; `Transactions` tab and `Add container` button are hidden; existing cashier role is shown read-only; saving succeeds with zero `403` responses (and zero calls to `/v1/rbac/roles`, `/v1/containers`, or `/v1/points-of-sale/:id/transactions`).
- **Backend check:** `S8 CashierRole` remains attached on `S8 Bar` because `cashierRoleIds` was omitted from the `PATCH` payload.

### S9: Dutch admin reads every point of sale screen in Dutch
- **Preconditions (Scenario CLI):** Arrange organ `S9 BAC` and POS `S9 Bar`.
- **Actions:** Switch locale to `nl`, open `/backoffice/points-of-sale`, open `New point of sale`, trigger empty-name validation, cancel, and open `S9 Bar`.
- **Visible outcome:** Navigation label (`Kassa's`), headings, operating mode badges, validation error, and detail cards render in Dutch with zero raw translation keys.

### S10: Admin follows a point of sale to a container, product and owner and returns to the same place
- **Preconditions (Scenario CLI):** Arrange organ `S10 BAC`, a product `S10 Pilsner` of €2.50, three containers that sell it, and POS `S10 Bar` with those containers.
- **Actions:** Expand `S10 Specials`, scroll down, hover and open `S10 Pilsner`, and press browser Back. Then open the container, the product and its owner, and return with the breadcrumb.
- **Expected UI:** Hovering already loads the product, so opening it shows no skeleton. Each new page starts at the top. Back returns to the same scroll position with the container still expanded. The breadcrumb lists every step and leads back to the till.
- **Backend proof:** No request returns `4xx`.

### S11: Admin unpairs all devices, and a stolen till stops working
- **Preconditions (Scenario CLI):** Arrange organ `S11 BAC` and self-service POS `S11 Bar`. One till is signed in with the API key of `S11 Bar`, and a member is signed in on that till with their PIN.
- **Actions:** The admin opens `S11 Bar`, types a new name without saving, clicks `Unpair all devices`, reads the dialog and cancels. Then the admin clicks it again and confirms.
- **Visible outcome:** Cancelling changes nothing. After confirming, the header says that all devices are unpaired. `S11 Bar` is still open, with the unsaved name still in the field.
- **Backend check:** Before confirming, the till's token and the member's token can both be renewed. Afterwards renewing either one gets `401 INVALID_TOKEN`, and the API key gets `401 INVALID_CREDENTIALS`. The point of sale still exists under its old name, its account is still active, and it has a `point_of_sale.unpair` audit entry. A newly paired till works again.

### S12: Admin gives one point of sale its own theme, and only that till changes colour
- **Preconditions (Scenario CLI):** Arrange organ `S12 BAC` with the theme Grolsch green, and two cashier-mode tills of that organ, `S12 Bar` and `S12 Terrace`.
- **Actions:** The admin opens `S12 Bar`, picks `IVV navy` as its theme and saves. Then the admin switches it to self-service and saves, and last picks `Automatic` and saves.
- **Visible outcome:** At first the page says that the till follows its owner, now Grolsch green. After the first save, a device paired to `S12 Bar` is navy and one paired to `S12 Terrace` is still green. `S12 Bar` stays navy in self-service mode. With `Automatic` it turns SudoSOS red, because it is now a self-service till.
- **Backend check:** `themeOverride` is `ivv-navy` on `S12 Bar` only, and `null` again after `Automatic`. An already open till shows a new theme within a minute, when it reloads its point of sale.

---

## 6. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (`file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Six Tier 1 backend issues (`BE-pos-list-filters`, `BE-pos-swagger-and-validation`, `BE-pos-delete-user-cleanup`, `BE-pos-audit-and-relations`, `BE-pos-associates-cleanup`, `BE-pos-private-container-propagation`) plus 2 Tier 2 items (`BE-pos-containers-endpoint-revisions`, `BE-pos-api-key-management`) affect POS filtering/sorting, Swagger/validation, deletion cleanup, audit logs, associates, and private container propagation. | Fix all Tier 1 blockers (and Tier 2 hardening items) on `develop` and sync to `next` before Stage B. | Approved (2026-12-21): Noel will fix all Tier 1 and Tier 2 POS backend items in one go on `develop`. |
| `N2` | Production `SudoSOS - *` roles (`docs/backend-nuance-audit.md` §4 gap) vs `canOpenPointsOfSale`: `GET /v1/points-of-sale` requires `PointOfSale:get:all:*` (`point-of-sale-controller.ts:86-90`), while `canOpenPointsOfSale` currently accepts `organ` grants too (`packages/api/src/backoffice-access.ts`). Default `Seller` already holds `PointOfSale:get:{own,organ,all}:*` (`default-roles.ts:233`), whereas launching a physical till (`GET /v1/authentication/points-of-sale/:id`) stays scoped to `User:authenticate:{own,organ}:pointOfSale`. | Narrow `canOpenPointsOfSale` to `PointOfSale:get:all:*` (dropping `/users/:id/points-of-sale` fallback, matching `catalog` N5); `Seller` keeps full read-only access to `/points-of-sale`. | Approved (2026-12-21). |
| `N3` | Till pairing & API keys: `POST/DELETE /v1/users/:id/authenticators/key` reject `POINT_OF_SALE` users with `404` (`user-controller.ts:624,653`, `user-service.ts:276-279`), and `PointOfSaleResponse` omits `user.id`. Meanwhile `GET /v1/authentication/points-of-sale/:id` already pairs tills via operator session exchange. | Keep till pairing in `pos/till-pairing` and track POS API-key endpoints as Tier 2 (`BE-pos-api-key-management`), rather than exposing key management in `backoffice/points-of-sale`. | Approved (2026-12-21). |
| `N4` | Switching an existing POS from Cashier mode to Self-service mode: backend keeps `cashierRoles` when `useAuthentication: true` and ignores them at checkout (`transaction-service.ts:457-470`). Also, should the create organ picker restrict to `active: true` organs only (`ownerIsOrgan` currently checks `deleted: false` only, `general-validators.ts:57-61`)? | Preserve `cashierRoles` non-destructively when toggling to Self-service (shown read-only with a note that they apply only in Cashier mode), and filter the create organ picker to `active: true, deleted: false` organs. | Approved (2026-12-21). |
| `N5` | Private container propagation & cross-organ transactions: flipping a container to `public: false` leaves other organs' POSs unable to save (`BE-pos-private-container-propagation`, `container-service.ts:322-345`); and `GET /v1/points-of-sale/:id/transactions` checks `Transaction:get:<posRelation>:*` against the POS owner (`point-of-sale-controller.ts:126-131`). | Promote `BE-pos-private-container-propagation` to Tier 1 (transactionally auto-detach from other organs' POSs when `public` becomes `false`, matching `deleteContainer`) and keep `GET /v1/points-of-sale/:id/transactions` POS-owner-scoped as-is. | Approved (2026-12-21): `N5a` transactional auto-detach on `develop`, `N5b` keep POS-owner-scoped Transactions as-is. |
| `N6` | A till token renews itself for as long as the device is used, so a stolen tablet stays paired (`specs/pos/till-pairing.md` `N3`). | One point of sale may run on several devices. "Unpair all devices" ends every token of that point of sale and keeps the point of sale itself. The new POS does not go live without it. | Approved (2026-12-24) as `N3` of `pos/till-pairing`; this amendment adds no new question. |
| `N7` | A till only had the theme of its owner organ, and a self-service till had none. Changing the organ's theme also recolours its other tills and the wallets of its members. | Store a theme on the point of sale itself (`PointOfSale.themeOverride`). It applies in both modes and wins over the owner's theme. | Approved (2026-12-25). |

---

## 7. API & Data Contract

### Generated `@sudosos/api` hooks & domain wrapper (`packages/api/src/domains/points-of-sale.ts`)
Wrap generated `@tanstack/react-query.gen.ts` factories with `staleTime: 0` and clean invalidation:
- `usePointsOfSaleList(params, enabled)` -> `GET /v1/points-of-sale` (`take`, `skip`, `name`, `ownerId`, `useAuthentication`).
- `usePointOfSale(posId, enabled)` -> `GET /v1/points-of-sale/{id}` (`PointOfSaleWithContainersResponse` — one request holds the till and its containers).
- `usePointOfSaleAssociates(posId, enabled)` -> `GET /v1/points-of-sale/{id}/associates`.
- `usePointOfSaleTransactions(posId, params, enabled)` -> `GET /v1/points-of-sale/{id}/transactions`.
- `usePointOfSaleTransaction(id, posId)` -> `GET /v1/transactions/{id}`, not found when another till made the sale.
- `useCreatePointOfSale()` -> `POST /v1/points-of-sale`, invalidates `getAllPointsOfSaleQueryKey`.
- `useUpdatePointOfSale(posId)` -> `PATCH /v1/points-of-sale/{id}`, invalidates list, detail, and associates keys.
- `useUnpairPointOfSale()` -> `POST /v1/points-of-sale/{id}/unpair`, invalidates nothing: no response the backoffice reads contains the pairing.
- `useDeletePointOfSale(posId)` -> `DELETE /v1/points-of-sale/{id}`, invalidates list and marks detail keys stale without refetching.
- Reuse existing `useCatalogOrgans` (`GET /v1/users?type=ORGAN`), query eligible containers for the modal picker via two server-side filtered calls (`GET /v1/containers?ownerId=<posOwner>&containerName=<q>&take=50` + `GET /v1/containers?public=true&containerName=<q>&take=50`, deduplicated so >25 containers never drop eligible items), and reuse `useRoles({ enabled })` from the access-control slice (`GET /v1/rbac/roles`, filtered client-side to `systemDefault === false`).

### Zod schemas & URL search-param state (`apps/backoffice/src/features/points-of-sale/hooks/pos.pure.ts`)
- Directory URL params: `?q=`, `owner=`, `mode=all|self-service|cashier`, `page=`, `pageSize=`.
- Detail URL params: `?tab=overview|associates|transactions`, `tpage=`, `open=` (ids of the expanded containers), `transaction=` (the open receipt).
- Create/Edit Zod schemas: trimmed non-empty `name` (1-64 chars), required `ownerId` on create, `useAuthentication: boolean`, `containerIds: number[]`, optional `cashierRoleIds: number[]`.

### Scenario CLI (`backend/cli/scenario/backoffice-points-of-sale.ts`)
- `arrange-pos` (`--name`, `--organ-name`, `--use-authentication`, `--container-id`, `--cashier-role-name`) via `new PointOfSaleService().createPointOfSale(...)`.
- `arrange-pos-purchase` (`--pos-id`, `--buyer-email` or `--card`) via `TransactionService` / `TerminalPaymentService`.
- `inspect-pos` (`--pos-id`) returning `PointOfSale` row, `currentRevision`, `deletedAt`, dedicated `pos.user` (`deleted`, `active`), `cashierRoles`, and `AuditLogEntry` actions.
- Reuse `arrange-catalog-organ`, `arrange-container`, `arrange-product`, `arrange-user`, `arrange-custom-role`, and `arrange-purchase` from existing Scenario CLI modules.

### New `@sudosos/ui` primitives
- None required. Compose existing `TableCard` (shared `DataTable`, loading/empty/failed states and `PaginationFooter`), `Card`, `Dialog`, `Select`, `Checkbox`, `Badge`, `Tabs`, `Money`, `Alert`, `EmptyState`, `Skeleton`, `BackofficeBreadcrumb`, and `UnsavedChangesGuard`.

---

## 8. Verification Checklist (Stage B Definition of Done)

- [x] Stage A Nuance Auditor run in a fresh read-only subagent and confirmed findings folded in.
- [x] All Maintainer Nuance Questions (`N1`-`N5`) answered and recorded in Section 6.
- [x] Tier 1 backend blockers merged to `develop`, synced to `next`, and `@sudosos/api` regenerated.
- [x] Playwright acceptance suite `e2e/specs/backoffice/points-of-sale.spec.ts` passes `S1`-`S10` with `maskTimestamps: true` proof screenshots and zero unexpected `403`s.
- [x] Unit/component tests cover `pos.pure.ts`, views, forms, and dialogs without dropping `apps/backoffice` coverage below the CI ratchet.
- [x] Storybook stories cover loading, empty, error, loaded, and narrow-role states with a11y checks passing.
- [x] `pnpm check`, `pnpm build:apps`, and `pnpm verify backoffice/points-of-sale` pass cleanly.
- [x] "Unpair all devices" (`S11`) passes `pnpm check`, `pnpm build:apps` and `pnpm verify backoffice/points-of-sale`.
- [x] Project #14 card updated to `Verified` on merge.

---

## 9. Backend Defects Observed (Perfect-World Policy)

Every `BE-*` key below is mirrored in `specs/BACKEND_ISSUES.md`.

| ID | Tier | Defect & Evidence (`file:line`) | Action |
|---|---|---|---|
| `BE-pos-list-filters` | Tier 1 (Blocker) | `GET /v1/points-of-sale` accepts only `take`/`skip` (no `name`, `ownerId`, or `useAuthentication` filters; `PointOfSaleParameters.ownerId` is unwired and `public` is dead code; logs `req.body` on GET), sorts by revision `createdAt ASC` so edited tills jump to the end of the directory (`point-of-sale-service.ts:360`), and omits `containerCount` (`backend/src/controller/point-of-sale-controller.ts:183-208`, `backend/src/service/point-of-sale-service.ts:52-75,297-364`). | Add `name`, `ownerId`, and `useAuthentication` query filters, stable ordering (`name ASC, pointOfSaleId ASC`), and `containerCount` on `PointOfSaleResponse` on `develop` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-swagger-and-validation` | Tier 1 (Blocker) | `PointOfSaleAssociateUsersResponse` types `owner`/`ownerMembers`/`cashiers` as `BaseUserResponse` (dropping `email` returned at runtime) and `UserWithIndex` omits `allOf|UserResponse` (`point-of-sale-response.ts:96-114`), `PointOfSaleResponse.owner` omits `.required` (`:53`), `UpdatePointOfSaleRequest` requires `id` in body despite path `:id` (`point-of-sale-request.ts:79,83`), `POST /v1/points-of-sale` returns `200` instead of `201` and throws `500` on missing owner (`point-of-sale-controller.ts:154-166`), `GET /:id` hangs when `revisions[0]` is empty (`:232-236`), `PATCH /:id` turns `NotFoundError` into `500` (`:349-352`), POS `name` uses `stringSpec()` and is never trimmed (overflowing `varchar(64)` on padded strings, `point-of-sale-request-spec.ts:95`, `point-of-sale-service.ts:214`), `ownerId` uses `userMustExist` instead of `ownerIsOrgan` (`:103`), and `validContainerRequestOrId` still has a dead object branch (`:47-55`). | Fix Swagger DTOs (using `UserResponse` for associates), status codes, error handling, trimmed `catalogNameSpec`/`ownerIsOrgan`, and remove dead `ContainerParams` branch on `develop`, then regenerate `@sudosos/api` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-delete-user-cleanup` | Tier 1 (Blocker) | `PointOfSaleService.deletePointOfSale` (`point-of-sale-service.ts:278-284`) soft-removes `PointOfSale` without loading `user`, soft-deleting/deactivating `pos.user`, or removing its `KeyAuthenticator`, so active POS tokens keep refreshing and calling APIs after deletion (`backend/src/index.ts:171-189`). Note: cannot call `UserService.closeUser` directly because it omits `allowPos: true` and calls `BalanceService.getBalance` (`user-service.ts:535-545`, `balance-service.ts:360`). | Load `user` and atomically soft-delete/deactivate `pos.user` + delete its `KeyAuthenticator` inside `deletePointOfSale` on `develop` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-audit-and-relations` | Tier 1 (Blocker) | POS create/update/delete write zero `AuditLogEntry` rows and `updatePointOfSale` checks existence outside the service transaction (`audit-log-entry.ts:36-93`, `point-of-sale-controller.ts:154-166,320-353,520-541`), and `PointOfSaleController` lacks a `mutateRelation` split so non-`all` callers receive `403` instead of `404` on missing/deleted POSs (`:565-584`). | Wrap lookup, mutation, and `POINT_OF_SALE` audit writes in one DB transaction and add `mutateRelation` (`404`-before-`403`) on `develop` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-associates-cleanup` | Tier 1 (Blocker) | `GET /v1/points-of-sale/:id/associates` includes soft-deleted organ members (`om.user.deleted`), returns `ownerMembers` unsorted by `index`, mixes `parseUserToResponse` and `asUserResponse(u, true)`, fetches `cashierUsers` unpaginated, and has wrong Swagger `@return` text ("transactions") (`backend/src/controller/point-of-sale-controller.ts:452-510`). | Filter deleted organ members, sort `ownerMembers` by `index`, unify `asUserResponse` serialization, and fix Swagger `@return` on `develop` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-private-container-propagation` | Tier 1 (Blocker) | Flipping a container from `public: true` to `public: false` still propagates the new revision to other organs' POSs in `ContainerService.propagateContainerUpdate`, causing subsequent `PATCH /v1/points-of-sale/:id` requests to fail with `400 CONTAINER_NOT_PUBLIC` (`backend/src/service/container-service.ts:253-255,322-345`). | When `public` becomes `false`, atomically auto-detach the container from other organs' current POS revisions inside `updateContainer`'s transaction (same pattern as `deleteContainer`) on `develop` before Stage B. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-containers-endpoint-revisions` | Tier 2 (Hardening) | `GET /v1/points-of-sale/:id/containers` passes `posRevision: undefined` to `ContainerService.getContainers`, returning every historical `ContainerRevision` ever attached to any past revision of that POS (`backend/src/controller/point-of-sale-controller.ts:386-389`, `backend/src/service/container-service.ts:401-415`). | Stage B reads current containers from `GET /v1/points-of-sale/:id`; fix `posRevision: pos.currentRevision` on `develop`. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-api-key-management` | Tier 2 (Hardening) | `POST/DELETE /v1/users/:id/authenticators/key` and `GET /v1/users/:id/authenticators` reject `POINT_OF_SALE` users with `404 USER_NOT_FOUND` (missing `allowPos: true`), and `PointOfSaleResponse` does not expose `pos.user.id` (`backend/src/controller/user-controller.ts:508,624,653`, `backend/src/service/user-service.ts:276-279`). | Fix on `develop` alongside POS hardening; Backoffice UI stays deferred (`N3`). **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-10` | Tier 2 (Hardening, existing) | Buyer `ofAge` alcohol checks remain frontend-only (`useAuthentication` and `cashierRoles` server enforcement shipped in PR #405). | Tracked under `pos/checkout` in `specs/BACKEND_ISSUES.md`. |
| `BE-pos-associates-private-fields` | Tier 2 (Hardening, found in Stage B) | `GET /v1/points-of-sale/:id/associates` strips only `email`; `ofAge`, `canGoIntoDebt`, `memberId`, `expiryDate` and similar fields reach everyone who may read the till (`backend/src/controller/point-of-sale-controller.ts:509-536`). | Return only the name fields, plus `email` with `User:get:all:email`, on `develop`. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
| `BE-pos-update-lost-write` | Tier 2 (Hardening, found in Stage B) | `PATCH /v1/points-of-sale/:id` replaces name, mode and containers as a whole without a revision check, so a save from a stale page undoes another admin's change (`backend/src/service/point-of-sale-service.ts:358-425`). | The UI sends the `revision` it started editing from and asks for a reload on `409 POS_REVISION_OUTDATED`. **Shipped** (see `specs/BACKEND_ISSUES.md`). |
