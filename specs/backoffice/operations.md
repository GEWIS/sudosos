# Slice Spec: `backoffice/operations`

- **App:** `backoffice`
- **Domain:** Operations
- **Wave:** `3`
- **Status:** `Approved`
- **Backend controllers:** `backend/src/controller/banner-controller.ts` (active now), `backend/src/controller/root-controller.ts` (`GET /open/banners` read-only reference), `backend/src/controller/server-settings-controller.ts` (deferred), `backend/src/controller/sync-controller.ts` (deferred)
- **Domain docs:** `backend/src/entity/banner.ts:22-81`, `backend/src/controller/request/banner-request.ts:25-40`, `backend/src/controller/request/validators/banner-request-spec.ts:34-73`, `backend/src/helpers/image-validation.ts:55-131`, `backend/docs/content/general/3-system-architecture.md`
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md` plus fresh-context Nuance Auditor run (`docs/nuance-auditor-prompt.md`) on this draft
- **Related work:** depends on `specs/backoffice/shell.md` for `/backoffice/login`, RBAC-filtered navigation registration and the authenticated layout. Uses `BE-banner-image-serving`, `BE-banner-request-required`, `BE-banner-active-pagination`, `BE-banner-expired-timezone` and `BE-banner-image-atomicity` from `specs/BACKEND_ISSUES.md`.

> **Quarantine rule:** Author and implement this slice strictly from backend sources (`backend/src/`, `backend/docs/content/general/`, `backend/test/`, git history). Do not read or copy legacy `frontend/`.

## 1. User Stories (Parity Checklist)

- [ ] An administrator can browse banners with image, name, duration, stored active flag, date window and expired state, filter by active/expired, sort by start date, and keep filters and page in the URL (`S1`)
- [ ] An administrator can create a banner with name, duration, start/end date and active flag (`S2`)
- [ ] Invalid input shows field-level errors or the server validation message without losing input (`S3`)
- [ ] An administrator can edit a banner and its image; editing an expired banner requires moving the end date into the future (`S4`)
- [ ] An administrator can upload or replace an image, with immediate client checks matching the server's format, resolution and 8:1 aspect rules (`S5`)
- [ ] An administrator can delete a banner, removing its image file too (`S6`)
- [ ] A user without `Banner` permissions sees no Operations/Banners link and receives 403 from the API (`S7`)
- [ ] During maintenance, a non-override session is blocked with the maintenance notice while an override administrator can manage banners (`S8`)

**Active now:** banners admin. **Deferred in this file:** maintenance and Wrapped toggles (`PUT /server-settings/maintenance-mode`, `GET/PUT /server-settings/wrapped-enabled`; maintenance state is read from `GET /ping`), user sync preview (`GET /sync/user` is dry-run only; real sync runs through `cron.ts:158` and `maintenance.ts:144`), and live server logs (no backend endpoint exists). Their stories will be added to this file before implementation; see Section 3.

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| **Auth surface** | **Authenticated (all):** `/v1/banners` is mounted after `TokenMiddleware` (`index.ts:186-187` before `:293`). `GET /v1/open/banners` is mounted on the pre-auth `RootController` (`index.ts:231-234`) and is not used by the backoffice; POS uses it and must filter `active` and dates client-side. | `backend/src/index.ts:186-187,231-234,293`; `backend/src/controller/root-controller.ts:64-68,90-116` |
| **RBAC permissions** | `get:all:Banner:*` for `GET /banners`, `/banners/:id`, `/banners/active`; `create:all:Banner:*` for `POST /banners` and `POST /banners/:id/image`; `update:all:Banner:*` for `PATCH /banners/:id`; `delete:all:Banner:*` for `DELETE /banners/:id`. Only the `Super admin` default role (`LOCAL_ADMIN`) holds `Banner` grants (`admin` = own/all get/update/create/delete); `NODE_ENV=development` bypasses RBAC, so proof runs under `NODE_ENV=test`. | `backend/src/controller/banner-controller.ts:68-106`; `backend/src/rbac/default-roles.ts:207-219,27-32`; `backend/src/rbac/role-manager.ts:82` |
| **Allowed `UserType`s** | No explicit type list on `BannerController`; access follows roles. Default `Super admin` is bound to `LOCAL_ADMIN`; custom roles with `Banner` grants can be assigned to other types. The shell does not whitelist types. | `backend/src/rbac/default-roles.ts:207-208,219`; `backend/src/middleware/token-middleware.ts:95-138` |
| **`active: false` behavior** | Allowed: `TokenMiddleware` checks only `deleted`, not `active`. An admin account marked inactive keeps whatever permissions its roles grant. | `backend/src/middleware/token-middleware.ts:119-131` |
| **`acceptedToS: NOT_ACCEPTED`** | 403 on every `/v1/banners` route. Backoffice routes pre-ToS sessions to `/backoffice/tos` first and refreshes the token after acceptance (shell spec S3). | `backend/src/middleware/restriction-middleware.ts:94-99`; `backend/src/controller/user-controller.ts:148-157` |
| **`deleted: true` behavior** | Rejected with `403 Invalid token supplied.`; the client signs out and clears `jwt_token`. | `backend/src/middleware/token-middleware.ts:119-130` |
| **Maintenance mode (`503`)** | `/v1/banners` has no `availableDuringMaintenance` override, so every banner request returns 503 unless the token's `overrideMaintenance` claim is true (`Super admin` has `override:all:Maintenance:*`). The claim is baked into the JWT at login and `/refreshToken` re-signs the payload verbatim, so a mid-session role grant needs a fresh login, not a refresh. `GET /v1/open/banners` is pre-auth and also returns 503 for everyone in maintenance. | `backend/src/controller/banner-controller.ts:68-106`; `backend/src/middleware/restriction-middleware.ts:79-85`; `backend/src/rbac/default-roles.ts:210-212`; `backend/src/service/authentication-service.ts:563-565`; `backend/src/authentication/token-handler.ts:109-117` |
| **Client-enforced-only rules** | Mirror backend validation in the form (name non-empty, positive integer duration, valid dates, `endDate > startDate`, `endDate` not in past) and pre-check image format/dimensions/aspect ratio with the server's constants; still surface server 400 errors. Gate navigation and actions with `can(...)`. Never infer POS banner visibility from the stored `active` flag and dates because the backend does not enforce a combined visibility rule; the legacy POS predicate is `image && active && startDate <= now && endDate >= now` (Section 5 N1), and the form help text must state it. | `backend/src/controller/request/validators/banner-request-spec.ts:34-73`; `backend/src/helpers/image-validation.ts:55-131`; `backend/src/service/banner-service.ts:122-140`; `frontend/apps/point-of-sale/src/stores/banner.store.ts:21-26` |

### Banner visibility semantics checked in backend docs, tests and legacy POS

- Entity JSDoc calls `active` "Whether the banner is active. Overrides start and end date" (`backend/src/entity/banner.ts:43-49`) and says start/end dates control visibility (`:22-30`).
- The API never computes a combined visibility rule: `GET /banners` filters `active` and `expired` independently (`expired` means `endDate <= now`, `expired=false` means `endDate > now`), and both filters can be combined (`backend/src/service/banner-service.ts:122-140`; tests in `backend/test/unit/controller/banner-controller.ts:229-260,264-313,359-390`).
- `GET /banners/active` selects only `active = true` and ignores dates (`backend/src/controller/banner-controller.ts:345-365`; tests `:412-460`).
- `GET /open/banners` returns every banner unfiltered with pagination only (`backend/src/controller/root-controller.ts:90-116`; `docs/backend-nuance-audit.md:24`).
- The legacy POS (`frontend/apps/point-of-sale`) fetches all pages of `GET /open/banners` once on login-screen mount (`src/stores/banner.store.ts:13-19`, `src/components/Banner/BannerComponent.vue`) and filters client-side with `image && active && startDate <= now && endDate >= now` (`src/stores/banner.store.ts:21-26`), where `now` is `new Date().toISOString()` and both boundaries are inclusive. It therefore hides expired and not-yet-started banners even when `active = true`, hides inactive banners inside the window, and hides banners without an image; the `active` JSDoc "overrides dates" claim is not honored by the POS. Images resolve to `${origin}/static/banners/${image}` (`src/utils/imageUtils.ts:9-11`); production and test deployments serve that path via the abc-deployments static service (`../abc-deployments/sudosos/base/static/`, `overlays/production/traefik/ingressroute.yaml:94`, `overlays/test/traefik/ingressroute.yaml:84`). There are no banner visibility tests in the legacy POS.
- For the backoffice admin view, show the stored `active` flag and the date state (`Scheduled`, `Current`, `Expired`) as separate facts, and explain the legacy POS rule in the form help text: a banner appears in POS only when it is active, inside its start/end window and has an image.

## 3. Scope & Non-Goals

- **In scope (this iteration — banners):**
  - Route `/operations/banners` registered under the authenticated backoffice tree with a `Banner` permission-gated navigation entry under domain `Operations`.
  - Banner form help text states the legacy POS visibility rule: active, within the start/end window, and with an uploaded image.
  - Banner table: image thumbnail or empty placeholder, name, duration in seconds, stored active badge, start/end dates in local display, derived date status (`Scheduled`, `Current`, `Expired`) as a separate badge, created/updated metadata if useful. Filters `active`, `expired`, sort order `ASC`/`DESC` (default `DESC`), pagination (`take`/`skip`) stored in typed URL search params so reload/back navigation restores them.
  - Create banner flow (name, duration, active, start date/time, end date/time local inputs converted to ISO strings), then optional image upload on the created banner.
  - Edit banner flow (full body included because `PATCH /banners/:id` validates like POST), replace image, delete with confirmation.
  - Image upload with client-side pre-check (PNG/JPEG/WebP/GIF, >= 512×64, 8:1 ±20%) and server error surfacing. Preview selected file locally; persisted image URL is the same-origin `/static/banners/<image>` contract (Section 5 N4).
  - Empty, loading, failed, stale/refetching and loaded states for the view, with skeletons matching loaded row geometry.
- **Deferred to later operations iterations (tracked here, not implemented now):**
  - **Server settings:** maintenance toggle (`PUT /server-settings/maintenance-mode`, maintenance state read from `GET /ping`, emits POS WebSocket) and Wrapped toggle (`GET/PUT /server-settings/wrapped-enabled`; GET policy allows any JWT, PUT requires `update:all:ServerSettings:wrappedEnabled`).
  - **User sync preview:** `GET /sync/user` dry-run only (`getUserSyncResults`), requires `get:all:User:*`, returns `{ users: { passed, failed, skipped } }` with only id/name/type, 400 when no sync service is configured; no trigger endpoint exists, so "preview/trigger" needs a maintainer decision or backend PR. Its Swagger response is an untyped object.
  - **Live server logs:** no backend endpoint or WebSocket event exists; deferred until a backend contract exists.
  - **Simple files:** `SimpleFileController` is mounted only under `NODE_ENV=development` (`backend/src/index.ts:322-325`); banners do not need it (images upload through `POST /banners/:id/image`).
- **Out of scope:**
  - POS banner display and `/open/banners` client filtering (`pos/checkout`).
  - Product image upload (`backoffice/catalog`).
  - Audit-log viewing (`backoffice/financial-reporting`), even though banner mutations may be logged by the server logger.

## 4. Acceptance Scenarios

### S1: An administrator browses, filters and sorts banners and keeps the view in the URL
- **Actor:** `LOCAL_ADMIN` (Super admin).
- **Precondition (Scenario CLI):** new `backend/cli/scenario/backoffice-operations.ts` arranges banners through `BannerService`/entities: an active current banner, an inactive future banner, and an expired banner with `active: true`; attach images where the fixture supports it.
- **Action:** Opens `/backoffice/operations/banners`, toggles the active filter and the expired filter, changes order to ascending, goes to a second page, then reloads and uses browser Back.
- **Visible outcome:** Table shows name, image/placeholder, duration, active badge and separate date-state badge (`Scheduled`, `Current`, `Expired`) and dates; filters/order/page are in URL search params and survive reload and Back; loading skeleton has the same row geometry as loaded rows; an empty filter result shows the same table area with empty message.
- **Backend side effect:** Requests go to `GET /banners` with `active`, `expired`, `order`, `take`, `skip`; no `/open/banners` request from the backoffice.

### S2: An administrator creates a banner and sees it in place
- **Actor:** `LOCAL_ADMIN`.
- **Precondition (Scenario CLI):** reset DB state; no banners (or known baseline count).
- **Action:** Opens create form, fills name, duration in seconds and a future start/end window, sets active, submits.
- **Visible outcome:** Success appears only after the server confirms; the dialog/form closes or resets, and the new banner appears in the list without a reload. The row shows the stored active flag and `Scheduled`/`Current` based on the entered dates.
- **Backend side effect:** Exactly one `POST /banners` 200; a `banners` row exists with matching name, duration, active, startDate and endDate; `GET /banners` invalidates and returns it.

### S3: Invalid banner input is rejected without losing what was entered
- **Actor:** `LOCAL_ADMIN`.
- **Precondition:** baseline banners.
- **Action:** Tries empty name, zero/negative/fractional duration, `endDate <= startDate`, and an `endDate` in the past; also submits a payload the client lets through but the server rejects (for example boundary timestamp just in the past).
- **Visible outcome:** Field-level messages appear next to the relevant input (or the server's validation message in an alert); the form keeps the typed values and stays open; no optimistic row appears.
- **Backend side effect:** For client-rejected cases, no request is sent. For server-rejected cases, `POST /banners` or `PATCH /banners/:id` returns 400 `{ valid: false, errors: [...] }`; no banner is created or changed.

### S4: An administrator edits a banner; an expired banner needs a future end date
- **Actor:** `LOCAL_ADMIN`.
- **Precondition (Scenario CLI):** one banner with an image and a future date window; one expired banner (`endDate <= now`).
- **Action:** Edits the active banner's name/duration/dates/active and saves; opens the expired banner, changes only its name (keeping past end date), submits; then sets a future end date and submits.
- **Visible outcome:** First edit updates the row in place and keeps the existing image. The expired-banner edit with a past end date shows the validation error. After moving the end date to the future it saves and the date-state badge leaves `Expired`.
- **Backend side effect:** One `PATCH /banners/:id` full body per successful save; image relation unchanged; failed case returns 400 with `endDate: End date cannot be in the past.`; successful case stores the new fields.

### S5: An administrator uploads a valid image and invalid uploads are rejected with reasons
- **Actor:** `LOCAL_ADMIN`.
- **Precondition (Scenario CLI):** a created banner without an image; fixtures/synthetic image buffers for valid and invalid cases.
- **Action:** Uploads a valid 1024×128 PNG; then tries a wrong-aspect-ratio image, a too-small image, and a disallowed format (if a fixture can trigger server validation), and an upload where the banner id no longer exists (404).
- **Visible outcome:** Valid upload shows a preview and the banner row's image indicator updates after refetch without a reload. Invalid uploads show the server's reason from the plain JSON string body (or the plain string for a missing/duplicate `file` field, or the HTTP error for 404) and keep the form usable; the file input can be retried.
- **Backend side effect:** `POST /banners/:id/image` multipart field `file`; valid returns 204 and replaces/creates `BannerImage`; invalid returns 400 with a bare JSON string (`validation.fail.value`, not `{ valid: false }`) and leaves any existing image untouched; the total banner request count matches the actions.

### S6: An administrator deletes a banner and its image is removed
- **Actor:** `LOCAL_ADMIN`.
- **Precondition (Scenario CLI):** a banner with an image.
- **Action:** Opens delete confirmation and confirms; cancels once on a second banner to verify no request is sent.
- **Visible outcome:** The row disappears after the server confirms with no reload; cancel keeps the row; pending state disables the confirm control.
- **Backend side effect:** `DELETE /banners/:id` 204; banner and its `BannerImage` row/file are gone (`BannerService.deleteBanner`, `FileService.deleteEntityFile`); cancel sends no DELETE.

### S7: A non-admin cannot open banners or call the API
- **Actor:** `LOCAL_USER` without a `Banner` role.
- **Precondition (Scenario CLI):** arranged `LOCAL_USER`; maybe custom role without `Banner`.
- **Action:** Signs in to `/backoffice/`, looks for Operations/Banners navigation, then opens `/backoffice/operations/banners` directly.
- **Visible outcome:** No Operations/Banners link is shown; direct route access shows a not-authorized state (or landing/no-tools if the route is guarded) and no banner data; no destructive controls render.
- **Backend side effect:** Direct API probes `GET /banners`, `POST /banners`, `PATCH /banners/:id`, `DELETE /banners/:id`, `POST /banners/:id/image` with the user's token all return 403; DB state unchanged.

### S8: Maintenance blocks ordinary sessions while an override administrator can manage banners
- **Actor:** `LOCAL_ADMIN` (override) and `LOCAL_USER`.
- **Precondition (Scenario CLI):** banners arranged; `set-maintenance --on`.
- **Action:** Signed-in non-override session reloads `/backoffice/operations/banners`; override admin signs in and opens the banners page.
- **Visible outcome:** Non-override sees the maintenance notice instead of content and keeps the token; override admin sees the maintenance banner plus the loaded banners, and can create/edit/delete. Teardown turns maintenance off.
- **Backend side effect:** Non-override token gets 503 on `GET /banners`; override token gets 200 and mutations succeed; `GET /ping` returns `{ maintenanceMode: true }`.

## 5. Maintainer Nuance Questions (Stage A Sign-Off)

| ID | Nuance / edge case (with `file:line`) | Proposed behavior | Maintainer call |
|---|---|---|---|
| `N1` | Backend docs say `active` "overrides start and end date" (`entity/banner.ts:43-49`), but no backend code or test defines combined visibility; `GET /banners` filters `active` and `expired` independently (`banner-service.ts:122-140`), `/banners/active` ignores dates (`banner-controller.ts:345-365`), and `/open/banners` returns all banners (`root-controller.ts:90-116`). Legacy POS fetches `/open/banners` once and filters `image && active && startDate <= now && endDate >= now` (`frontend/apps/point-of-sale/src/stores/banner.store.ts:13-26`), so `active: true` does not bypass dates and an image is required. | Backoffice shows stored `active` as its own badge and date state (`Scheduled`/`Current`/`Expired`) separately; filters map directly to backend query params; form help text states the POS rule (active + within date window + image). | Resolved: POS behavior is option (b) plus image required; legacy POS predicate is the reference until `pos/checkout` migrates. |
| `N2` | `PATCH /banners/:id` requires a full body and re-runs `endDateNotInPast`; an expired banner cannot be edited without moving `endDate` into the future (`banner-request-spec.ts:47-53,66-71`, `banner-service.ts:173-188`). | Edit form always sends all fields; when editing an expired banner, show why a past end date is rejected and require a future end date before save; expose this in the spec story S4 as current behavior. | Accepted (proposed) |
| `N3` | Create is two requests (`POST /banners`, then `POST /banners/:id/image`); there is no image delete endpoint, only replace via the same upload route or delete-banner (`banner-controller.ts:155-203,205-251`; `file-service.ts:195-236`). Backend image replace/delete is non-atomic (`BE-banner-image-atomicity`). | If image upload fails after create, keep the created banner and show the upload error with retry on that banner; do not auto-delete it. Replacing an image overwrites the old file; removing an image requires deleting the banner. | Accepted (proposed) |
| `N4` | `BannerResponse.image` is a filename only, and Express mounts `/static/*` only when `NODE_ENV=development`; production and test deployments already serve `/static/banners` from the shared data volume via the `abc-deployments` static Caddy service and Traefik `/static` route (`../abc-deployments/sudosos/base/static/configmap.yaml`, `../abc-deployments/sudosos/base/static/deployment.yaml`, `overlays/production/traefik/ingressroute.yaml:94`). Local `NODE_ENV=test`/verify has no `/static` proxy because apps run on separate `vite preview` ports. | Use the same-origin `/static/banners/<image>` contract in the backoffice and POS; no backend change. In Stage B verify, proxy `/static` to the backend or intercept it in the e2e harness; keep local preview for a just-selected file. | Accepted — production serving confirmed in `abc-deployments`; backend PR #346 closed as redundant; verify static proxy remains Stage B work. |
| `N5` | `BannerRequest` Swagger marks every field optional although the async validator requires name, duration and dates (`banner-request.ts:24-40`, `banner-request-spec.ts:66-71`, `BE-banner-request-required`). | Track `BE-banner-request-required` as backend hardening; the frontend validates all required fields with Zod and sends full bodies. No client cast workaround. | Accepted (proposed) |

## 6. API & Data Contract

- **Generated operations (`packages/api/src/generated/sdk.gen.ts`):** `getAllBanners` (`GET /banners`), `getBanner` (`GET /banners/{id}`), `create` (`POST /banners`, generic operationId `create`), `update` (`PATCH /banners/{id}`, operationId `update`), `delete_` (`DELETE /banners/{id}`, operationId `delete`), `updateImage` (`POST /banners/{id}/image`, multipart field `file`), `getActive` (`GET /banners/active`; not needed for the admin page).
- **Domain wrapper (`packages/api/src/domains/banners.ts`):**
  - Wrap generated operations so the rest of the app never imports `create`/`update`/`delete_` directly.
  - Query hooks/options: `useBanners(filters)` using `getAllBannersQueryOptions` with `{ query: { take, skip, active, expired, order } }` (omit undefined filters), and any single-banner read needed for edit refetch. Default freshness for admin lists, explicit invalidation after mutations.
  - Mutations: create, update, delete, upload image. On success invalidate all banner list queries (`getAllBannersQueryKey`) and the affected `getBannerQueryKey`/`getActiveQueryKey`; no optimistic image preview persisted until upload confirms.
  - Error normalization via `@sudosos/api` `ApiError`: BannerRequest 400s from `POST /banners` and `PATCH /banners/:id` are `{ valid: false, errors: string[] }`; image-upload 400s and invalid query 400s (`order`, pagination on `GET /banners`) are plain strings; keep the two parsers distinct. Surface 403/404/503 distinctly.
  - Query parameters: send strict booleans (`active=true|false`, `expired=true|false`) and `order=ASC|DESC`; omit unset filters. Backend `asBoolean` treats every value except `1`/`true` as `false`, so garbage silently becomes an inactive filter rather than an error.
  - Tests: unit tests for query key invalidation and 400/error mapping; exports added to `packages/api/src/index.ts`.
- **Form schemas (feature-local zod):**
  - `name`: trimmed non-empty string.
  - `duration`: integer > 0 seconds.
  - `startDate`, `endDate`: valid datetimes; `endDate > startDate`; `endDate` in the future relative to submit time (mirror server; use server error as authority).
  - `active`: boolean.
  - Convert local `datetime-local` values to ISO strings via `new Date(value).toISOString()`; display responses in local time.
  - Image pre-check constants mirror `IMAGE_REQUIREMENTS.banner`: formats `png`,`jpeg`,`webp`,`gif`; min 512×64; aspect 8:1 tolerance ±20%, measured from decoded image dimensions (respect EXIF/auto-orient where browser preview provides it; server remains authority).
- **Client state:** TanStack Router typed search params (`active`, `expired`, `order`, `take`, `skip`), dialog/form local state; no store libraries, no raw `useEffect`.
- **New `@sudosos/ui` primitives needed:** likely an image upload/preview field or confirm-dialog pattern if not composed from existing `Dialog`/`Button`/`Input`; any shared primitive lands in a prep PR with Storybook + a11y. Existing `DataTable` lacks pagination/sorting controls; backoffice can compose controls above the table and pass sorted/paginated data or extend `DataTable` with Storybook coverage.

## 7. Verification Checklist (Stage B Definition of Done)

- [x] Fresh-context Nuance Auditor (`docs/nuance-auditor-prompt.md`) ran on this spec; all `N*` questions resolved before merge.
- [x] N4 production serving confirmed in `abc-deployments`; Stage B verify covers the `/static/banners/<image>` proxy or fixture; `BE-banner-request-required` tracked.
- [x] New scenario helper `backend/cli/scenario/backoffice-operations.ts` exports `register(program)` and arranges/inspects banners and image fixtures through backend services/entities only.
- [x] Playwright specs in `e2e/specs/backoffice/operations.spec.ts` (or `backoffice-banners.spec.ts` if split files are needed) map 1:1 to S1-S8 with ARIA handles and backend assertions; proof saved under `e2e/proof/`.
- [x] Unit tests cover `*.pure.ts` (status derivation, form/date conversion, image pre-check, search-param parsing, error mapping) and API domain invalidation.
- [x] View stories cover loading (same size as loaded), empty, failed, stale and loaded states; complex image widget has interaction and a11y stories.
- [x] EN/NL locale keys in exact parity; no code comments; `pnpm check` passes cleanly.
- [x] `pnpm verify backoffice/operations` passes against the isolated backend under `NODE_ENV=test`.
- [ ] GitHub Project Draft card moved to `In Review` (blocked locally without `read:project` scope; note in PR).
- [x] Shell integration (`specs/backoffice/shell.md`): authenticated backoffice layout, RBAC-filtered Operations navigation entry, and upstream `/backoffice/tos`/login flow replacing the preview gate.
- [x] Backend hardening items tracked in `specs/BACKEND_ISSUES.md` (no frontend workaround).

## 8. Backend Defects Observed (Perfect-World Policy)

| ID | Tier (`Blocker` / `Hardening`) | Defect & Evidence (`file:line`) | Action (`develop` PR or tracked card) |
|---|---|---|---|
| `BE-banner-image-serving` | Resolved (external) | Banner image response is only a filename; production/test serving lives in `abc-deployments` (`../abc-deployments/sudosos/base/static/` and Traefik `/static` routes), while local Express mounts `/static/*` only in development. | No backend fix needed; backend PR #346 closed. Stage B verify needs a `/static` proxy or fixture for the same-origin `/static/banners/<image>` URL. |
| `BE-banner-request-required` | Hardening | Swagger `BannerRequest` properties are optional despite required async validation (`backend/src/controller/request/banner-request.ts:34-39`, `backend/src/controller/request/validators/banner-request-spec.ts:66-71`). | Tracked in `specs/BACKEND_ISSUES.md`; frontend validates via Zod and sends full bodies. |
| `BE-banner-active-pagination` | Hardening | `GET /banners/active` lacks the pagination try/catch and throws in an async handler on bad `take`/`skip` (`backend/src/controller/banner-controller.ts:358-363`). | Tracked in `specs/BACKEND_ISSUES.md`; backoffice does not use `/banners/active`. |
| `BE-banner-expired-timezone` | Hardening | `expired=true` compares a Date while `expired=false` compares a server-local MySQL string; boundary classification can disagree (`backend/src/service/banner-service.ts:122-136`, `backend/src/helpers/timestamps.ts:80-82`). | Tracked in `specs/BACKEND_ISSUES.md`; the admin UI only mirrors backend results. |
| `BE-banner-image-atomicity` | Hardening | Image replacement deletes the old file before writing the new one, and banner deletion removes the image file before the row; failures leave dangling references (`backend/src/service/file-service.ts:210-222`, `backend/src/service/banner-service.ts:196-214`). | Tracked in `specs/BACKEND_ISSUES.md`; no client workaround. |
