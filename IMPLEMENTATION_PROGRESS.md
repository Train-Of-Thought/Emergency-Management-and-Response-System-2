# EMRS Implementation Progress

## Response Unit Management, Personnel Workspace, and Live SOS Tracking — November 28, 2026

### Implemented in this update

- Added Administrator Response Unit Management UI and protected APIs to create units, edit unit details, set Available/Offline status, archive unused units, and assign/remove active Personnel members.
- Made Deployed an assignment-controlled state. Active dispatches mark a unit Deployed; the unit returns to Available only when no other active dispatch remains. Offline or archived units are excluded from Dispatcher assignment options.
- Dispatcher unit discovery now returns only active Available units with at least one active Personnel member. Assignment services revalidate unit status and Personnel membership inside the transaction. Dispatchers can reassign an active SOS to another eligible unit with a mandatory reason; the previous dispatch is cancelled and retained in history, the new dispatch is created, and both Personnel teams are notified.
- Added assignment notifications for Personnel and Dispatcher status updates through the existing `notifications` table.
- Expanded the Personnel Dashboard with database-backed overview/profile information, active assignments, completed response history, field-report submission/history, notification panel, automatic assignment/notification refresh, and a navigation link to the emergency coordinates. Acknowledging an assignment prompts for GPS permission and starts sharing when permission is granted.
- Added `dispatch_field_reports` and Personnel endpoints for overview, history, field reports, and notifications.
- Added a dedicated `Emergency/sos-tracking.html` page for Resident and Guest SOS tracking. It polls the protected tracking API, shows reporter and responder markers, displays GPS freshness, and withholds road distance/ETA when either position is stale or routing fails.
- Added reporter GPS update endpoints. The tracking page requests browser geolocation permission and updates the reporter's location while active. Personnel use `watchPosition` to share response-unit GPS only after explicitly enabling it for an active assignment.
- Guest tracking reference and access token are stored in the same browser's local storage so the Guest can reopen an active tracking session. The raw access token remains client-side; only its SHA-256 hash is stored in PostgreSQL.
- Added OSRM road routing for a route polyline, road distance, and estimated travel time. The current implementation uses the public OSRM demo service and is suitable for capstone demonstration only, not guaranteed operational deployment or traffic-aware ETA.
- Added `20261128_response_units_and_personnel_workspace.sql`, an additive migration that adds unit activation, approved availability states, reporter GPS freshness, field reports, and reconciles older SOS table lifecycle columns/constraints that may have been skipped when a prior `CREATE TABLE IF NOT EXISTS` encountered the baseline table.
- Updated README and test scripts.

### Validation performed in this environment

- All 86 JavaScript files passed `node --check` before packaging.
- HTML inspection covered 18 pages; no duplicate IDs or missing local page/script/style targets were found (telephone links were excluded from local-file checks).
- `test-sos-dispatch-service.js`: 15/15 mocked service tests passed.
- `test-personnel-guest-assignment.js`: 2/2 mocked service tests passed.
- `test-response-unit-management.js`: 4/4 mocked service tests passed.
- `test-personnel-workspace.js`: 5/5 mocked service tests passed.
- `test-sos-reporter-location.js`: 3/3 mocked service tests passed.
- Additional existing checks: Guest SOS service 6/6, Guest SOS CORS 1/1, Resident feature service 4/4, hazard-pattern service 3/3, and mobile-number validation 8/8. A total of 51 checks passed across the selected test scripts.
- These are mocked/service tests. No live PostgreSQL connection, pgAdmin migration execution, real browser GPS permission, OSRM network request, or complete Resident/Guest-to-Personnel end-to-end browser test was available in this environment. The complete `npm test` command was not run in this isolated extraction because `node_modules` was intentionally excluded.

### Required local verification before declaring complete

