/* ============================== RESPONSE UNIT MANAGEMENT AND PERSONNEL WORKSPACE ============================== */
/* Additive migration. Preserves existing users, dispatches, units, and location history. */

BEGIN;

/* ============================== RESPONSE UNIT INVENTORY ============================== */

ALTER TABLE public.response_units
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

/* Normalize the previous application status before enforcing the approved values. */
UPDATE public.response_units ru
SET availability_status = CASE
    WHEN EXISTS (
        SELECT 1
        FROM public.dispatches d
        WHERE d.unit_id = ru.unit_id
          AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
    ) THEN 'Deployed'
    ELSE 'Available'
END
WHERE ru.availability_status = 'Assigned';

/* Reconcile old Deployed values that no longer have an active dispatch. */
UPDATE public.response_units ru
SET availability_status = 'Available'
WHERE ru.availability_status = 'Deployed'
  AND NOT EXISTS (
      SELECT 1
      FROM public.dispatches d
      WHERE d.unit_id = ru.unit_id
        AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
  );

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.response_units
        WHERE availability_status NOT IN ('Available', 'Deployed', 'Offline')
    ) THEN
        RAISE EXCEPTION 'Response unit migration stopped: unsupported availability_status values exist. Review response_units before retrying.';
    END IF;
END;
$$;

ALTER TABLE public.response_units
    DROP CONSTRAINT IF EXISTS response_units_availability_status_check;

ALTER TABLE public.response_units
    ADD CONSTRAINT response_units_availability_status_check
    CHECK (availability_status IN ('Available', 'Deployed', 'Offline'));

CREATE INDEX IF NOT EXISTS idx_response_units_active_status
    ON public.response_units(is_active, availability_status, unit_code);

/* ============================== RECONCILE SOS COLUMNS AND LIFECYCLE ============================== */

/* The baseline schema may already contain sos_alerts, causing an earlier CREATE TABLE IF NOT EXISTS
   migration to skip newer columns and status constraints. Reconcile those columns safely here. */

ALTER TABLE public.sos_alerts
    ALTER COLUMN resident_id DROP NOT NULL;

ALTER TABLE public.sos_alerts
    ADD COLUMN IF NOT EXISTS guest_access_token_hash CHAR(64),
    ADD COLUMN IF NOT EXISTS closed_by INTEGER,
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE public.sos_alerts
    DROP CONSTRAINT IF EXISTS sos_alerts_closed_by_fkey;

ALTER TABLE public.sos_alerts
    ADD CONSTRAINT sos_alerts_closed_by_fkey
    FOREIGN KEY (closed_by) REFERENCES public.users(user_id);

ALTER TABLE public.sos_alerts
    DROP CONSTRAINT IF EXISTS sos_alerts_status_check;

ALTER TABLE public.sos_alerts
    ADD CONSTRAINT sos_alerts_status_check
    CHECK (alert_status IN ('Pending', 'Acknowledged', 'Assigned', 'En Route', 'On Scene', 'Completed', 'Closed'));

ALTER TABLE public.sos_alerts
    DROP CONSTRAINT IF EXISTS sos_alerts_owner_check;

ALTER TABLE public.sos_alerts
    ADD CONSTRAINT sos_alerts_owner_check
    CHECK (
        (resident_id IS NOT NULL AND guest_access_token_hash IS NULL)
        OR
        (resident_id IS NULL AND guest_access_token_hash IS NOT NULL)
    );

/* ============================== REPORTER LOCATION FRESHNESS ============================== */

ALTER TABLE public.sos_alerts
    ADD COLUMN IF NOT EXISTS reporter_location_updated_at TIMESTAMP WITH TIME ZONE;

UPDATE public.sos_alerts
SET reporter_location_updated_at = created_at
WHERE latitude IS NOT NULL
  AND longitude IS NOT NULL
  AND reporter_location_updated_at IS NULL;

/* ============================== PERSONNEL FIELD REPORTS ============================== */

CREATE TABLE IF NOT EXISTS public.dispatch_field_reports (
    field_report_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispatch_id INTEGER NOT NULL REFERENCES public.dispatches(dispatch_id),
    user_id INTEGER NOT NULL REFERENCES public.users(user_id),
    report_type VARCHAR(40) NOT NULL,
    report_text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT dispatch_field_reports_type_check
        CHECK (report_type IN ('Operational Update', 'Delay', 'Obstacle', 'Arrival', 'Completion')),
    CONSTRAINT dispatch_field_reports_text_check
        CHECK (length(trim(report_text)) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS idx_dispatch_field_reports_dispatch
    ON public.dispatch_field_reports(dispatch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dispatch_field_reports_user
    ON public.dispatch_field_reports(user_id, created_at DESC);

/* ============================== APPLICATION PERMISSIONS ============================== */

GRANT SELECT, INSERT, UPDATE ON TABLE public.response_units TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.response_units_unit_id_seq TO emrs_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.staff_profiles TO emrs_app;
GRANT SELECT, INSERT ON TABLE public.dispatch_field_reports TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.dispatch_field_reports_field_report_id_seq TO emrs_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notifications TO emrs_app;

COMMIT;
