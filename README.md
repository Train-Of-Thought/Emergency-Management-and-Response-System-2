# EMRS — Emergency Management and Response System

EMRS is a web-based emergency reporting and response coordination system for Minglanilla, Cebu.

## Technology

- Frontend: HTML, CSS, and JavaScript
- Backend: Node.js and Express (CommonJS)
- Database: PostgreSQL
- Resident authentication: verified Philippine mobile number + 4-digit MPIN
- Staff authentication (Personnel, Dispatcher, Administrator, Responder, Official Publisher): verified Philippine mobile number + password + authenticator-app MFA
- Sessions: PostgreSQL-backed Express sessions using the `emrs.sid` cookie
- Interactive maps: Leaflet with OpenStreetMap tiles (requires an internet connection in the browser)
- Request security: trusted-origin validation and session-bound CSRF tokens

## Project folders

- `Landing/` — public landing page
- `Emergency/` — public emergency-report form and dedicated Resident/Guest SOS tracking page
- `Authentication/Login/` — resident login
- `Authentication/Register/` — resident registration, OTP, and identity-document submission
- `Authentication/Staff/` — staff login and password change
- `Resident/` — resident dashboard, account details, notifications, and account-linked report history
- `Personnel/` — operational workspace for assignments, response status, Responder coordination, field reports, profile/unit details, and completed response history
- `Responder/` — field deployment workspace for acknowledgement, navigation, GPS sharing, field reports, and Personnel communication
- `Official/` — authorized Barangay Captain, Mayor / Municipal Official, and Emergency Agency announcement submission workspace
- `Dispatcher/` — report review, status assessment, and response-unit assignment
- `Admin/` — account management, identity review, staff-request approval, and Response Unit Management
- `backend/` — Express API, middleware, routes, services, SQL, and tests
- `shared/` — shared frontend styles and browser helpers (including road routing)
- `assets/` — shared images


## Interactive incident maps

The Personnel and Dispatcher dashboards use Leaflet maps for incident locations and deployed Responder positions. After an SOS is submitted, the Resident or Guest is directed to the dedicated `Emergency/sos-tracking.html` page. It displays the reporter, every deployed response unit, the lead Responder, and supporting Responders when location data is available. Responders and Personnel explicitly enable GPS sharing for active assignments. Authorized location updates are persisted and the page displays timestamps and identifies stale positions. The lead Responder is the primary route origin when a fresh location is available.

When the reporter and lead Responder locations are fresh and the response has not yet arrived on scene, the tracking page requests a driving route from the OSRM routing service and displays the road route, road distance, and estimated travel time. ETA stops when a response resource arrives on scene. It does not substitute straight-line distance when routing is unavailable. The current configuration uses the public OSRM demo endpoint (`router.project-osrm.org`) for capstone testing; it is not a guaranteed production routing service and does not provide live traffic-aware ETA. Replace it with an approved hosted or self-hosted routing service before operational deployment.

Leaflet 1.9.4 and OpenStreetMap tiles are loaded from external services, so the browser needs an internet connection. OpenStreetMap attribution is displayed. Guest tracking access is saved in the same browser's local storage so the Guest can reopen the active tracking page; protect the device and browser profile because anyone with access to that browser may be able to reopen the tracking session.

## Database setup

1. Create the PostgreSQL database and application role using your local database setup.
2. Apply `backend/sql/EMRS_schema.sql` to the database.
3. Run `backend/sql/seed-reference-data.sql` to add the original four approved role IDs (the additive November 29 migration adds Responder as role ID 5), the 19 Minglanilla barangays, and the four starter incident categories currently displayed in the EMRS interface (Medical, Fire, Police, Disaster).
4. Make sure the database application role has the table and sequence permissions included in the schema export.
5. The schema export is schema-only; it does not contain reference data or real user accounts.
6. If your database was created from an earlier EMRS schema, apply only the pending migrations in `backend/sql/migrations/`. Do not rerun the full schema export against an existing database.
7. Apply pending migrations in chronological order. The November 28 Response Unit/Personnel migration is `backend/sql/migrations/20261128_response_units_and_personnel_workspace.sql`. The November 29 persistent lifecycle and Responder migration is `backend/sql/migrations/20261129_persistent_emergency_confirmation_and_responders.sql`. The official announcement publisher migration is `backend/sql/migrations/20261129_z_official_announcement_publishers.sql` and must be applied after the Responder migration. Both are additive. Back up the database first and do not rerun the full schema export against an existing database. See `DATABASE_UPDATE_20261129.md` and `DATABASE_UPDATE_20261129_OFFICIAL_PUBLISHERS.md` for exact instructions.

