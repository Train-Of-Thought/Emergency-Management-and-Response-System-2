
# 8. TESTING AND DEMONSTRATION

## 8.1 Purpose

This document provides a checklist for verifying EMRS before a capstone consultation or demonstration.

## 8.2 Environment Testing

- [ ] PostgreSQL is running.
- [ ] emrs_db is accessible.
- [ ] Backend starts successfully.
- [ ] Backend health check reports Connected.
- [ ] Frontend loads.
- [ ] No blocking browser console errors.
- [ ] Map tiles load.
- [ ] GPS permission is available.

## 8.3 Authentication Testing

- [ ] Resident login.
- [ ] Guest access.
- [ ] Personnel login.
- [ ] Dispatcher login.
- [ ] Administrator login.
- [ ] Responder login.
- [ ] MFA verification.
- [ ] Session expiration.
- [ ] Unauthorized access restrictions.

## 8.4 Guest Testing

- [ ] Public dashboard loads.
- [ ] Public announcements are visible.
- [ ] Public safety information is accessible.
- [ ] Emergency reporting is available.
- [ ] Resident-only features are hidden.
- [ ] Registration and sign-in links work.

## 8.5 Resident Testing

- [ ] Resident dashboard loads.
- [ ] SOS functionality works.
- [ ] Personal services load.
- [ ] Announcements display correctly.
- [ ] Report history is accessible.
- [ ] Preparedness features load.

## 8.6 Dispatcher Testing

- [ ] Emergency SOS queue loads.
- [ ] Incoming emergency reports appear.
- [ ] Report details are accessible.
- [ ] Acknowledgment works.
- [ ] Assignment works.
- [ ] Operations map loads.
- [ ] Status history is visible.

## 8.7 Personnel Testing

- [ ] Personnel dashboard loads.
- [ ] Assigned reports appear.
- [ ] Incident map loads.
- [ ] Unit information loads.
- [ ] Field updates work.
- [ ] Response history loads.

## 8.8 Responder Testing

- [ ] Responder dashboard loads.
- [ ] Assignments appear.
- [ ] Acknowledgment works.
- [ ] En Route update works.
- [ ] On Scene update works.
- [ ] GPS sharing works.
- [ ] Emergency location appears.
- [ ] Route/pathway appears when routing is available.
- [ ] Field reports can be submitted.

## 8.9 Administrator Testing

- [ ] Account management loads.
- [ ] Identity verification loads.
- [ ] Official appointments can be reviewed.
- [ ] Appointment approval works.
- [ ] Announcement publication approval works.
- [ ] Governance records are visible.

## 8.10 Emergency Workflow Demonstration

Recommended sequence:

1. Submit a test SOS as a Guest or Resident.
2. Open Dispatcher dashboard.
3. Receive and acknowledge the alert.
4. Assign a response unit.
5. Open the Responder dashboard.
6. Acknowledge the assignment.
7. Update status to En Route.
8. Enable GPS sharing.
9. View the emergency location and route.
10. Update status to On Scene.
11. Submit a field report.
12. Verify the resulting status information in the appropriate interfaces.

Use clearly labelled test data. Do not create confusion with real emergencies or contact emergency services during testing.

## 8.11 Historical Test Results

Previously reported successful tests include:

- Backend health check with database connection.
- CSRF and session service tests.
- SOS dispatch mocked test suite: 13/13 passing.
- Official appointment approval.
- Separate announcement publication approval.
- Responder deployment reaching On Scene.
- Responder GPS sharing.
- Responder field update submission.

These are historical results. Re-run tests on the latest project version before claiming current verification.
