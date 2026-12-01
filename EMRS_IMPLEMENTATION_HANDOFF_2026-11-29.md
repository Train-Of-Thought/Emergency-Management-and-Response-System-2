# EMRS Implementation Handoff — 29 November 2026

## Scope implemented in this package

This is an additive enhancement to the supplied November 29 EMRS project. It preserves the existing Resident, Guest, Dispatcher, Personnel, Administrator, authentication, MFA, resident-feature, and database foundations.

SMS and telephone-call integrations are intentionally out of scope, as requested.

### Emergency lifecycle and caller confirmation

- SOS incidents retain a database-backed status history.
- Personnel's `Complete Assignment` action for an SOS now records a completion request and moves the dispatch to `Awaiting Confirmation`; it does not complete the incident or release the response unit.
- For SOS completion, the lead Responder must be On Scene and every other deployed Responder on that dispatch must be On Scene, Unable to Respond, or already completed before Personnel can request completion.
- Guest/Resident tracking includes an explicit confirmation panel. The caller can confirm assistance was received or report that more assistance is still needed.
- A caller's negative confirmation returns the relevant dispatches to On Scene and notifies assigned Personnel.
- A positive confirmation completes the active dispatches, marks deployed Responders completed, and releases units/Responders only when they have no other active assignments.
- Dispatcher exceptional closure requires a reason and is stored as `Authorized Exception`; it is never represented as Guest/Resident confirmation.
- Existing completed records remain historical records; no old incident is rewritten by this enhancement.

### Responder role and multi-resource deployment

- Added role ID 5 (`Responder`) and an Administrator workflow to create Responder accounts.
- Responder accounts use the staff password + authenticator MFA flow. Enroll MFA with the existing `backend/setup-staff-mfa.js` process after account creation.
- Responders may be unit-affiliated or independent. Independent Responders can be assigned to eligible active unit deployments.
- Dispatcher can deploy multiple Responders to a dispatch and designate one lead Responder. The first Responder assigned to an incident must be designated as lead.
- Dispatcher can deploy additional response units to an active SOS. The same unit cannot be assigned twice to the same SOS while its dispatch remains active.
- Responders can acknowledge, go En Route, mark On Scene, share GPS during active deployment, and submit field reports to Personnel.
- Responder location sharing is scoped to the authenticated Responder's active assignment. It is not accepted after the assignment is completed or no longer active.

### Shared tracking and persistence

- Guest/Resident tracking reads a single database-backed incident state and status history.
- The tracking map displays the reporter, response units, the lead Responder, and supporting Responders when location data is available.
- The lead Responder is used as the primary route origin when a fresh location is available. ETA and road-route calculations are withheld when locations are stale or unavailable.
- The tracking page preserves the Guest tracking reference and private access token after completion so the completed incident can still be reviewed after refresh.
- Dispatcher SOS map includes response-unit and Responder markers when the database migration is applied.
- The Responder workspace polls active assignments and keeps the assignment state in PostgreSQL, not browser-only state.

## Database migration

The latest enhancement requires this additive migration:

`backend/sql/migrations/20261129_persistent_emergency_confirmation_and_responders.sql`

It depends on the existing SOS/dispatch, Guest SOS, and Response Unit/Personnel migrations. Apply the migrations in chronological order, ensuring these earlier migrations have already been applied:

1. `20261124_sos_dispatch_tracking.sql`
2. `20261126_guest_sos_tracking.sql`
3. `20261126_staff_mfa_replay_protection.sql`
4. `20261128_response_units_and_personnel_workspace.sql`
5. `20261129_persistent_emergency_confirmation_and_responders.sql`

The earlier Resident Features migration should also already be present in the database. Do not rerun `EMRS_schema.sql` against an existing database and do not reset the database.

### Safe application steps

1. Back up `emrs_db` in pgAdmin.
2. Open pgAdmin → select `emrs_db` → Tools → Query Tool.
3. Open and execute `20261129_persistent_emergency_confirmation_and_responders.sql` as one complete transaction.
4. If any SQL error appears, stop and keep the complete error message. Do not drop tables or manually continue halfway through the migration; the migration uses a transaction and should roll back on failure.
5. Start the backend and check `http://127.0.0.1:3000/api/health`.
6. Run `npm run test:db-readiness` from `EMRS/backend` to verify the new schema and `emrs_app` permissions.
7. In Administrator, create Responder accounts, then enroll each Responder in authenticator MFA using the existing controlled setup script. Do not share the QR code, manual key, or authenticator code.

## Tests

`npm test` includes the existing unit tests plus:

- SOS dispatch lifecycle and completion-request behavior
- Guest/Resident confirmation and exceptional closure
- Responder deployment, status, and GPS service behavior
- Unconfirmed confirmation escalation
- SOS category selection and reclassification

These are local/mock service tests. They do not replace PostgreSQL migration testing or authenticated browser end-to-end testing.

## Important verification boundary

The current package has been syntax-checked and its local/mock unit suite passes in the build environment. The migration has not been executed against the user's actual `emrs_db`, and no real multi-device browser/GPS end-to-end test has been performed in this build environment. Do not treat the project as production-ready until the migration and live workflow are verified in the user's environment.

## Preserved and excluded files

- Preserved existing project organization and `.env.example`.
- Excluded `.env`, `node_modules`, temporary files, and backup copies from the handoff ZIP.
- Do not overwrite the user's `.env` or reinstall dependencies unnecessarily. If `npm install` is required, run it from `EMRS/backend` using the included `package-lock.json`.


## Official announcement publishing workflow

- Added role ID 6 (`Official Publisher`) with appointment types: Barangay Captain, Mayor / Municipal Official, and Emergency Agency.
- Administrator creates an official publisher appointment. New accounts remain Pending and cannot sign in until approved. A different Administrator must approve the appointment; self-approval is blocked.
- Official Publisher accounts use the staff password + authenticator MFA flow. Enroll with `backend/setup-staff-mfa.js` after appointment approval. Never share the QR code, manual key, or authenticator code.
- Official publishers use `Official/official-dashboard.html` to draft and submit announcements. Every submission enters PendingApproval; publishers cannot publish directly.
- Backend enforces appointment scope: Barangay Captains can only submit barangay-scoped announcements for their assigned barangay; Mayor / Municipal Official publishers have municipality-wide public scope; Emergency Agencies can be appointed to municipality-wide or barangay scope.
- Administrators review pending announcements in `Admin/official-publishers.html` and approve/publish or reject them. Publication records approver and timestamps. Published announcements are not edited in place.
- Public Guest and Resident announcement audience filters remain scope-aware. Critical priority does not override audience restrictions.
- Apply `backend/sql/migrations/20261129_z_official_announcement_publishers.sql` after the Responder/persistent lifecycle migration. Follow `DATABASE_UPDATE_20261129_OFFICIAL_PUBLISHERS.md`.
- Live migration and multi-account browser verification remain pending.