1. Back up `emrs_db`.
2. Apply `backend/sql/migrations/20261128_response_units_and_personnel_workspace.sql` once in pgAdmin Query Tool. Do not rerun the base schema or reset the database.
3. Start the backend and confirm `/api/health` reports the database connected.
4. In Administrator → Response Units, create actual operational units and assign active Personnel accounts.
5. Verify Dispatcher dropdown options, Personnel assignment notifications, status transitions, and GPS sharing in two separate browser sessions/devices.
6. Verify that the public OSRM endpoint is reachable from the browser and replace it with an approved routing provider before operational use.
7. Complete the full Guest and registered Resident SOS acceptance tests. Do not describe EMRS as fully operational until these local checks pass.

### Packaging and secret handling

- The distributable package must exclude `.env`, `node_modules`, generated MFA material, and temporary files.
- The uploaded source ZIP contained a backend `.env`; it was not inspected or copied into the working package. If it contains active credentials, rotate those credentials before deployment.

---


## Resident dashboard completion pass (November 19, 2026)

- Connected and refined the seven resident-facing feature workspaces against the existing resident feature API routes and additive schema foundation.
- Announcements now support text search and priority filtering; read receipts are visibility-scoped. Critical notices are visible to authenticated residents regardless of registered barangay, while the guest feed remains limited to Public announcements.
- Household save now validates that no more than one emergency contact is marked primary.
- Preparedness checklist remains server-backed and reloads saved progress.
- Community Map now has refresh and separate evacuation-center / verified-observation layer controls; unverified observations are not represented as confirmed map incidents.
- Evacuation Centers now support search and status filtering and explicitly show missing capacity-source/update metadata instead of implying that capacity is current.
- Assistance program validation and request creation now occur in one SQL statement to avoid a program-deactivation race.
- Hazard Watch uses a server-validated hazard category list; submissions remain Unverified.
- Resident feature pages now provide actionable API connection diagnostics when the browser cannot reach the configured backend.
- The Community bottom navigation now opens the working Community Map page.
- Verification in this environment: all project JavaScript syntax checks passed; `npm test` passed. Live PostgreSQL, real browser, Leaflet tile, and session/CORS verification still require the user's configured local environment.

## Current implementation checkpoint

The uploaded EMRS working copy now includes the first connected end-to-end implementation of the main system workflows.

### Public reporting and resident access

- Added a public emergency-report form that does not require registration, login, OTP, or identity verification.
- Loads incident categories and all 19 Minglanilla barangays from PostgreSQL.
- Saves reports and their locations in a transaction, creates a reference number, and records the initial status history.
- Links reports to the resident account only when the submitter is signed in as a resident; other submissions remain guest reports.
- Added resident profile, account-linked report history, and in-app notification endpoints.
- Added the resident MPIN reset flow using the existing OTP workflow.
- Connected resident login, dashboard profile, report history, SOS shortcut, category shortcuts, notifications, and logout.

### Registration and staff access

- Connected resident registration to the database-backed barangay list, temporary registration session, OTP request/verification, and identity-document upload.
- Kept resident access available while identity verification is Pending.
- Added a separate staff sign-in page without a role selector; the backend determines the account role and routes to the appropriate dashboard.
- Added Personnel and Dispatcher staff-access request forms.
- Added Administrator approval that creates the staff account and returns a one-time temporary password after the Administrator confirms the mobile number was verified.
- Added direct Personnel and Dispatcher account creation from the Administrator dashboard.
- Added a staff password-change workflow.

### Dispatcher, Personnel, and Administrator workflows

- Dispatcher APIs provide aggregate overview, report queue/detail, status assessment, response-unit listing, and unit assignment.
- Dispatcher report access includes both Resident and Guest reports.
- Personnel APIs restrict incident access to assignments for the Personnel member's response unit and support the sequence Assigned → En Route → On Scene → Completed.
- Response-unit progress updates report status history; a report is marked Resolved after all active unit assignments are completed.
- Administrator APIs provide account management, identity-verification review, private identity-document access, staff-request review, aggregate report counts, and administrative activity logs.
- Administrator APIs do not expose individual emergency reports or dispatch operations.
- Connected Resident, Personnel, Dispatcher, and Administrator dashboards to their APIs.

### Security and setup

