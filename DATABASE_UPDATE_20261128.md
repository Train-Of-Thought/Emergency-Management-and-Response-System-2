# EMRS Database Update — November 28, 2026

This update adds Response Unit Management, Personnel field reports, and live SOS reporter-location freshness. It is an additive migration. It does not drop or recreate the database or existing user records.

## Before running

1. Confirm that the existing `emrs_db` database is online.
2. Back up `emrs_db` in pgAdmin (right-click the database → **Backup**).
3. Confirm the earlier SOS/dispatch and Guest SOS migrations have already been applied. This update expects the existing `sos_alerts`, `dispatches`, `dispatch_status_history`, and `response_unit_locations` structures.
4. Do not rerun `EMRS_schema.sql` against the existing database.

## Apply using pgAdmin

1. Open pgAdmin and select `emrs_db`.
2. Open **Tools → Query Tool**.
3. Open this file:

   `backend/sql/migrations/20261128_response_units_and_personnel_workspace.sql`

4. Execute the complete file once.
5. Wait for the transaction to finish. If pgAdmin reports an error, stop and retain the complete error message. Do not continue by dropping tables or resetting the database.

## Verify the migration

Run these read-only checks in Query Tool:

```sql
SELECT unit_id, unit_code, unit_type, availability_status, is_active
FROM public.response_units
ORDER BY unit_code;

SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'sos_alerts'
  AND column_name IN ('guest_access_token_hash', 'closed_by', 'closed_at', 'reporter_location_updated_at')
ORDER BY column_name;

SELECT to_regclass('public.dispatch_field_reports') AS field_reports_table;
```

Expected:

- `response_units` includes `is_active` and availability values `Available`, `Deployed`, or `Offline`.
- The SOS column check returns all four requested columns.
- `field_reports_table` returns `dispatch_field_reports`.

The existing response-unit table may be empty. That is expected if no actual units have been registered yet.

## After migration

1. Start the backend from `EMRS/backend` with `npm start`.
2. Confirm `http://127.0.0.1:3000/api/health` reports the database is connected.
3. Sign in as Administrator and open **Response Units**.
4. Create the real response units approved for the project.
5. Assign at least one active Personnel account to each unit.
6. Set a unit to **Available** when ready for dispatch. Set it to **Offline** when it must not be assigned. **Deployed** is set automatically while an active dispatch exists.
7. Open Dispatcher Dashboard and refresh the SOS queue. Only active Available units with active Personnel members should appear.

## Important

- Do not change or reset Administrator, Dispatcher, Personnel, or Resident passwords.
- Do not re-enroll Administrator MFA.
- Do not delete existing response-unit, dispatch, SOS, or user records.
- Do not manually set a unit to `Deployed`; dispatch assignment controls that state.
- If the migration stops because it finds an unsupported unit availability value, send the exact error and stop. The transaction will roll back rather than silently normalizing unknown values.
