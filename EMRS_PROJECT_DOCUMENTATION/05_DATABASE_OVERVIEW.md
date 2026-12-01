
# 5. DATABASE OVERVIEW

## 5.1 Database Information

Database Management System: PostgreSQL

Database Name:

emrs_db

The database contains the persistent records required by EMRS.

## 5.2 Known Database Tables

The following tables have been recorded during development.

### User and Authentication Tables

- users
- roles
- user_sessions
- user_mfa
- mobile_verification_codes
- registration_requests
- identity_verifications
- resident_profiles
- staff_profiles

### Household Tables

- emrs_households
- emrs_household_members
- emrs_household_contacts

### Emergency and Incident Tables

- incident_categories
- incident_locations
- incident_reports
- incident_status_history
- sos_alerts

### Dispatch and Response Tables

- dispatches
- dispatch_status_history
- response_units
- response_unit_locations

### Announcement and Public Information Tables

- emrs_announcements
- emrs_announcement_reads
- emrs_announcement_revisions
- emrs_evacuation_centers

### Preparedness and Assistance Tables

- emrs_preparedness_progress
- emrs_assistance_programs
- emrs_assistance_requests
- emrs_hazard_observations
- emrs_hazard_observation_history

### Other Tables

- barangays
- notifications
- activity_logs
- emrs_official_publishers

This is a known table inventory, not a guaranteed exhaustive list of the latest database schema.

## 5.3 Database Relationships

The database connects users with their profiles, roles, household records, emergency reports, and operational records.

Emergency reports and SOS alerts are associated with dispatch and response information according to the implemented schema.

Response units and their location records support operational tracking.

Announcements are associated with their publishing and approval records.

Always inspect the actual foreign keys, constraints, indexes, and migrations before modifying these relationships.

## 5.4 Database Backup

The primary database is:

emrs_db

The recommended backup format is PostgreSQL Custom format.

Example filename:

EMRS_Database_Backup_2026-12-02.backup

Database backups should be stored separately from the GitHub source repository.

## 5.5 Database Safety

- Back up before schema changes.
- Do not delete existing production or demonstration records without authorization.
- Test restoration using a separate database when possible.
- Protect personal and authentication information.
- Never upload unencrypted database backups to public repositories.