- Preserved PostgreSQL-backed sessions and the approved 20-minute idle / 12-hour absolute authenticated-session policy, plus the 20-minute idle / 30-minute absolute temporary-registration policy.
- Added session activity tracking to protected role routes and a frontend session-warning monitor.
- Rotates CSRF tokens after authentication; authenticated sessions cannot reinitialize missing CSRF state.
- State-changing routes use trusted-origin and CSRF validation.
- Added public-report and staff-request rate limits.
- Identity documents are not served as public static files; access is restricted to Administrator routes.
- Added `backend/sql/EMRS_schema.sql` and `backend/sql/seed-reference-data.sql` so the schema and reference data are included in the project package.
- Removed the previously uploaded identity-document test artifact from this distributable working copy.


### Interactive incident maps (November 14, 2026)

- Replaced the Personnel dashboard's illustrative map with a Leaflet map using OpenStreetMap tiles.
- Added a shared map component used by both Personnel and Dispatcher dashboards.
- Personnel map markers are populated from the authenticated assigned-incidents API; Dispatcher map markers are populated from the Dispatcher report-queue API. Both APIs already return incident latitude and longitude from `incident_locations`.
- Markers are colored by recorded severity and labeled with the incident-category initial. Marker popups show the report reference, category, status, severity, barangay, address, and description.
- Added working zoom controls, marker selection, map refresh controls, coordinate validation, automatic map bounds, and a clear empty-state message when no reports have GPS coordinates.
- Updated Helmet Content Security Policy to permit the Leaflet CDN and OpenStreetMap tile images.
- Unit/personnel live GPS markers are intentionally not shown: the supplied schema contains no current-location tracking data for response units or Personnel members.
- Browser map rendering and live tile retrieval still need to be verified on the user's computer with internet access and a configured database.



### Resident mobile-app dashboard and SOS alert flow (November 15, 2026)

- Reworked the registered Resident Dashboard around the previously approved EMRS dark visual style, with the single large red SOS button as the first visible element.
- Replaced the sidebar with large, labeled app-style feature icons and a persistent bottom navigation row (Home, Community, Alerts, Profile).
- Added a three-second press-and-hold activation followed by a five-second SOS countdown with cancellation.
- The resident browser attempts to obtain GPS during the countdown. If location permission is denied or location is unavailable, the alert can still be sent with the location limitation recorded.
- Added a separate `sos_alerts` table, authenticated resident SOS submission endpoint, and Dispatcher-only SOS queue and acknowledgement endpoints.
- Added a priority SOS panel to the Dispatcher dashboard. It refreshes every 10 seconds and displays the resident contact number, barangay, alert status, and available coordinates.
- SOS alerts are distinct from normal incident reports. The public emergency-report form remains separate and available to non-registered residents.
- SOS delivery is currently database-backed with Dispatcher dashboard polling; it does not place phone calls or send SMS/push notifications.

## Validation performed

- `npm test`: passed — 8/8 Philippine mobile-number normalization cases, CSRF service checks, and CSRF middleware checks.
- `node --check` on the updated Resident and Dispatcher frontend scripts and the new SOS service/routes: passed.
- HTML parser checks on the updated Resident and Dispatcher dashboard pages: passed.
- The new SOS database workflow has not been tested against a live PostgreSQL database in this environment.
- `node --check` on JavaScript files across the backend and frontend, including the shared Leaflet component: passed.
- Map wiring checked against the existing Personnel and Dispatcher API response fields (`latitude`, `longitude`, report identifiers, category, status, severity, and address).
- Local HTML `href` / `src` references: all resolve.
- Duplicate HTML IDs: none found.

## Remaining setup / verification requirements

- Database-backed integration tests and real API flows have not been run in this working copy because no `.env`, installed `node_modules`, or live PostgreSQL connection was supplied to this execution environment. The user must run `npm install`, configure `.env`, apply the schema and seed SQL, and test against their local database.
- The OTP service logs codes only in development. A real SMS provider account and credentials are required for actual SMS delivery.
- Actual response-unit records must be inserted into `response_units` before Dispatchers can assign units. No unit inventory was present in the supplied schema export.
- The supplied database schema has no persistent system-settings table, so Administrator settings controls are read-only and are not saved.
- Production deployment still requires HTTPS, secure cookie configuration for the chosen deployment topology, private persistent document storage, backups, monitoring, and operational acceptance testing.