The 19 barangays seeded are Cadulawan, Calajo-an, Camp 7, Camp 8, Cuanos, Guindaruhan, Linao, Manduang, Pakigne, Poblacion Ward I, Poblacion Ward II, Poblacion Ward III, Poblacion Ward IV, Tubod, Tulay, Tunghaan, Tungkop, Vito, and Tungkil.

## Backend setup

1. Install Node.js LTS and PostgreSQL.
2. Open a terminal in `backend/`.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to your local PostgreSQL details.
6. Generate two independent 32-byte secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and use them for `SESSION_SECRET` and `OTP_HMAC_SECRET`.
7. Set `FRONTEND_ORIGIN` to the exact origin used by your frontend server. For example, `http://127.0.0.1:5500` when using VS Code Live Server on that address.
8. Start the backend with `npm start` (or `npm run dev` when nodemon is installed).
9. Open `GET http://127.0.0.1:3000/api/health`. The response should report that the database is connected.
10. To create the first Administrator, temporarily set `ALLOW_INITIAL_ADMIN_BOOTSTRAP=true`, `ADMIN_FULL_NAME`, `ADMIN_MOBILE_NUMBER`, `ADMIN_PASSWORD`, and `ADMIN_MOBILE_VERIFIED=true` in `.env`, then run `npm run create:admin`. Remove those temporary values after the account is created. The script refuses to create a second Administrator.

Open `Landing/index.html` through a local frontend server such as VS Code Live Server. The frontend API base defaults to `http://127.0.0.1:3000`. If your backend uses another address, define `window.EMRS_API_BASE_URL` before loading the page scripts.

## Current implemented API areas

### Public and resident

- `GET /api/emergency-reports/form-data` — database-backed categories and barangays
- `POST /api/emergency-reports` — public guest or signed-in resident emergency report submission
- `GET /api/resident/profile` — signed-in resident profile, barangay, mobile verification, account status, and latest identity-verification status
- `GET /api/resident/reports` — signed-in resident's own report history
- `GET /api/resident/notifications` and `PATCH /api/resident/notifications/:notificationId/read`
- `POST /api/resident/sos` — authenticated resident SOS signal with optional GPS location (the resident holds the SOS button for 3 seconds, then has a 5-second cancellation countdown)
- `GET /api/resident/sos/:alertId`, `POST /api/resident/sos/:alertId/confirmation`, and `PATCH /api/resident/sos/:alertId/location` — Resident-owned SOS tracking, caller confirmation, and reporter GPS updates
- `POST /api/emergency-reports/sos` — public Guest or authenticated Resident SOS signal with a cryptographically random Guest tracking token
- `GET /api/emergency-reports/guest-sos/:referenceNumber`, `POST /api/emergency-reports/guest-sos/:referenceNumber/confirmation`, and `PATCH /api/emergency-reports/guest-sos/:referenceNumber/location` — token-protected Guest tracking, caller confirmation, and reporter GPS updates
- `GET /api/dispatcher/sos-alerts` and `PATCH /api/dispatcher/sos-alerts/:alertId/acknowledge` — Dispatcher-only SOS queue and acknowledgement
- `POST /api/dispatcher/dispatches/:dispatchId/responders` — deploy a Responder to an active response-unit dispatch
- `PATCH /api/dispatcher/sos-alerts/:alertId/exceptional-close` — authorized exceptional closure with a required audit reason
- `GET /api/responder/assignments` and Responder assignment status, GPS, and field-report endpoints — authenticated field deployment workspace
- `POST /api/dispatcher/sos-alerts/:alertId/assign` — assigns an eligible response unit to an acknowledged SOS alert
- `POST /api/dispatcher/sos-alerts/:alertId/reassign` — reassigns an active SOS response with a required reason and dispatch-history record

#### Resident feature workspaces

The Resident Dashboard links to dedicated feature pages for Announcements, Household, Preparedness, Community Map, Evacuation Centers, Assistance, and Hazard Watch. The resident feature API is mounted at `/api/resident/features`. Private household, assistance-request, and hazard-history data are scoped to the authenticated resident session. Resident writes require the configured trusted origin and session CSRF token.

The resident feature migration is `backend/sql/migrations/20261119_resident_features_foundation.sql`. Check the actual local PostgreSQL schema before applying it; do not rerun it if it has already been applied. The resident-facing pages do not provide staff-side announcement publishing, hazard verification, evacuation-center administration, or assistance-program review.

## Registration and authentication

