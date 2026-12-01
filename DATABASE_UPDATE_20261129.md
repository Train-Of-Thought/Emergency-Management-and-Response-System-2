# EMRS Database Update — November 29, 2026

This is an additive migration for persistent SOS completion confirmation, Responder accounts/deployments, multiple response resources, and tracking history. It does not reset the database or replace existing accounts.

## Before applying

1. Confirm the existing `emrs_db` database is online.
2. Back up `emrs_db` in pgAdmin.
3. Confirm the earlier SOS/dispatch, Guest SOS, staff MFA replay-protection, and November 28 Response Unit/Personnel migrations have already been applied.
4. Do not rerun `EMRS_schema.sql` against the existing database.

## Apply the migration

1. Open pgAdmin and select `emrs_db`.
2. Open **Tools → Query Tool**.
3. Open `backend/sql/migrations/20261129_persistent_emergency_confirmation_and_responders.sql`.
4. Execute the complete file as one transaction.
5. If pgAdmin reports an error, stop and retain the complete error message. Do not manually continue by dropping or recreating tables.

## Verify

Run the read-only schema check from `EMRS/backend`:

```cmd
npm run test:db-readiness
```

It checks required SOS confirmation, escalation, Responder tables, columns, and `emrs_app` privileges.

## Create Responder accounts

1. Sign in as Administrator.
2. Open account management and select **Create Responder Account**.
3. Choose an affiliated response unit or leave the unit blank to create an independent Responder.
4. Set a strong temporary password and share it through your approved secure process.
5. Enroll the new account in authenticator MFA using the existing controlled script from `EMRS/backend`:

```cmd
node setup-staff-mfa.js
```

The script accepts active Personnel, Dispatcher, Administrator, and Responder accounts. Do not share the QR image, manual entry key, or one-time authenticator code.

## Operational setup

- Ensure each dispatchable response unit has at least one active Personnel member.
- Dispatcher acknowledges an SOS and assigns one or more available response units.
- Dispatcher deploys one or more Responders to each active unit deployment.
- The first Responder assigned to an incident must be designated as lead.
- The lead Responder must be On Scene, and every other active Responder assigned to that unit deployment must be On Scene or explicitly Unable to Respond, before Personnel can request completion.
- Personnel's SOS completion action moves the dispatch to **Awaiting Confirmation**. It does not release the unit or close the emergency.
- Guest/Resident confirms whether assistance was received. If more assistance is needed, the Dispatcher is notified and the response remains active.
- Dispatcher exceptional closure requires a detailed reason and is recorded separately from caller confirmation.

## Important

- Do not reset the database, delete existing accounts, or re-enroll existing MFA accounts.
- Keep `.env` local and private. It is not included in the handoff ZIP.
- SMS and telephone-call integration are intentionally not part of this update.
- The migration and application must still be verified against the user's actual PostgreSQL database and browser sessions before the project is treated as complete.