## Guest reporter contact details

The supplied schema has no guest reporter name or mobile-number columns. This implementation keeps guest reporting anonymous and does not add unapproved guest-contact fields. Any future addition should be agreed before changing the schema.


## Resident Dashboard and dashboard consistency update — 2026-11-15

### Completed in this update
- Kept the Resident Dashboard's large SOS button at the top, app-style feature launcher, and bottom navigation.
- Added a resident feature workspace for Preparedness, Household Safety, Community Map, Evacuation Centers, Community Assistance, Neighborhood Hazard Watch, Community Safety, and Profile.
- Added an interactive preparedness self-check that calculates a temporary on-screen readiness percentage. The score is not yet saved to the resident account.
- Changed notifications from toast-only feedback to a readable notification panel with individual mark-as-read actions using the existing resident API.
- Refined Dispatcher Dashboard markup and styles using the EMRS navy, red, and teal palette while preserving existing report, SOS, map, and dispatch API hooks.
- Corrected the Dispatcher SOS polling loop so it is registered once rather than being added again after report actions.
- Aligned Personnel accent colors with the EMRS palette without changing its established dashboard layout.

### Important integration boundary
The existing database and resident API currently support resident profile, report history, notifications, and SOS alerts. The other resident service screens are structured feature views, not yet fully backed by database tables or API endpoints. Household check-ins, hazard observations and pattern detection, impact prediction, evacuation-center capacity, assistance requests/resource matching, and saved preparedness profiles still require their own approved data model, authorization rules, routes, and tests. They must not be presented as saved or verified data until those integrations exist.

### Verification performed
- JavaScript syntax checks are performed on the project scripts.
- HTML structure is parsed for the updated Resident and Dispatcher pages.
- No live PostgreSQL, SMS, push notification, or full browser end-to-end SOS test is claimed in this update.


## Resident two-screen dashboard and announcement preview — November 15, 2026

### Completed in this update
- Reorganized the Resident Dashboard into two vertically switchable screen panels: Emergency SOS and Resident Services.
- Added native vertical scrolling with snap behavior, plus visible controls to switch between the two screens. The persistent bottom navigation remains available.
- Increased the SOS button's visual prominence on its dedicated screen while preserving the approved three-second hold and five-second cancellable countdown behavior.
- Changed the mobile feature launcher to two icons per row using Flexbox wrapping; larger screens retain additional columns.
- Added an Announcements feature workspace with illustrative Normal, Important, Urgent, and Critical post cards. Priority is communicated through colored outlines and text labels.
- Documented the approved editing policy: Normal announcements may be edited with revision history; Important, Urgent, and Critical announcements are immutable after publication and must be corrected through a separate linked post.

### Not implemented in this visual update
- No database schema, seed data, backend route, or API was changed.
- Announcement creation, image uploads, publication, approval, barangay targeting, and official account permissions are not connected. Their design and data requirements remain subject to discussion with the user's data analyst.
- The announcement cards are illustrative samples, not live public advisories. The public announcement feed for non-registered visitors is not added by this dashboard-only update.

### Verification
- JavaScript syntax and HTML structure checks are performed on the updated Resident Dashboard files.
- Existing backend tests are rerun where the project environment permits.
- No live browser interaction, live PostgreSQL, image-upload, or end-to-end announcement workflow is claimed.


## Existing resident API integration follow-up — November 16, 2026

### Completed in this update
- Connected the top-bar notification button to the existing resident notifications workspace; it now uses the same protected notification endpoint as the Alerts navigation item.
- Added a header notification indicator that appears only when unread notifications are returned by the resident API and updates after an item is marked as read.
- Expanded the My Profile workspace to display the signed-in resident's existing profile data: full name, mobile number, mobile verification state, barangay, complete address, account status, and latest identity-verification status.
- Kept profile details read-only; profile editing and preference persistence are not represented as implemented.
- Made no database, role, session, or authentication changes.

