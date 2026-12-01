
# 3. USER ROLES AND ACCESS MANAGEMENT

## 3.1 System Roles

The system has the following known role identifiers:

| Role ID | Role Name |
|---|---|
| 1 | Resident |
| 2 | Personnel |
| 3 | Dispatcher |
| 4 | Administrator |
| 5 | Responder |
| 6 | Legacy Official Publisher |

Role 6 and its associated structures are retained for compatibility during the current transition.

## 3.2 Guest

Guest visitors can access public system information without creating an account.

Available functions include:

- Public announcements.
- Public safety alerts.
- Emergency information.
- Evacuation center information.
- Safety instructions.
- Emergency contacts.
- Emergency reporting and SOS.

Guest dashboards should hide registered-resident-only features entirely.

Guests can register or sign in to access additional resident services.

## 3.3 Resident

Residents have access to account-linked services.

These may include:

- Resident dashboard.
- Emergency SOS.
- Personal incident history.
- Household management.
- Preparedness progress.
- Community announcements.
- Public safety information.
- Resident profile.

Resident authentication uses a mobile number and MPIN.

## 3.4 Personnel

Personnel have access to operational functions associated with their assignments and response unit.

Functions include:

- Personnel dashboard.
- Assignment monitoring.
- Incident map.
- Unit and profile information.
- Response history.
- Field updates.

## 3.5 Dispatcher

Dispatchers manage incoming emergencies and coordinate response operations.

Functions include:

- Dispatcher overview.
- Emergency SOS monitoring.
- Incident management.
- Response unit assignment.
- Operations map.
- Dispatch monitoring.

## 3.6 Responder

Responders handle field deployments.

Functions include:

- Responder dashboard.
- Deployment assignments.
- Assignment acknowledgment.
- Response status updates.
- GPS location sharing.
- Emergency location visualization.
- Field reports.

## 3.7 Administrator

Administrators manage system governance and administrative operations.

Functions include:

- Account management.
- Identity verification.
- Official appointment approval.
- Announcement publication approval.
- Administrative monitoring.
- Activity and governance records.

## 3.8 Official Publishing Privileges

Barangay Captains, Mayor/Municipal Officials, and Emergency Agency representatives use ordinary Resident Role 1 accounts.

Additional publishing privileges are granted through approved official appointment records.

### Official Scope

| Official Type | Scope |
|---|---|
| Barangay Captain | Assigned Barangay |
| Mayor/Municipal Official | Municipality-wide |
| Emergency Agency Representative | Approved Agency Scope |

Appointment approval and announcement publication approval are separate processes.

An official's announcement submission must undergo the required publication approval process.

## 3.9 Authorization

The backend must independently verify:

- User authentication.
- Account status.
- Role permissions.
- Official appointment status.
- Publishing scope.
- Resource ownership.
- Operational assignment permissions.

Hiding a button or navigation item in the frontend is not a substitute for backend authorization.
