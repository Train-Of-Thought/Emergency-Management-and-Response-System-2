# Integration Readiness — Current Addendum (November 28, 2026)

This addendum supersedes earlier dashboard and SOS implementation notes where they differ. The original inventory below is retained as historical context.

## Newly integrated code foundations

- Administrator Response Unit Management: create/edit/archive units, assign/remove active Personnel members, and manage Available/Offline status. Deployed is driven by active dispatches.
- Dispatcher unit selection: only active Available units with active Personnel members are selectable. SOS reassignment requires a reason and preserves the cancelled dispatch in history.
- Personnel workspace: profile/overview, active assignments, response lifecycle, field reports, notification panel, completed unit response history, destination navigation, and GPS permission prompt when an assignment is acknowledged.
- Dedicated Resident/Guest SOS tracking page: reporter and response-unit GPS markers, GPS freshness indicators, protected reporter location updates, and road route/distance/ETA when both locations are fresh.
- Guest tracking credentials are saved in the same browser's local storage for reopening an active tracking session; only the SHA-256 token hash is stored server-side.

## Migration required for this code update

Apply `backend/sql/migrations/20261128_response_units_and_personnel_workspace.sql` once after the existing SOS/dispatch migrations. Back up the existing database first. This is additive and does not drop or recreate application data. It also reconciles lifecycle columns/status constraints that an earlier `CREATE TABLE IF NOT EXISTS` could have skipped when the baseline `sos_alerts` table already existed.

## Remaining verification boundary

The code has mocked service-test coverage, but the migration has not been executed against the user's live `emrs_db` in this environment. Real browser GPS permissions, actual multi-device tracking, OSRM availability, and full end-to-end acceptance still require local testing. The configured public OSRM demo service is for academic demonstration and is not a guaranteed production routing provider or traffic-aware ETA service.

---

# EMRS Feature Integration Readiness

**Prepared:** November 16, 2026  
**Purpose:** Technical handoff for the next EMRS feature and database-design discussion with the data analyst.

This document records what the current project already supports, what remains interface-only, and which decisions should be settled before database changes. It is not an approved database schema or migration plan.

## 1. Existing system foundation

### Technology and structure

- Frontend: HTML, CSS, and JavaScript.
- Backend: Node.js, Express, CommonJS.
- Database: PostgreSQL.
- Authentication: verified Philippine mobile number and 4-digit MPIN for Residents; mobile number and password for staff.
- Session cookie: `emrs.sid`, backed by PostgreSQL.
- State-changing requests: trusted-origin validation and session-bound CSRF token.
- Main project folders: `Landing/`, `Emergency/`, `Authentication/`, `Resident/`, `Personnel/`, `Dispatcher/`, `Admin/`, `backend/`, `shared/`, and `assets/`.

### Existing core roles

| Role ID | Role | Current responsibility |
|---:|---|---|
| 1 | Resident | Resident account features and account-linked report history |
| 2 | Personnel | Work on incidents assigned to their response unit |
| 3 | Dispatcher | Review and manage emergency reports, assess incidents, assign response units, and handle resident SOS alerts |
| 4 | Administrator | Manage accounts, identity verification, staff requests, and administrative oversight |

The current role IDs and route restrictions should remain unchanged until the user and data analyst approve any role/authority expansion.

## 2. Existing database areas

The supplied schema currently contains these relevant tables:

- Identity and access: `roles`, `users`, `resident_profiles`, `staff_profiles`, `user_sessions`, `user_mfa`.
- Registration and verification: `registration_requests`, `identity_verifications`, `mobile_verification_codes`.
- Geography and reference data: `barangays`, `incident_categories`.
- Emergency operations: `incident_reports`, `incident_locations`, `incident_status_history`, `dispatches`, `response_units`, `sos_alerts`.
- User messages and audit: `notifications`, `activity_logs`.

The reference-data script seeds the four existing roles, the 19 Minglanilla barangays, and starter incident categories.

### Important current limitations