### Integration boundary review
- Existing data-backed resident capabilities are profile, account-linked emergency-report history, notifications, and SOS submission.
- The public emergency-report endpoint continues to accept guest reports independently of resident registration.
- Dispatcher routes remain protected by the Dispatcher role; Personnel routes remain restricted to assigned incident workflows; Administrator routes manage accounts and identity verification without exposing individual emergency-report management.
- The current schema contains no announcement content/attachment model, announcement audience targeting, official organization/position model, or feature-specific tables for household check-ins, hazard observations, evacuation-center capacity, or assistance matching.
- The existing `notifications` table is a per-user message/read-state mechanism; it is not sufficient to represent full announcements, attachments, publication revisions, approval history, or barangay audiences.

### Deferred pending data-analyst review
- No schema changes or new announcement/feature APIs were made.
- Official account types, organization membership, feature permissions, announcement approval rules, barangay targeting, media storage, and audit requirements remain design decisions for review with the user's data analyst.
- Important, Urgent, and Critical announcement immutability and linked correction posts remain approved product requirements, but are not yet enforced by a backend because announcement publishing is not implemented.

### Validation
- Resident dashboard JavaScript syntax check passed.
- HTML structure and duplicate-ID checks passed.
- Existing backend unit test suite was run; results are recorded in the delivery summary.
- No live PostgreSQL connection, real authenticated browser session, or end-to-end UI test was available for this update.

## Resident feature-page navigation update — November 17, 2026

### Completed in this update
- Changed Resident Dashboard feature-icon and bottom-navigation actions to open dedicated feature pages in the same browser tab instead of opening the legacy modal overlay.
- Kept the large SOS control, two-screen dashboard arrangement, app-style feature launcher, and persistent bottom navigation unchanged.
- Kept the feature-page bottom navigation persistent and added active-page indication for Home, Community, Alerts, and Profile.
- Routed My Reports, Alerts, and My Profile to the existing authenticated resident feature page, which reads from the existing protected PostgreSQL-backed APIs.
- Kept Preparedness as an interactive on-page checklist and clearly disclosed that its score is not saved to the resident account.
- Kept pages for Announcements, Household, Community Map, Evacuation Centers, Assistance, and Hazard Watch separate, with explicit notices where approved backend data services are not yet available.
- Made no schema, role, session, CSRF, SOS, Dispatcher, Personnel, or Administrator changes.

### Validation
- `node --check` passed for the updated Resident Dashboard and Resident feature-page scripts.
- HTML parser checks passed for both Resident Dashboard and Resident feature-page documents.
- Backend test suite was not run because backend `node_modules` are not present in this supplied execution environment.
- No live PostgreSQL, authenticated browser, or end-to-end interaction test is claimed.

## Resident Feature Backend Foundation (2026-11-19 - In Progress)

- Added an additive PostgreSQL migration for resident announcements, announcement read markers and revision records, household/member/contact records, preparedness progress, evacuation centers, assistance programs/requests, and hazard observations/review history.
- Added `backend/services/residentFeatureService.js` and `backend/routes/residentFeatureRoutes.js`, mounted at `/api/resident/features`.
- Added resident-owned API endpoints with resident role, authentication, activity, origin, and CSRF protections for writes; rate limits for assistance and hazard submissions.
- Added resident feature UI/API integrations for announcements, household forms, saved preparedness, evacuation center listings, assistance requests/history, hazard observation submission/history, and community-map listings/map view.
- Map markers include evacuation centers with coordinates and verified observations only; newly submitted observations remain Unverified.
- `node --check` across all project JavaScript files passed.
- Existing backend `npm run test:unit` passed.
- Live migration, database integration, and browser testing remain pending. Do not treat this checkpoint as complete.

## Resident Feature Backend Foundation (2026-11-19 - In Progress)

- Added an additive PostgreSQL migration for resident announcements, announcement read markers and revision records, household/member/contact records, preparedness progress, evacuation centers, assistance programs/requests, and hazard observations/review history.
- Added `backend/services/residentFeatureService.js` and `backend/routes/residentFeatureRoutes.js`, mounted at `/api/resident/features`.
- Added resident-owned API endpoints with resident role, authentication, activity, origin, and CSRF protections for writes; rate limits for assistance and hazard submissions.
- Added resident feature UI/API integrations for announcements, household forms, saved preparedness, evacuation center listings, assistance requests/history, hazard observation submission/history, and community-map listings/map view.
- Map markers include evacuation centers with coordinates and verified observations only; newly submitted observations remain Unverified.
- `node --check` across all project JavaScript files passed.
- Existing backend `npm run test:unit` passed.
- Live migration, database integration, and browser testing remain pending. Do not treat this checkpoint as complete.

