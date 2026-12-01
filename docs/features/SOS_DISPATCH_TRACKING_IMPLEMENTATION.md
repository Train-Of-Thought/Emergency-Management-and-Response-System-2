# EMRS Resident SOS and Response-Unit Tracking

## What was integrated

This implementation extends the existing EMRS SOS alert and response-unit dispatch workflow. It does not create a separate emergency-report or assignment system.

### Resident

- Preserves the three-second press-and-hold SOS activation.
- Adds a circular visual indicator while the SOS button is being held.
- Preserves the five-second cancellable countdown and adds a countdown progress bar.
- After the backend confirms SOS receipt, the Resident can open a dedicated Live SOS Tracking screen.
- The tracking screen polls the resident-owned SOS record every 10 seconds.
- It displays the alert lifecycle, original Resident GPS location, assigned response unit, and the latest available response-unit GPS position.
- The Resident can only retrieve their own SOS alert through the authenticated Resident routes.

### Dispatcher

- Keeps the existing SOS queue and acknowledgement action.
- After acknowledgement, the Dispatcher can select an available response unit and assign it to the SOS alert.
- The Dispatcher can see the assigned unit and its latest recorded GPS coordinates in the SOS queue.
- A completed SOS alert can be closed by the Dispatcher.
- The Dispatcher remains the only role that assigns a response unit.

### Personnel

- Personnel see SOS dispatches alongside ordinary incident assignments, but only when the dispatch is assigned to their response unit.
- Personnel must acknowledge an assignment before marking it En Route.
- The supported progression is `Assigned -> Acknowledged -> En Route -> On Scene -> Completed`.
- Personnel can report `Unable to Respond` from Assigned or Acknowledged. A reason is required; the response unit is released and the SOS alert returns to Acknowledged for Dispatcher reassignment.
- Personnel can explicitly enable GPS sharing for an active SOS assignment. The browser requests location permission; when enabled, the dashboard sends an initial position and then updates approximately every 10 seconds.
- Personnel cannot claim or self-assign an SOS alert.

## Database migration

New migration:

`backend/sql/migrations/20261124_sos_dispatch_tracking.sql`

The migration is additive and preserves existing report-linked dispatch records. It:

1. Makes `dispatches.report_id` nullable.
2. Adds `dispatches.sos_alert_id`, with a check requiring exactly one source: an ordinary incident report or an SOS alert.
3. Adds the `Acknowledged` and `Unable to Respond` dispatch states.
4. Extends the SOS alert lifecycle.
5. Adds `dispatch_status_history` for assignment status audit events.
6. Adds `response_unit_locations` for timestamped response-unit GPS history.
7. Adds the indexes and restricted application-role grants needed by the new queries.

**The updated backend expects this migration to be applied before it is started against the project database.** Without it, the new SOS queue/tracking queries and dispatch audit writes will fail because the new tables and columns do not exist. Do not run this migration automatically or against a production database without a backup. Review it against the current database schema first, back up the database, then apply it once using the project's database administration workflow. The migration has not been executed against the user's local database as part of this code update.

## New and extended API routes

### Resident

- `GET /api/resident/sos/current` — latest SOS alert belonging to the authenticated Resident.
- `GET /api/resident/sos/:alertId` — one SOS alert, only if it belongs to the authenticated Resident.
- Existing `POST /api/resident/sos` remains the SOS submission endpoint.

### Dispatcher

- Existing `GET /api/dispatcher/sos-alerts` now includes assignment and latest unit-location information.
- Existing `PATCH /api/dispatcher/sos-alerts/:alertId/acknowledge` remains the acknowledgement endpoint.
- `POST /api/dispatcher/sos-alerts/:alertId/assign` assigns an available response unit.
- `PATCH /api/dispatcher/sos-alerts/:alertId/close` closes a completed SOS alert.

### Personnel

- Existing `GET /api/personnel/assignments` now includes assigned SOS dispatches.
- Existing `PATCH /api/personnel/assignments/:dispatchId/status` supports acknowledgement, response progression, and unable-to-respond reporting.
- `POST /api/personnel/assignments/:dispatchId/location` records a GPS point only when the authenticated Personnel member belongs to the assigned response unit and the dispatch is active.

All state-changing routes retain trusted-origin and CSRF protection, authentication, and role checks.

A mocked service test suite is included at `backend/test-sos-dispatch-service.js` and can be run with `npm run test:sos-dispatch`. It verifies the service-level decisions without requiring a live PostgreSQL database; it does not replace database integration tests.

## Local verification checklist

After reviewing and applying the migration in a backed-up local development database:

1. Start the backend and verify `/api/health`.
2. Sign in as a Resident and send an SOS alert with GPS permission granted.
3. Confirm the SOS appears in the Dispatcher queue as Pending.
4. Acknowledge it as Dispatcher.
5. Assign an available response unit.
6. Sign in as a Personnel member assigned to that unit.
7. Confirm the SOS appears in that Personnel member's assignments.
8. Acknowledge the assignment.
9. Enable GPS sharing and confirm a row is added to `response_unit_locations`.
10. Mark the assignment En Route, then On Scene, then Completed.
11. Confirm the Resident tracking screen reflects the state and latest unit position.
12. Close the completed SOS as Dispatcher.
13. Confirm a Personnel member from a different unit cannot read or update the assignment.
14. Confirm a Resident cannot retrieve another Resident's SOS alert.
15. Test the Unable to Respond path and confirm the unit becomes Available and the Dispatcher can assign a different unit.

## Important operational limitations

- GPS sharing requires browser permission and a secure context (HTTPS, or localhost during development).
- GPS sharing is not a background mobile tracking service. The Personnel dashboard must remain open, and the responder must explicitly enable sharing for the assignment.
- Position updates are attempted approximately every 10 seconds while sharing is enabled. The backend rejects a second location write for the same dispatch within five seconds. Browser power management, device settings, GPS signal, and network availability can delay or prevent updates.
- The Resident map uses Leaflet and OpenStreetMap tiles and therefore needs network access to load map tiles.
- The tracking screen displays the latest received positions; it does not promise turn-by-turn navigation, route prediction, or guaranteed real-time movement.
- A production retention period and cleanup policy for `response_unit_locations` must be approved before deployment; this migration intentionally does not delete location history.
- No live database, browser end-to-end, or field-device GPS test has been performed as part of this code change. JavaScript syntax checks are recorded separately from those runtime tests.