- There is no persistent announcement/content table or announcement attachment metadata.
- There is no announcement audience or barangay-targeting model.
- There is no approval, publication-revision, superseded-post, or announcement-specific audit model.
- There is no official organization/agency membership or elected/appointed position model.
- There are no dedicated household, family check-in, preparedness-profile, hazard-observation, hazard-pattern, impact-estimate, evacuation-center, capacity-history, assistance-request, or resource-matching tables.
- The existing `notifications` table stores per-user messages, delivery channel, read state, and an optional incident report reference. It is not a substitute for a full announcement publishing system.

## 3. Existing backend capabilities

### Resident and public

- `GET /api/resident/profile`
- `GET /api/resident/reports`
- `GET /api/resident/notifications`
- `PATCH /api/resident/notifications/:notificationId/read`
- `POST /api/resident/sos`
- `GET /api/emergency-reports/form-data`
- `POST /api/emergency-reports` — accepts a guest report or links a report to an active signed-in Resident.

### Dispatcher

- `GET /api/dispatcher/summary`
- `GET /api/dispatcher/sos-alerts`
- `PATCH /api/dispatcher/sos-alerts/:alertId/acknowledge`
- `GET /api/dispatcher/reports`
- `GET /api/dispatcher/reports/:reportId`
- `PATCH /api/dispatcher/reports/:reportId/status`
- `GET /api/dispatcher/units`
- `POST /api/dispatcher/reports/:reportId/assign`

### Personnel

- `GET /api/personnel/assignments`
- `PATCH /api/personnel/assignments/:dispatchId/status`

### Administrator

- Account, staff-request, identity-verification, response-unit directory, aggregate overview, and activity-log endpoints.
- The Administrator overview exposes aggregate report counts only; the Administrator routes do not provide individual emergency-report or dispatch management.

## 4. Role and authority boundaries to preserve

- Emergency reports and resident SOS alerts remain under Dispatcher management.
- Personnel can view and update only incidents assigned to their response unit.
- Administrator manages accounts, identity verification, staff requests, and system administration; Administrator must not gain individual emergency-report or dispatch-management access.
- Residents may use basic account features while identity verification is Pending, subject to existing account/session rules.
- Anyone must be able to submit an urgent public emergency report without registration, login, OTP, or identity verification.
- A public visitor's emergency report remains separate from the authenticated Resident Dashboard and account-linked history.
- A title such as Mayor, Barangay Captain, or agency representative must not automatically grant Dispatcher or Administrator privileges.

## 5. Announcement requirements already discussed

### Content

An announcement should support:

- Title and detailed text.
- One or more image attachments and, if approved, other document attachments.
- Priority and category.
- Issuing person and organization/authority.
- Municipality, barangay, or other approved geographic audience.
- Publication date/time and optional expiration date.
- Approval/publication state and a traceable history.

### Priority appearance

Priority is shown with a colored outline around the announcement card, plus a written label and recognizable icon. Do not rely on color alone.

| Priority | Suggested outline | Publication/editing rule discussed |
|---|---|---|
| Normal | Slate/gray | May be edited after publication, with visible revision history |
| Important | Gold/yellow | Immutable after publication; corrections use a new linked post |
| Urgent | Orange | Immutable after publication; corrections use a new linked post |
| Critical | Red | Immutable after publication; corrections use a new linked post |

For Important, Urgent, and Critical corrections, retain the original post and mark it as superseded when appropriate. The replacement/correction should clearly link to the earlier announcement. Do not silently overwrite the original.

### Publishing policy direction — Option C

The user prefers a mixed publishing model:

- Authorized contributors may directly publish ordinary community updates within their granted scope.
- Urgent announcements should be publishable directly only by specifically authorized users.
- Official Critical emergency advisories should require approval by a designated emergency authority, with a separately defined emergency override procedure.

The exact approval authority, allowed categories, and override audit requirements are not finalized.

### Audience and visibility

Three audience scopes have been discussed:

1. Public / municipality-wide.
2. Barangay-specific.
3. Internal / operational, restricted to explicitly authorized users.

