# EMRS Consolidated Update — Replacement and Database Notes

This document describes the current in-progress update based on `EMRS(8).zip`. It is not a final release checklist until browser and live-database integration tests are completed.

## Preserve the existing installation

1. Back up the existing `EMRS` folder first.
2. Extract the update ZIP to a temporary folder.
3. Copy the updated project files into the existing `EMRS` folder, allowing the updated source files to replace their matching originals.
4. Do not overwrite or delete the local `backend/.env`, `backend/node_modules`, or locally uploaded identity documents under `backend/storage/identity-documents/`.
5. Keep your existing PostgreSQL database and records.

The ZIP intentionally excludes `.env`, `node_modules`, and private uploaded identity documents. The `backend/.env.example` is included as a reference only; it is not a replacement for your actual `.env`.

Key updated paths include:

- `Guest/` — new Guest Dashboard, dedicated public/restricted feature pages, and secure guest SOS tracking UI.
- `Resident/` — SOS tracking safety behavior, persistent dashboard preferences, and community hazard-pattern signals.
- `Dispatcher/` — guest SOS queue support and responder location map.
- `Personnel/` — guest SOS assignment retrieval and removal of demonstration-only sample incidents/units.
- `Authentication/Staff/` — MFA verification page and staff login handoff.
- `backend/routes/`, `backend/services/`, `backend/sql/migrations/`, and backend test files — guest SOS, personnel/dispatcher integration, MFA enforcement, and additive migrations.
- `shared/js/` — persisted dashboard view and language preferences.
- `docs/` — progress notes, replacement instructions, and local verification checklist.

- Keep the existing local `backend/.env` unchanged.
- Keep the existing `backend/node_modules` folder; run `npm install` only if dependencies change or are missing.
- Do not import `backend/sql/EMRS_schema.sql` again.
- Do not drop or recreate `emrs_db`.
- The previously applied `20261124_sos_dispatch_tracking.sql` migration is not to be rerun.

## New database migrations in this update

Apply these in filename order using pgAdmin Query Tool against the existing EMRS database:

1. `backend/sql/migrations/20261126_guest_sos_tracking.sql`
   - Makes the resident owner nullable for guest-originated SOS records.
   - Adds a SHA-256 hash column for the guest's private tracking access token.
   - Adds an owner-mode constraint so an SOS is either resident-owned or guest-token-owned.
   - Preserves all existing resident SOS records.
2. `backend/sql/migrations/20261126_staff_mfa_replay_protection.sql`
   - Adds `user_mfa.last_used_step` if it does not already exist.
   - This is safe if the column was previously added manually.

Do not run the full schema dump as a substitute for these migrations.

After applying both migrations, run this read-only schema check from `backend`:

```cmd
npm run test:db-readiness
```

It checks the guest SOS columns, the MFA replay column, the SOS dispatch/GPS tables, and required `emrs_app` privileges. It does not insert, update, or delete application records.

## Staff authenticator enrollment

Dispatcher and Administrator sign-in now requires a confirmed authenticator-app MFA enrollment. Personnel sign-in remains password-only.

Before Dispatcher or Administrator can sign in, run this locally from `backend`:

```cmd
npm run mfa:setup
```

Enter the active Dispatcher or Administrator `user_id`. The script writes a temporary QR image under `backend/storage/mfa-enrollment/`, prints a manual entry key, and asks for the current six-digit authenticator code to confirm enrollment. Open the QR image locally and scan it with the intended staff member's authenticator app. Keep the QR image and manual key confidential. The QR image is removed when the setup command exits, whether confirmation succeeds or fails.

The local `.env` must already contain a valid 64-character hexadecimal `MFA_ENCRYPTION_KEY`. Do not share that key or include `.env` in a handoff ZIP.

## Automated verification commands

Run these from `backend` after replacing the project files:

```cmd
npm test
npm run test:sos-dispatch
npm run test:mfa
npm run test:features
```

After applying the two new SQL migrations, also run `npm run test:db-readiness`. The first four commands use mocked database connections for service-level tests; only the schema-readiness command connects to the configured PostgreSQL database, and it is read-only.

## New guest SOS experience

- Open `Guest/guest-dashboard.html` through the same local web server as the other pages.
- A guest can hold the SOS button, permit or decline location sharing, and submit the SOS without creating an account.
- After a successful submission, the page displays a tracking reference and a private access key. Keep both. The access key is not stored in plaintext in PostgreSQL; only its SHA-256 hash is stored.
- The guest can enter the reference and access key later in the Guest Live Tracking page.
- Tracking refreshes every ten seconds while the tracking screen is open. The marker reflects actual saved GPS updates; the application does not fabricate movement or an ETA.
- The Dispatcher SOS queue includes guest-originated SOS alerts.

## Verification status

The unit tests are automated with mocked database connections. They do not prove live PostgreSQL migration success, browser GPS permission behavior, or actual map-tile availability. Those checks must be completed against the local database and browser before treating the update as production-ready.