- `GET /api/registration/barangays`
- `POST /api/registration/start`
- `GET /api/registration/status`
- `POST /api/registration/details`
- `POST /api/registration/otp/request`
- `POST /api/registration/otp/verify`
- `POST /api/registration/identity/submit`
- `POST /api/registration/staff-request`
- `POST /api/auth/resident/mpin-reset/request`
- `POST /api/auth/resident/mpin-reset/complete`
- `POST /api/auth/resident/login`
- `POST /api/auth/staff/login` (role-specific routes are also available)
- `POST /api/auth/password/change`
- `GET /api/session/status`
- `POST /api/session/continue`
- `POST /api/session/logout`
- `GET /api/csrf/token`

### Dispatcher

- `GET /api/dispatcher/summary`
- `GET /api/dispatcher/reports`
- `GET /api/dispatcher/reports/:reportId`
- `PATCH /api/dispatcher/reports/:reportId/status`
- `GET /api/dispatcher/units`
- `POST /api/dispatcher/reports/:reportId/assign`

### Personnel

- `GET /api/personnel/overview` — Personnel profile, response unit, and operational counts
- `GET /api/personnel/assignments` — active assignments for the Personnel member's response unit
- `PATCH /api/personnel/assignments/:dispatchId/status` — validated response lifecycle updates
- `POST /api/personnel/assignments/:dispatchId/location` — GPS updates for an active authorized assignment
- `GET /api/personnel/assignments/:dispatchId/field-reports` and `POST /api/personnel/assignments/:dispatchId/field-reports`
- `GET /api/personnel/history` — completed response history
- `GET /api/personnel/notifications` and `PATCH /api/personnel/notifications/:notificationId/read`

### Administrator

- `GET /api/administrator/overview` — aggregate report counts only; no individual emergency reports
- `GET /api/administrator/accounts`
- `GET /api/administrator/response-units` — unit inventory and active Personnel membership
- `POST /api/administrator/response-units` and `PATCH /api/administrator/response-units/:unitId` — create/update units and availability
- `PATCH /api/administrator/personnel/:userId/unit` — assign or remove a Personnel member from a unit
- `POST /api/administrator/accounts/staff` — direct Personnel / Dispatcher account creation
- `PATCH /api/administrator/accounts/:userId/status`
- `GET /api/administrator/identity-verifications`
- `GET /api/administrator/identity-verifications/:verificationId/document` — Administrator-only document access
- `PATCH /api/administrator/identity-verifications/:verificationId`
- `GET /api/administrator/registration-requests`
- `PATCH /api/administrator/registration-requests/:requestId`
- `GET /api/administrator/activity-logs`

All state-changing API requests require the configured trusted frontend origin and the `X-CSRF-Token` header. Keep the real `.env`, database credentials, and identity documents private.

## Feature integration planning

See `INTEGRATION_READINESS.md` for the current schema/API inventory, role boundaries, announcement requirements, resident feature data gaps, and questions to review with the data analyst. It is a planning handoff only; it does not introduce or authorize database changes.

## Important role boundaries

- Residents can use basic account features while identity verification is Pending.
- Anyone can submit an urgent emergency report without registering or signing in. Guest reports have no linked `reporter_id`; optional guest contact fields have not been added to the supplied schema.
- Dispatchers review resident and guest reports, assess their status, and assign response units. They also receive resident SOS alerts in a separate priority queue; the Dispatcher dashboard refreshes this queue every 10 seconds and supports acknowledgement.
- Personnel can access only incidents assigned to their response unit.
- Administrators manage accounts, identity verification, and staff requests. The Administrator API does not expose individual emergency reports or dispatch operations.

## External services and setup still required

- **SOS alert delivery:** Resident and Guest SOS signals are stored in the EMRS database and appear in the Dispatcher dashboard's priority queue. The dashboard polls every 10 seconds; this is not a phone call, SMS, push notification, or guaranteed real-time alarm. Configure an approved real-time notification channel before operational deployment.
- **SMS delivery:** the current OTP delivery service logs OTP codes only in development. A real SMS provider account and credentials must be configured before production use. No real SMS is sent by this package as delivered.
- **Response units:** no unit inventory was present in the supplied schema export. Create the actual units through Administrator → Response Units, then assign at least one active Personnel account to each unit. Only active units with active Personnel and `Available` status appear in the Dispatcher assignment dropdown. `Deployed` is controlled by active dispatch records; `Offline` units are excluded. Do not invent operational unit records.
- **Operational data:** verify the category list, response-unit inventory, emergency contact details, and all deployment settings with the project stakeholders before real use.
- **System settings and public advisories:** the supplied database schema has no persistent system-settings or public-announcement tables. The Administrator settings controls are read-only, and public advisories/announcements have not been implemented as a data-backed feature.
- **Production deployment:** configure HTTPS, secure cookie settings, a same-site frontend/backend deployment strategy, persistent private document storage, backups, monitoring, and a real SMS provider before any operational use.

