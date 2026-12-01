# EMRS Official Publisher and Announcement Approval Update

This is an additive database update for the official announcement-publishing workflow.

## Before applying

1. Back up the `emrs_db` database.
2. Confirm that the earlier Resident Features migration (`20261119_resident_features_foundation.sql`) has already been applied.
3. Confirm that the Responder and persistent emergency lifecycle migrations have been applied in the order listed in the main database update guide.
4. Do not drop, recreate, or reset the database.

## Apply in pgAdmin

Run this file in pgAdmin Query Tool:

`backend/sql/migrations/20261129_z_official_announcement_publishers.sql`

The migration adds role ID 6 (`Official Publisher`) and the `emrs_official_publishers` appointment table. It does not modify existing Resident, Personnel, Dispatcher, Administrator, Responder, emergency, dispatch, or announcement records.

## Workflow

1. An Administrator opens `Admin/official-publishers.html` and creates an official appointment.
2. The account is created in Pending status. The temporary password is shown once; deliver it to the official through a secure channel.
3. A different authorized Administrator must approve the appointment. The creator cannot approve their own appointment.
4. After approval, the official account becomes Active and must complete authenticator MFA enrollment before sign-in.
5. The official uses the regular Staff Login page and is redirected to `Official/official-dashboard.html` after MFA.
6. The official submits an announcement. The audience is derived from the approved appointment scope and cannot be selected or widened by the publisher.
7. An Administrator reviews the announcement and either publishes or rejects it. Only approved/published announcements appear in public/resident feeds.

## Scope rules

- Barangay Captain: Barangay scope only; audience and `barangay_id` are fixed to the assigned barangay.
- Mayor / Municipal Official: Municipality-wide public scope.
- Emergency Agency: Municipality-wide or a specifically assigned barangay scope.
- Public Guest feeds exclude barangay-scoped announcements. Resident feeds apply the existing audience and barangay visibility rules.

## MFA enrollment

The official account must be Active before MFA enrollment. Use the existing controlled staff MFA enrollment procedure:

`cd backend`

`node setup-staff-mfa.js`

Enter the Official Publisher's user ID when prompted. The QR code and manual key are confidential and must be handled directly with the official. Never send them through this project handoff or chat.

## Verification

The package includes `backend/test-official-announcement-service.js`. Run:

`npm run test:official-announcements`

Also run:

`npm test`

Live database migration and browser workflow verification must still be completed in the user's environment. Do not claim the production database migration has run until it has been executed and checked in pgAdmin.