Residents should see relevant barangay announcements without having the dashboard dominated by unrelated local posts. Non-registered visitors should be able to access public advisories. Critical public-safety warnings must reach every affected area even if it is outside a resident's registered barangay. Internal/operational posts must never be exposed through public feeds.

## 6. Additional official accounts under consideration

The user is considering accounts for:

- Mayor / municipal officials.
- Barangay Captain / authorized barangay officials.
- Emergency agency representatives.

These are not yet approved as new core role IDs. The recommended design question for the analyst is whether these should be represented as official positions/organization memberships with narrowly scoped permissions, rather than adding broad system roles that automatically grant operational access.

Examples of permissions to discuss include viewing, drafting, publishing, approving, and archiving specific announcement types within a municipality, barangay, or agency scope.

## 7. Resident feature areas requiring future data design

The following should remain distinct feature domains rather than being placed indiscriminately into `incident_reports`:

- Household members, emergency contacts, and private family safety check-ins.
- Saved preparedness assessment and recommendations.
- Neighborhood hazard observations submitted by residents, including optional photos and location.
- Dispatcher-reviewed verification of observations.
- Detection of multiple related observations as a potential hazard pattern.
- Neighborhood impact estimates, clearly labeled as estimates rather than confirmed danger zones.
- Evacuation-center information, facilities, accessibility, capacity, and capacity-update history.
- Assistance requests and authorized resource matching.
- Personalized alert relevance and resident links to verified incident updates.

Data integrity rules:

- A resident observation is not an emergency report and is not a verified incident.
- A detected pattern is not confirmed until authorized review.
- Impact predictions are estimates, not confirmed danger zones.
- Evacuation-center capacity must identify the authorized source and last update.
- Household and family information must remain private and access-controlled.
- Residents must not see another resident's private reports or personal information.

## 8. Questions for the data-analyst session

Before schema design, agree on:

1. Whether Mayor, Barangay Captain, and agency representatives are organization memberships/positions, new core roles, or a combination.
2. How an account is verified as belonging to an official position or agency, who approves it, and how the authority is revoked or transferred.
3. Whether permissions are granted by feature, action, organization, barangay, and announcement priority.
4. Which announcement categories each contributor can draft, publish, approve, edit, or archive.
5. The approval and emergency-override process for Critical announcements, including an immutable audit trail.
6. How attachments are stored privately, validated, size-limited, scanned, and linked to announcement revisions.
7. How a published announcement's original content, edits, corrections, and superseded state are retained.
8. How barangay audiences are selected and how multi-barangay affected areas are represented.
9. How critical warnings are delivered across barangay boundaries and what fallback channels are required.
10. Whether public visitors can select a barangay to browse local public announcements without creating an account.
11. Which resident features are in the initial implementation scope and which are later phases.
12. How Dispatcher verification of observations and capacity updates is recorded without conflating observations, reports, patterns, and verified incidents.

## 9. Current implementation state

Already data-backed: resident profile, resident report history, resident notifications/read state, resident SOS submission, Dispatcher SOS acknowledgement, Dispatcher report management, Personnel assignments, and Administrator account/identity workflows.

Recently refined in the Resident Dashboard: two vertically switchable SOS/Services screens, prominent SOS action, mobile two-column Flexbox feature layout, announcement priority-outline previews, read-only account details in Profile, and unread-notification indicator.

Still interface-only or awaiting data-analyst approval: announcement publishing and attachments, official contributor permissions, barangay audience targeting, household features, preparedness persistence, hazard observations/patterns, evacuation capacity, assistance/resource matching, and the public announcement feed.

**No database migration is approved or included by this document.**


## Official announcement publishers

Implemented in code: role ID 6, official appointment types, scope enforcement, MFA gating, official announcement submission, and Administrator appointment/announcement review. Apply `20261129_z_official_announcement_publishers.sql` after the Responder lifecycle migration. Validate with two distinct Administrator accounts (creator and approver), then an approved Official Publisher account, and verify that Guest feeds never expose barangay-only notices. Live database/browser verification remains required.
