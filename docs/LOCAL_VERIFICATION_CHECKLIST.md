# EMRS Local Verification Checklist

These checks require the user's existing PostgreSQL database and a browser with location permission. They have not been run in the ChatGPT working container.

## A. Database and backend

- [ ] Back up the existing project and database.
- [ ] Confirm `backend/.env` still contains the user's existing credentials and `MFA_ENCRYPTION_KEY`.
- [ ] Apply `20261126_guest_sos_tracking.sql` in pgAdmin Query Tool.
- [ ] Apply `20261126_staff_mfa_replay_protection.sql` in pgAdmin Query Tool (safe if `last_used_step` already exists).
- [ ] From `backend`, run `npm run test:db-readiness`.
- [ ] Run `npm test`.
- [ ] Run `npm run test:sos-dispatch`.
- [ ] Run `npm run test:mfa`.
- [ ] Start the backend with `npm start` and confirm `/api/health` reports the database as connected.

## B. Guest SOS end-to-end

- [ ] Open `Guest/guest-dashboard.html` through the configured local frontend server.
- [ ] Hold Emergency SOS for three seconds and allow the countdown to finish.
- [ ] Start another SOS and cancel during the countdown; confirm no new alert is submitted.
- [ ] Grant browser location permission and confirm the response includes a tracking reference and private access key.
- [ ] Confirm the guest SOS appears in the Dispatcher SOS queue as `Guest`.
- [ ] Confirm the Dispatcher map displays the guest's reported location when GPS was available.
- [ ] Dispatcher acknowledges the SOS and assigns an available response unit.
- [ ] Confirm the assigned SOS appears in the assigned Personnel account.
- [ ] Personnel acknowledges the assignment, marks En Route, and enables GPS sharing.
- [ ] Confirm the Dispatcher map shows the latest responder position.
- [ ] Open Guest SOS Track and confirm the red reported-location marker and blue responder marker appear.
- [ ] Confirm the last GPS update timestamp changes as Personnel sends new coordinates.
- [ ] Stop GPS sharing and confirm the tracking page warns when the last active location update becomes older than 30 seconds.
- [ ] After a dispatch is completed or marked Unable to Respond, confirm its old GPS position is labeled historical and is no longer shown as a live responder marker.
- [ ] Confirm the guest can reload the page and recover tracking by entering the saved reference and access key.
- [ ] Personnel marks On Scene and Completed; Dispatcher closes the completed SOS.

## C. Registered Resident SOS

- [ ] Sign in using an active Resident account.
- [ ] Submit an SOS using the Resident dashboard.
- [ ] Confirm the Dispatcher queue identifies the reporter as `Resident`.
- [ ] Acknowledge and assign a unit; complete the Personnel response lifecycle.
- [ ] Confirm the Resident SOS Track page shows reported and responder locations and status updates.

## D. Dispatcher and Personnel dashboards

- [ ] Confirm Dispatcher can view registered and guest incident reports and SOS alerts.
- [ ] Confirm Dispatcher can acknowledge, assign, and close a completed SOS.
- [ ] Confirm Personnel sees only assignments for their own response unit.
- [ ] Confirm Personnel cannot self-claim an unassigned incident.
- [ ] Confirm Unable to Respond requires a reason and releases the unit for reassignment.
- [ ] Confirm GPS updates are rejected for another unit or an inactive dispatch.

## E. Staff MFA

- [ ] Run `npm run mfa:setup` from `backend` for the initial active Administrator, using the locally generated QR and authenticator app.
- [ ] Confirm the Administrator can sign in with password and a current authenticator code.
- [ ] Enroll each active Dispatcher/Administrator account before its first sign-in.
- [ ] Confirm Personnel can still sign in with password only.
- [ ] Confirm a reused authenticator time-step code is rejected.
- [ ] Confirm cancelling a pending MFA sign-in returns to the staff login page.

## F. Guest and Resident public/private boundaries

- [ ] Confirm public announcements, evacuation centers, and emergency hotlines each open their own same-tab Guest feature page with bottom navigation.
- [ ] Confirm household, personal report history, assistance requests, preparedness progress, and personal profile show registration prompts to guests.
- [ ] Confirm Internal/Agency announcements are not visible to Residents or Guests, regardless of Critical priority.
- [ ] Confirm the Resident Community Map only uses Verified hazard observations and shows a pattern signal only after at least three verified observations in an approximate coordinate area during the last 30 days.
- [ ] Confirm Guest cannot retrieve SOS tracking using only the reference number without the private access key.

## Notes

- Use real browser GPS permission and real device coordinates for location testing. Do not use a fabricated moving marker.
- Map tiles and directions require internet access.
- This project remains an academic prototype; do not rely on it as the sole channel for real emergencies.
