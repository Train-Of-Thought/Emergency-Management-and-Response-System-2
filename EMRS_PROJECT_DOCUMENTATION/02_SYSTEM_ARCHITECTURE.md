
# 2. SYSTEM ARCHITECTURE

## 2.1 Architecture Overview

EMRS follows a client-server architecture.

The frontend provides the user interface, while the backend handles authentication, authorization, business logic, API requests, and database operations.

PostgreSQL stores the system's persistent information.

### High-Level Architecture

Browser / Frontend
        |
        | HTTP Requests
        | Session Authentication
        | CSRF Protection
        |
        v
Node.js Backend
        |
        | Database Queries
        | Transactions
        |
        v
PostgreSQL Database
        |
        v
emrs_db

## 2.2 Frontend Components

The project contains separate interfaces for different users and operational functions.

Known project directories include:

- Admin
- Authentication
- Dispatcher
- Emergency
- Landing
- Personnel
- Guest
- Resident
- Responder
- shared

The shared directory contains reusable resources.

Known shared files:

- shared/css/global.css
- shared/css/incident-map.css
- shared/js/incident-map.js
- shared/js/session-monitor.js

## 2.3 Backend Components

The backend is responsible for:

- Authentication and session management.
- User and role verification.
- Emergency report processing.
- SOS management.
- Dispatch coordination.
- Personnel and responder operations.
- GPS location processing.
- Announcement management.
- Administrative operations.
- Database communication.

## 2.4 Database Layer

The system uses PostgreSQL.

Database name:

emrs_db

The database stores:

- User accounts.
- Roles and permissions.
- Resident information.
- Emergency reports.
- SOS alerts.
- Dispatch records.
- Response unit information.
- GPS locations.
- Announcements.
- Evacuation center information.
- Notifications.
- Activity logs.

## 2.5 Mapping Integration

EMRS uses Leaflet and OpenStreetMap for map visualization in the previously inspected implementation.

The mapping system supports incident and response-location visualization.

External routing services may be used to calculate pathways between responder and emergency locations.

Internet access is required for external map tiles and routing services.

## 2.6 Communication Flow

1. User interacts with the frontend.
2. Frontend sends a request to the backend.
3. Backend validates authentication, permissions, and request data.
4. Backend communicates with PostgreSQL.
5. Backend returns the result.
6. Frontend displays the updated information.

Backend-returned data is the source of truth for emergency and dispatch statuses.
