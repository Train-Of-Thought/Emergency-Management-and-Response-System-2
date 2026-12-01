
# 4. CORE SYSTEM WORKFLOWS

## 4.1 Guest Emergency Reporting

1. Guest opens the public EMRS interface.
2. Guest accesses emergency reporting.
3. Guest submits the emergency information.
4. Backend validates and records the report.
5. Authorized operational users receive access to the report.
6. Dispatcher processes the emergency according to the supported workflow.

Guest emergency reporting does not require mandatory account registration.

## 4.2 Resident Emergency Reporting

1. Resident signs in.
2. Resident accesses Emergency SOS.
3. Resident submits the emergency information.
4. Backend records the SOS alert.
5. Dispatcher receives the alert.
6. Dispatcher reviews and processes the emergency.
7. Resident can access permitted tracking information.

## 4.3 Dispatcher Workflow

The dispatcher is responsible for coordinating emergency operations.

Main workflow:

1. Receive incoming SOS alerts and emergency reports.
2. Review emergency information.
3. Acknowledge the emergency.
4. Assess the situation.
5. Request additional information when necessary.
6. Identify duplicate or invalid reports where applicable.
7. Assign an appropriate response unit.
8. Monitor response progress.
9. Close or resolve the emergency according to the supported workflow.

Actions that require a reason must retain that reason in the appropriate records.

## 4.4 Personnel Workflow

1. Personnel accesses the assigned operational workspace.
2. Personnel reviews assigned reports and response information.
3. Personnel coordinates with the dispatcher.
4. Personnel views incident locations.
5. Personnel submits available field updates.
6. Personnel monitors assignment progress and history.

## 4.5 Responder Workflow

1. Responder signs in.
2. Responder views assigned deployments.
3. Responder acknowledges an assignment.
4. Responder updates response status.
5. Responder proceeds En Route when applicable.
6. Responder enables GPS sharing.
7. Responder views the emergency location and pathway.
8. Responder updates status to On Scene.
9. Responder submits field reports.
10. Responder completes the assignment through the supported workflow.

### Previously Verified Test

A test deployment was recorded:

Reference:
EMRS-SOS-20261127-2F92E24E

Response Unit:
EMS-UNIT-01

The test successfully progressed to On Scene.

GPS sharing and a field update were also confirmed during that test.

This is a historical test result. Re-test the latest implementation before a formal demonstration.

## 4.6 Official Announcement Workflow

1. Administrator approves an official appointment.
2. The official retains their Resident Role 1 account.
3. The system grants additional publishing privileges.
4. Official submits an announcement.
5. Announcement enters PendingApproval.
6. Administrator reviews the announcement.
7. Administrator approves publication.
8. Announcement becomes visible to its intended audience.

## 4.7 Evacuation Center Information

The system provides evacuation center information to help residents and guests identify available facilities.

Occupancy and capacity information should be based on actual backend records.

Do not use fabricated occupancy figures during a system demonstration.