EMRS is an academic capstone system. Do not treat it as an official emergency dispatch service until it has been formally approved, deployed, and operationally tested by the responsible authorities.

## Tests

Run the self-contained checks from `backend/`:

```bash
npm test
```

Database-backed tests are available through `npm run test:integration` and require a configured test database. The implementation ZIP must not include a `.env`, production credentials, `node_modules`, live database records, or real identity documents. The `test-response-unit-management.js` file adds mocked tests for unit creation, listing, and Personnel membership. Mocked tests do not replace PostgreSQL and browser end-to-end testing.


## Dashboard update notes — 2026-11-15

The Resident Dashboard now uses the approved app-style feature launcher and bottom navigation, with the SOS button remaining first and prominent. Its preparedness screen includes an interactive, temporary self-check, and notifications use the existing resident notification API. The Dispatcher Dashboard has been restyled to match EMRS navy, red, and teal visual conventions while retaining its existing operational API integrations.

Some resident feature screens are currently structured interface views only. Household data, hazard observations, hazard-pattern analysis, impact estimates, evacuation-center capacity, assistance requests, and saved readiness profiles still need dedicated database and backend integration. Do not treat those screens as live services yet.


## Persistent SOS completion and Responder workflow

- The SOS lifecycle is stored in PostgreSQL and includes `Awaiting Confirmation` between Personnel's completion request and final completion.
- Personnel cannot request SOS completion until the lead Responder is On Scene and other deployed Responders on that dispatch have arrived or been marked Unable to Respond.
- Guest/Resident must explicitly confirm whether assistance was received. Reporting that more assistance is needed returns the response to active coordination. Silence is not confirmation.
- Dispatcher exceptional closure is separately recorded as an authorized exception and is never represented as caller confirmation. Unconfirmed completion requests are escalated at the configured 5-, 10-, and 15-minute thresholds.
- Dispatcher can deploy multiple response units and multiple Responders. One lead Responder is designated per SOS incident; supporting Responders are displayed separately.
- Responder role ID is 5. Administrator creates Responder accounts; Responder staff login requires authenticator MFA enrollment through `backend/setup-staff-mfa.js`. Responders may be affiliated with a unit or independent.
- Responder and Personnel GPS sharing is assignment-scoped. A page refresh does not erase the incident state. When the same signed-in user refreshes the workspace, an explicitly enabled GPS preference may resume if the browser still grants location permission.
- SMS and telephone-call integrations are intentionally not included in this version.

## Verification status

Run `npm test` from `backend/` for the local/mock unit suite. Run `npm run test:db-readiness` only after applying all pending migrations to verify the live PostgreSQL schema and application-role permissions. Browser end-to-end testing with separate authenticated Guest/Resident, Dispatcher, Personnel, and Responder sessions is still required before operational deployment.


## Official announcement publishing — November 29, 2026

- Official announcement publishers use shared staff role ID 6 (`Official Publisher`) with an appointment type distinguishing Barangay Captain, Mayor / Municipal Official, and Emergency Agency.
- Administrator creates an official appointment in `Admin/official-publishers.html`. The account remains Pending until a different authorized Administrator approves it; the creator cannot approve their own appointment.
- Official Publisher accounts require staff password authentication and authenticator MFA. The existing controlled MFA enrollment script accepts role ID 6.
- Approved officials submit announcements through `Official/official-dashboard.html`. Submissions are always `PendingApproval`; the publisher cannot publish directly.
- Barangay Captains are locked to their approved barangay audience. Mayor / Municipal Official publishers have municipality-wide public scope. Emergency Agencies can be assigned municipality-wide or a specific barangay scope. The backend derives the audience and barangay from the approved appointment, ignoring client attempts to widen scope.
- Administrators review pending announcements and approve/publish or reject them through the Official Publisher Governance page. Published announcements are not edited in place; corrections are submitted as new announcements to preserve the public audit trail.
- Public Guest feeds continue to exclude barangay-specific announcements. Resident feeds use the existing audience and barangay filtering rules.
- Apply `20261129_z_official_announcement_publishers.sql` after `20261129_persistent_emergency_confirmation_and_responders.sql`. See `DATABASE_UPDATE_20261129_OFFICIAL_PUBLISHERS.md`.
