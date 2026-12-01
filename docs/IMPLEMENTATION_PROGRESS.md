# EMRS Implementation Progress

Baseline: `EMRS(8).zip` uploaded on 2026-11-26.

## Verified baseline

- `npm test` passed before this work (mobile, CSRF, resident announcement security).
- `npm run test:sos-dispatch` passed 13/13 mocked SOS/dispatch service tests.
- The existing Resident SOS tracking page, Dispatcher SOS queue, Personnel assignment lifecycle, and Personnel GPS upload implementation were present in the baseline. Live tracking uses ten-second polling of actual saved GPS updates, not WebSockets or fabricated marker movement.

## Work added in this update

### Guest SOS and tracking foundation

- Added guest SOS creation to `backend/services/sosService.js`.
- Guest SOS uses a cryptographically random 32-byte access token. Only its SHA-256 hash is stored in PostgreSQL.
- Added token-protected guest tracking retrieval by reference number.
- Added public guest SOS endpoints under `/api/emergency-reports/sos` and `/api/emergency-reports/guest-sos/:referenceNumber` with trusted-origin, CSRF, and rate-limit controls for submission.
- Dispatcher SOS queue now includes guest SOS records and labels the reporter type.
- Personnel assignment retrieval now uses left joins for SOS reporter accounts, so guest SOS assignments are visible to assigned responders even though guests have no `users` or `resident_profiles` record.
- Dispatcher dashboard includes a dedicated SOS/responder map that plots the reported emergency coordinate and latest assigned-unit GPS coordinate. Inactive or completed assignments are shown only as historical GPS text; their old coordinates are not presented as a live responder marker. Active responder positions older than 30 seconds are marked as potentially stale.
- Added `Guest/guest-dashboard.html`, `Guest/guest-dashboard.css`, and `Guest/guest-dashboard.js`, plus a dedicated `Guest/guest-feature.html` page and supporting JS/CSS so public and restricted guest features open as separate same-tab pages with persistent bottom navigation.
- Added a public landing-page link to the Guest Dashboard.
- Added persisted Full/Simplified view and English/Filipino/Cebuano language preferences to Resident and Guest dashboards and the Resident feature workspace; selected preferences are remembered in the browser. Core dashboard labels and navigation are translated; deeper feature-page content still needs full translation coverage.
- Added conservative Community Hazard Pattern Signals to the Resident Community Map: only Verified observations, at least three reports grouped within a coarse coordinate area, rolling 30-day window, and explicit labeling as informational signals rather than forecasts or active emergencies.
- Guest dashboard includes SOS submission, private tracking reference/access key, 10-second tracking refresh, map markers for reported and responder coordinates, public announcements, evacuation centers, hotline information, and registration prompts for account-specific features.

### Staff MFA enforcement

- Dispatcher and Administrator password authentication now creates a five-minute pending MFA session rather than an authenticated session.
- Added a CSRF-protected `/api/auth/staff/mfa/verify` endpoint, five-attempt pending-session limit, and TOTP replay protection through `last_used_step`.
- Personnel login remains password-only.
- Added `Authentication/Staff/mfa-verify.html` and `mfa-verify.js`.
- Added controlled local CLI enrollment: `npm run mfa:setup`. The operator selects an active Dispatcher or Administrator account, scans the locally generated QR image, and confirms with a TOTP code.
- Added `MFA_ENCRYPTION_KEY` placeholder to `.env.example`. Keep the real key only in the local `.env`; never share it.

## Tests run after these changes

- `npm test`: passed, including the existing mobile/CSRF/resident-feature tests plus 6 guest SOS service tests, 4 pending MFA session tests, 4 staff MFA gate tests, 2 TOTP/replay-protection tests, and 2 Personnel guest-assignment tests, 3 hazard-pattern service tests, and 1 guest SOS CORS-header test.
- `npm run test:sos-dispatch`: passed, including 13 existing mocked SOS/dispatch tests, 6 guest SOS service tests, 2 Personnel guest-assignment tests, and 1 guest SOS CORS-header test.
- `node --check` passed for the modified backend and frontend JavaScript files.

## Important verification limits

- The SOS/guest/MFA tests are mocked unit tests; they do not replace a live PostgreSQL integration test.
- Browser interactions, real GPS permissions, and map rendering have not yet been verified in an actual browser session.
- Apply `backend/sql/migrations/20261126_guest_sos_tracking.sql` before using guest SOS against PostgreSQL.
- Apply `backend/sql/migrations/20261126_staff_mfa_replay_protection.sql`; it is safe if `last_used_step` was already added manually.
- MFA login requires the local `.env` to contain the existing valid `MFA_ENCRYPTION_KEY`.
- Each privileged staff account must be enrolled using the controlled CLI before Dispatcher/Administrator login will succeed.
- Added a cancellation endpoint for pending MFA sign-in so staff can safely abandon a pending verification without waiting for the five-minute session expiry.
- Added a unit test for Personnel's ability to retrieve guest SOS assignments.
- Added `npm run test:db-readiness`, a read-only PostgreSQL schema/privilege check to run after applying the new migrations. It has not been run here because the uploaded project database is on the user's local machine.

## Latest test totals

- `npm test`: passed, including all existing unit checks plus 6 guest SOS tests, 4 pending MFA session tests, 4 staff MFA gate tests, 2 TOTP/replay tests, and 2 Personnel guest-assignment tests, 3 hazard-pattern service tests, and 1 guest SOS CORS-header test.
- `npm run test:sos-dispatch`: passed, including 13 existing mocked dispatch tests, 6 guest SOS tests, 2 Personnel guest-assignment tests, and 1 guest SOS CORS-header test.
- `npm run test:mfa`: passed, including 4 pending-session tests, 4 staff-login gate tests, and 2 TOTP/replay tests.
- `npm run test:features`: resident announcement security and hazard-pattern service checks.
- JavaScript syntax scan: 79 project JavaScript files checked after the latest changes; 0 syntax failures.

## Remaining verification and follow-up work before calling the whole project complete

- Apply the two new migrations to the user's existing PostgreSQL database and run `npm run test:db-readiness`. This has not been executed against the user's local database.
- Complete browser end-to-end tests using actual browser GPS permissions, including a full Guest SOS → Dispatcher → Personnel → Guest Tracking cycle and the equivalent registered Resident cycle. A headless browser test was attempted here, but the environment blocked navigation to local loopback servers (`ERR_BLOCKED_BY_ADMINISTRATOR`), so no browser E2E result is claimed.
- Full localization of all dynamically generated Resident feature-page content remains incomplete; current persisted language controls translate the core dashboard labels/navigation.
- Dispatcher report review actions such as Request Information, Duplicate, and Invalid with required audit reasons remain follow-up work beyond the primary SOS acknowledgement/assignment/closure workflow.
- The broader announcement authoring/approval workflow and announcement image attachments are not part of the current implementation checkpoint.
- Do not treat mocked unit tests or JavaScript syntax checks as proof of live database/browser end-to-end success.
