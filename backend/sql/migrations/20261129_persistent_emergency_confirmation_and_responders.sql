/* ============================== EMRS PERSISTENT RESPONSE LIFECYCLE ============================== */
/* Additive migration. Preserves all existing users, incidents, dispatches, and GPS history. */

BEGIN;

/* ============================== SOS EMERGENCY CLASSIFICATION ============================== */
ALTER TABLE public.incident_categories
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
INSERT INTO public.incident_categories(category_name, description)
VALUES ('Other', 'Other emergency type; caller should provide a short description.')
ON CONFLICT (category_name) DO NOTHING;
ALTER TABLE public.sos_alerts
    ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES public.incident_categories(category_id),
    ADD COLUMN IF NOT EXISTS category_description VARCHAR(500);
CREATE TABLE IF NOT EXISTS public.sos_category_history (
    category_history_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    alert_id INTEGER NOT NULL REFERENCES public.sos_alerts(alert_id) ON DELETE CASCADE,
    changed_by INTEGER NOT NULL REFERENCES public.users(user_id),
    previous_category_id INTEGER REFERENCES public.incident_categories(category_id),
    new_category_id INTEGER REFERENCES public.incident_categories(category_id),
    previous_description VARCHAR(500),
    new_description VARCHAR(500),
    reason TEXT NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sos_category_history_alert
    ON public.sos_category_history(alert_id, changed_at DESC);

/* ============================== RESPONDER ROLE ============================== */
INSERT INTO public.roles (role_id, role_name, description)
OVERRIDING SYSTEM VALUE
VALUES (5, 'Responder', 'Field responder assigned to emergency deployments.')
ON CONFLICT (role_name) DO NOTHING;
SELECT setval(pg_get_serial_sequence('public.roles', 'role_id'),
              GREATEST((SELECT COALESCE(MAX(role_id), 1) FROM public.roles), 5), TRUE);

/* ============================== RESPONDER PROFILE ============================== */
CREATE TABLE IF NOT EXISTS public.responder_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES public.response_units(unit_id),
    organization_name VARCHAR(160),
    qualifications TEXT,
    is_independent BOOLEAN NOT NULL DEFAULT FALSE,
    availability_status VARCHAR(20) NOT NULL DEFAULT 'Available',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT responder_profile_availability_check
        CHECK (availability_status IN ('Available', 'Deployed', 'Unavailable')),
    CONSTRAINT responder_profile_affiliation_check
        CHECK (unit_id IS NOT NULL OR is_independent = TRUE)
);
CREATE INDEX IF NOT EXISTS idx_responder_profiles_unit_status
    ON public.responder_profiles(unit_id, availability_status);

/* ============================== MULTI-RESPONDER DEPLOYMENT ============================== */
CREATE TABLE IF NOT EXISTS public.dispatch_responders (
    dispatch_responder_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispatch_id INTEGER NOT NULL REFERENCES public.dispatches(dispatch_id) ON DELETE CASCADE,
    responder_user_id INTEGER NOT NULL REFERENCES public.responder_profiles(user_id),
    assigned_by INTEGER NOT NULL REFERENCES public.users(user_id),
    assignment_status VARCHAR(24) NOT NULL DEFAULT 'Assigned',
    is_lead BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acknowledged_at TIMESTAMPTZ,
    en_route_at TIMESTAMPTZ,
    arrived_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    notes TEXT,
    CONSTRAINT dispatch_responders_status_check
        CHECK (assignment_status IN ('Assigned', 'Acknowledged', 'En Route', 'On Scene', 'Unable to Respond', 'Completed')),
    CONSTRAINT dispatch_responders_unique UNIQUE(dispatch_id, responder_user_id)
);
ALTER TABLE public.dispatch_responders
    ADD COLUMN IF NOT EXISTS sos_alert_id INTEGER REFERENCES public.sos_alerts(alert_id);
UPDATE public.dispatch_responders dr
SET sos_alert_id = d.sos_alert_id
FROM public.dispatches d
WHERE d.dispatch_id = dr.dispatch_id AND dr.sos_alert_id IS NULL AND d.sos_alert_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatch_responders_one_lead_per_dispatch
    ON public.dispatch_responders(dispatch_id) WHERE is_lead = TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatch_responders_one_lead_per_sos
    ON public.dispatch_responders(sos_alert_id) WHERE is_lead = TRUE AND sos_alert_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dispatch_responders_user_status
    ON public.dispatch_responders(responder_user_id, assignment_status, assigned_at DESC);

