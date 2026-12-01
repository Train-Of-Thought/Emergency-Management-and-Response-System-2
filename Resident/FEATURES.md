# Resident Dashboard Feature Inventory

Last updated: 2026-11-19

## Resident-facing features with API-backed implementation in this checkpoint

- **Announcements:** published announcement feed, priority labels, resident visibility rules, read receipts, search, and priority filtering. The public API feed remains restricted to Public announcements. Critical notices are visible to authenticated residents across barangay targeting.
- **Household:** private household profile, member and emergency-contact editing, and transactional replacement/save scoped to the authenticated resident. The API allows up to 20 members and 10 contacts, with at most one primary emergency contact.
- **Preparedness:** fixed emergency-readiness checklist, saved completion state, progress score, and reload from PostgreSQL.
- **Community Map:** Leaflet map with layer toggles for evacuation centers and verified hazard observations, refresh, marker popups, and a matching location list. Unverified observations are excluded.
- **Evacuation Centers:** database-backed directory, search, status filters, facilities, accessibility, contact details, and explicit capacity-source/update-time reporting.
- **Assistance:** active program directory, optional program selection, validated resident request submission, and private request history/status.
- **Hazard Watch:** category-controlled observation form, location description, rate-limited submission, Unverified default status, and private submission history.

## Shared resident navigation

- Feature pages open in the same tab.
- The persistent bottom navigation remains available on feature pages.
- The Community navigation opens the interactive Community Map.
- The dashboard and feature page use the existing dark EMRS styling and shared session monitor.

## Security and data integrity

- Resident identity is taken from the authenticated server session, not a client-supplied user ID.
- Private household, assistance, and hazard history queries are scoped to the authenticated resident.
- Resident write routes retain trusted-origin validation, CSRF protection, authentication, Resident-role authorization, and rate limiting where configured.
- Assistance program validation and request insertion occur atomically.
- Critical announcements are visible to authenticated residents irrespective of their registered barangay. The unauthenticated public feed only returns announcements explicitly marked Public.
- Resident hazard observations are Unverified by default and are not included in the verified map layer.
- Evacuation center capacity is never synthesized; missing source and update metadata are shown as missing.

## Not included in the resident-facing implementation

These require separate authorized staff/admin workflows and must not be simulated in the Resident Dashboard:

- Announcement authoring, publishing, approval, targeting administration, and revision management.
- Authorized hazard-observation review, verification/dismissal, and review-history management.
- Evacuation-center administration and authoritative capacity updates.
- Assistance program administration and staff-side request review/status updates.
- Public-facing guest announcement page (the public API endpoint exists).
- Browser-level and live PostgreSQL integration verification in this environment.
