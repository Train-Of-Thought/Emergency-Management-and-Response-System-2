# Resident Features Developer Handoff

## Working tree location
`/mnt/data/emrs_dev/EMRS`

This is a development copy. The source extraction and previous batch ZIP remain unchanged.


## Implemented in this checkpoint (not fully verified)
- Additive resident-feature PostgreSQL migration
- Resident feature service and routes
- API route registration in `backend/server.js`
- Feature page UI/API integration work for announcements, household, preparedness, map, centers, assistance, and hazard watch
- CSS additions for feature forms and resident map


## Before attempting to run
1. Install backend dependencies in `backend/` using `npm install`.
2. Configure the existing backend `.env` variables and connect to the project's PostgreSQL database.
3. Back up the database.
4. Review the SQL migration and apply it once: `backend/sql/migrations/20261119_resident_features_foundation.sql`.
5. Start the backend and load the resident feature page using the configured frontend origin.
6. Verify session, CSRF, DB, API, and browser functionality before using these features.

Do not run migration against the only copy of a database without a backup. This migration is additive and designed for reruns, but has not been executed against the actual PostgreSQL version/database in this environment.


## Verification so far
- `node --check` passed for new service, new route, modified server, and resident feature page JS.
- Existing backend unit suite `npm run test:unit` passed (mobile number, CSRF service, CSRF middleware).
- No live DB integration test, migration test, route runtime test, or browser test has been performed.


## Remaining tasks / follow-up implementation
- Add tests for all new routes and service functions, including validation, authorization, resident data isolation, and transactional rollback.
- Build and test the public announcement frontend/entry point.
- Add authorized announcement authoring, critical announcement approval, revision/history workflows, and publication controls.
- Add authorized hazard-observation review/status workflow and review history updates.
- Add evacuation center and assistance program administration workflows with appropriate organization-scoped permissions.
- Add safe program-request status updates and resident notifications.
- Implement a household-data disclosure/consent explanation, editing UX polish, and any required export/deletion policy.
- Confirm role-specific permission scopes and municipal organization model before implementing official publishing/review controls.
- Verify the Leaflet community map in a browser, including tile attribution and coordinate edge cases.
- Apply migration and test on a backed-up development PostgreSQL database.