CREATE TABLE IF NOT EXISTS public.responder_locations (
    location_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispatch_responder_id BIGINT NOT NULL REFERENCES public.dispatch_responders(dispatch_responder_id) ON DELETE CASCADE,
    latitude NUMERIC(10,7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude NUMERIC(10,7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_responder_locations_latest
    ON public.responder_locations(dispatch_responder_id, recorded_at DESC);

/* ============================== INCIDENT STATUS AND CONFIRMATION AUDIT ============================== */
ALTER TABLE public.sos_alerts DROP CONSTRAINT IF EXISTS sos_alerts_status_check;
ALTER TABLE public.sos_alerts ADD CONSTRAINT sos_alerts_status_check
    CHECK (alert_status IN ('Pending', 'Acknowledged', 'Assigned', 'En Route', 'On Scene', 'Awaiting Confirmation', 'Completed', 'Closed'));

ALTER TABLE public.dispatches ADD COLUMN IF NOT EXISTS completion_requested_at TIMESTAMPTZ;

ALTER TABLE public.dispatches DROP CONSTRAINT IF EXISTS dispatches_status_check;
ALTER TABLE public.dispatches ADD CONSTRAINT dispatches_status_check
    CHECK (dispatch_status IN ('Assigned', 'Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation', 'Completed', 'Cancelled', 'Unable to Respond'));

/* Multiple response units may be deployed to one SOS. Keep historical rows and remove only the old one-active-dispatch restriction. */
DROP INDEX IF EXISTS public.idx_dispatches_active_sos_alert;
CREATE INDEX IF NOT EXISTS idx_dispatches_active_sos_alert
    ON public.dispatches(sos_alert_id, assigned_at DESC)
    WHERE sos_alert_id IS NOT NULL
      AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond');

CREATE TABLE IF NOT EXISTS public.sos_status_history (
    history_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    alert_id INTEGER NOT NULL REFERENCES public.sos_alerts(alert_id) ON DELETE CASCADE,
    changed_by INTEGER REFERENCES public.users(user_id),
    previous_status VARCHAR(30),
    new_status VARCHAR(30) NOT NULL,
    notes TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sos_status_history_alert
    ON public.sos_status_history(alert_id, changed_at ASC);

CREATE TABLE IF NOT EXISTS public.sos_resident_confirmations (
    confirmation_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    alert_id INTEGER NOT NULL REFERENCES public.sos_alerts(alert_id) ON DELETE CASCADE,
    confirmed_by INTEGER REFERENCES public.users(user_id),
    confirmation_type VARCHAR(24) NOT NULL,
    assistance_received BOOLEAN NOT NULL,
    reason TEXT,
    confirmed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sos_confirmation_type_check CHECK (confirmation_type IN ('Resident', 'Guest', 'Authorized Exception')),
    CONSTRAINT sos_confirmation_reason_check CHECK (reason IS NULL OR length(reason) <= 1000)
);
CREATE INDEX IF NOT EXISTS idx_sos_confirmations_alert
    ON public.sos_resident_confirmations(alert_id, confirmed_at DESC);

/* Backfill the current status so the timeline begins with a durable record for existing alerts. */
INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes, changed_at)
SELECT a.alert_id, a.acknowledged_by, NULL, a.alert_status, 'Initial status history backfilled during lifecycle migration.', a.created_at
FROM public.sos_alerts a
WHERE NOT EXISTS (SELECT 1 FROM public.sos_status_history h WHERE h.alert_id = a.alert_id);

/* ============================== UNCONFIRMED RESPONSE ESCALATION ============================== */
CREATE TABLE IF NOT EXISTS public.sos_escalation_events (
    escalation_event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    alert_id INTEGER NOT NULL REFERENCES public.sos_alerts(alert_id) ON DELETE CASCADE,
    escalation_level SMALLINT NOT NULL CHECK (escalation_level IN (1, 2, 3)),
    wait_minutes INTEGER NOT NULL CHECK (wait_minutes >= 0),
    notified_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sos_escalation_alert_level_unique UNIQUE(alert_id, escalation_level)
);
CREATE INDEX IF NOT EXISTS idx_sos_escalation_alert_time
    ON public.sos_escalation_events(alert_id, notified_at DESC);

/* ============================== APPLICATION PERMISSIONS ============================== */
GRANT SELECT, INSERT, UPDATE ON public.responder_profiles TO emrs_app;
GRANT SELECT, INSERT, UPDATE ON public.dispatch_responders TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.dispatch_responders_dispatch_responder_id_seq TO emrs_app;
GRANT SELECT, INSERT ON public.responder_locations TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.responder_locations_location_id_seq TO emrs_app;
GRANT SELECT, INSERT ON public.sos_status_history TO emrs_app;
GRANT SELECT, INSERT ON public.sos_category_history TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.sos_category_history_category_history_id_seq TO emrs_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.incident_categories TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.incident_categories_category_id_seq TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.sos_status_history_history_id_seq TO emrs_app;
GRANT SELECT, INSERT ON public.sos_resident_confirmations TO emrs_app;
GRANT SELECT, INSERT ON public.sos_escalation_events TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.sos_escalation_events_escalation_event_id_seq TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.sos_resident_confirmations_confirmation_id_seq TO emrs_app;
GRANT SELECT, UPDATE ON public.roles TO emrs_app;

COMMIT;
