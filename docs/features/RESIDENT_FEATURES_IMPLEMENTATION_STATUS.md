# EMRS Resident Features Implementation Status

Last updated: 2026-11-19

## Status definitions

- **Implemented (code present):** resident-facing UI/API/database integration is present in the checkpoint; runtime verification may still be required.
- **Verified:** a test or check was actually run in this environment.
- **Not implemented:** requires additional code or an authorized workflow outside the Resident role.

## Resident-facing implementation

| Feature | Current checkpoint implementation |
|---|---|
| Announcements | Published feed, priority labels, read receipts, search, priority filter, resident visibility scoping |
| Household | Private load/save, members, emergency contacts, validation, transaction-based persistence |
| Preparedness | Server-defined checklist, persistent progress, reload, score |
| Community Map | Leaflet map, verified observations and geocoded centers, layer toggles, refresh, popups, location list |
| Evacuation Centers | Database directory, search, status filter, source/update metadata |
| Assistance | Active program directory, atomic program validation/request insertion, resident request history |
| Hazard Watch | Fixed category selection, rate-limited submission, Unverified status, private history |

## Existing API routes

- `GET /api/resident/features/announcements/public`
- `GET /api/resident/features/announcements`
- `POST /api/resident/features/announcements/:announcementId/read`
- `GET /api/resident/features/household`
- `PUT /api/resident/features/household`
- `GET /api/resident/features/preparedness`
- `PATCH /api/resident/features/preparedness/:itemKey`
- `GET /api/resident/features/evacuation-centers`
- `GET /api/resident/features/assistance/programs`
- `POST /api/resident/features/assistance/requests`
- `GET /api/resident/features/hazard-observations`
- `POST /api/resident/features/hazard-observations`
- `GET /api/resident/features/map-data`

## Security and scope

- Private resident data is scoped using the authenticated session user ID.
- Resident writes retain origin validation, CSRF protection, authentication, Resident-role authorization, and configured rate limits.
- Announcement read receipts are restricted to announcements visible to that resident.
- Critical announcements are visible to authenticated residents regardless of registered barangay. The public feed remains limited to announcements explicitly marked Public.
- Assistance program eligibility is checked in the same SQL insert statement to avoid a deactivation race.
- Hazard categories are server-validated; resident observations are created as Unverified.
- No staff-side approval/review endpoints were added, and no staff permissions were broadened.

## Database migration status

The handoff supplied with this checkpoint states that `20261119_resident_features_foundation.sql` was already applied to the user's local PostgreSQL database. The archive itself cannot verify the live database state. **Do not rerun this migration based solely on this checkpoint.** Inspect the actual local schema before any additional migration.

## Verification performed in this environment

- `node --check` across all project JavaScript files: **passed** (59 files before this update; changed files were syntax-checked again after the update).
- `npm test` / `npm run test:unit`: **passed** (mobile-number, CSRF service, and CSRF middleware unit checks).
- Isolated mocked service check for the assistance-request insert paths: **passed** (active program validation is part of the insert statement; general requests use the no-program path).
- `test-csrf-origin.js` could not run because the interrupted dependency installation did not provide `dotenv`; the database-dependent integration suite was not run.
- Backend startup, live PostgreSQL queries, feature API integration, and browser interaction: **not verified here**. The checkpoint did not include a local `.env`; no credentials were requested or copied.

## Remaining work

- Announcement authoring, approval, publication, targeting administration, and full revision UI.
- Authorized hazard review and observation-history management.
- Evacuation-center administration and authoritative occupancy/capacity update workflow.
- Assistance program administration and staff-side request review/status updates.
- A public-facing guest announcement page; the unauthenticated public API endpoint is present.
- End-to-end verification against the user's local PostgreSQL schema and a real browser session.
