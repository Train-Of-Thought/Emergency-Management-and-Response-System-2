
# 1. PROJECT OVERVIEW

## 1.1 Project Information

**Project Name:** Emergency Management and Response System (EMRS)

**Target Location:** Minglanilla, Cebu, Philippines

**System Type:** Web-based Emergency Management and Response System

**Primary Purpose:** To provide a centralized platform for emergency reporting, dispatch coordination, response monitoring, public safety information, and community preparedness.

## 1.2 Project Background

The Emergency Management and Response System is designed to improve emergency reporting and coordination within the municipality of Minglanilla.

The system supports both registered residents and guest visitors, allowing emergency reporting without requiring mandatory account registration.

It also provides dedicated workspaces for dispatchers, personnel, responders, and administrators.

## 1.3 Project Objectives

1. Provide accessible emergency reporting for residents and guests.
2. Improve coordination between dispatchers and response units.
3. Support location-aware emergency response through GPS.
4. Provide real-time or regularly refreshed emergency status information.
5. Publish official announcements and public safety advisories.
6. Provide evacuation center and preparedness information.
7. Maintain emergency records and activity histories.
8. Improve accountability through status tracking and administrative monitoring.

## 1.4 Core System Features

### Emergency Reporting
- Guest emergency reporting.
- Registered resident emergency reporting.
- Emergency SOS functionality.
- Location information and tracking.

### Dispatch Management
- Emergency alert monitoring.
- Incident assessment.
- Response unit assignment.
- Dispatch status monitoring.

### Response Management
- Personnel assignments.
- Responder deployment.
- GPS location sharing.
- Field reports and updates.

### Public Information
- Community announcements.
- Emergency alerts.
- Safety instructions.
- Evacuation center information.
- Emergency contacts.

### Resident Services
- Resident profile.
- Household management.
- Preparedness progress.
- Personal emergency report history.

### Administrative Management
- Account management.
- Identity verification.
- Official appointment approval.
- Announcement publication approval.
- Governance and activity monitoring.

## 1.5 Design Principles

EMRS follows these principles:

- Emergency reporting should remain accessible without mandatory registration.
- Registered residents receive additional account-linked features.
- Guests should only see features they can actually access.
- Operational dashboards should prioritize important tasks and current emergency information.
- Interfaces should be responsive and mobile-friendly.
- Emergency priorities and status changes should be visually clear.
- Backend authorization must enforce permissions independently of frontend visibility.

## 1.6 Technology Environment

Known development environment:

| Component | Technology |
|---|---|
| Backend | Node.js |
| Database | PostgreSQL |
| Frontend | HTML, CSS and JavaScript |
| Development Editor | Visual Studio Code |
| Version Control | Git and GitHub |
| Database Administration | pgAdmin 4 |
| Maps | Leaflet and OpenStreetMap |
| Local Frontend Server | VS Code Live Server |

### Known Local Configuration

- Database: emrs_db
- Backend: http://127.0.0.1:3000
- Frontend origin: http://127.0.0.1:5501
- Node.js version: v24.21.0

These are the previously used development settings and should be checked against the latest project configuration.