## Persistent SOS completion and Responder implementation — November 29, 2026

### Implemented in this package
- Added the Responder role (role ID 5) to staff MFA, session role validation, password management, staff login redirect, and controlled MFA enrollment.
- Added Administrator creation and account-directory support for unit-affiliated and independent Responder accounts.
- Mounted the Responder API and connected the field workspace for deployment acknowledgement, En Route / On Scene updates, GPS sharing, navigation, and field reports.
- Connected Dispatcher Responder roster and deployment controls, lead designation, multiple response-unit deployment, and multiple Responders per dispatch.
- Personnel SOS completion now requests `Awaiting Confirmation` rather than completing the incident. Completion is blocked until the lead Responder is On Scene and other assigned Responders have arrived or been marked Unable to Respond.
- Added Guest/Resident confirmation, still-need-help response, audit records, notification updates, and authorized Dispatcher exceptional closure.
- Added persistent SOS status timeline, multi-resource tracking markers, lead Responder routing, stale-location safeguards, and arrival/confirmation ETA stop behavior.
- GPS sharing preference can resume after a page refresh in the same browser tab when the browser still grants location permission. Location writes remain restricted to active authenticated assignments.
- SMS and telephone-call integrations remain out of scope.

### Local verification
- All backend JavaScript files passed `node --check`.
- `npm test` passed in the build environment after adding SOS dispatch, confirmation, Responder, escalation, and category tests to the unit suite.
- `npm run test:sos-dispatch` passed.
- 42 HTML pages were parsed and checked for duplicate IDs; none were found.

### Still required in the user's environment
- Apply `20261129_persistent_emergency_confirmation_and_responders.sql` after the earlier required migrations.
- Run `npm run test:db-readiness` against the actual `emrs_db` database.
- Enroll newly created Responder accounts in authenticator MFA.
- Perform live browser end-to-end tests using separate Guest/Resident, Dispatcher, Personnel, and Responder sessions and real GPS-enabled devices.
- Verify routing and location freshness over the user's actual network.

Do not treat local mocked tests as proof that the user's live PostgreSQL database or browser workflows have passed. Do not reset the database or replace the user's local `.env`.


## Official announcement publishers — November 29, 2026

- Added Official Publisher role ID 6 and included it in staff password login, MFA pending-session enforcement, staff password changes, session validation, and controlled MFA enrollment.
- Added an official appointment record that distinguishes Barangay Captain, Mayor / Municipal Official, and Emergency Agency, with municipality or barangay publishing scope.
- Added Administrator account creation and appointment review. New official accounts remain Pending until a different authorized Administrator approves the appointment; self-approval is rejected.
- Added an Official Publisher workspace for drafting and submitting announcements. The backend derives the audience and barangay scope from the approved appointment; client-supplied audience values cannot widen publishing permissions.
- Added Administrator review of pending announcements. Approved announcements are published with approver and publication timestamps; rejected announcements are archived. Published announcements are not edited in place.
- Existing Guest and Resident announcement feed rules remain in force: public Guest feeds exclude barangay-scoped notices; Resident visibility remains audience- and barangay-scoped.
- Added `20261129_z_official_announcement_publishers.sql` and `DATABASE_UPDATE_20261129_OFFICIAL_PUBLISHERS.md`.
- Added focused Official Publisher service tests and extended staff MFA tests to cover role ID 6.
- Verification completed: all project JavaScript files pass `node --check`; official-announcement service tests pass; staff MFA gate tests pass; pending MFA session tests pass; full backend `npm run test:unit` passes in the build environment.
- Still required in the user's environment: apply the additive migration, enroll newly approved official accounts in MFA, and complete browser/database end-to-end tests with separate Administrator and Official Publisher accounts.
