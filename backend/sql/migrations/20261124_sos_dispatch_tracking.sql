
/* ============================== EMRS SOS DISPATCH TRACKING MIGRATION ============================== */
/*
    Creates the SOS foundation and connects it to the existing dispatch system.

    - Uses existing INTEGER user, dispatch, and response-unit IDs.
    - Preserves existing incident-report dispatches.
    - Allows exactly one source per dispatch: incident report OR SOS alert.
    - Adds dispatch status history.
    - Adds timestamped response-unit GPS history.
    - Does not delete existing records.
*/

BEGIN;

/* ============================== 1. SOS ALERTS ============================== */

CREATE TABLE IF NOT EXISTS public.sos_alerts (
    alert_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resident_id INTEGER NOT NULL
        REFERENCES public.users(user_id),
    request_id UUID NOT NULL UNIQUE,
    reference_number VARCHAR(50) NOT NULL UNIQUE,

    latitude NUMERIC(10, 7),
    longitude NUMERIC(10, 7),

    location_status VARCHAR(30) NOT NULL DEFAULT 'Unavailable',
    alert_status VARCHAR(30) NOT NULL DEFAULT 'Pending',

    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    acknowledged_by INTEGER REFERENCES public.users(user_id),
    acknowledged_at TIMESTAMP WITH TIME ZONE,

    closed_by INTEGER REFERENCES public.users(user_id),
    closed_at TIMESTAMP WITH TIME ZONE,

    CONSTRAINT sos_alerts_latitude_range
        CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),

    CONSTRAINT sos_alerts_longitude_range
        CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),

    CONSTRAINT sos_alerts_coordinate_pair
        CHECK ((latitude IS NULL) = (longitude IS NULL)),

    CONSTRAINT sos_alerts_location_status_check
        CHECK (location_status IN (
            'Available',
            'Unavailable',
            'Permission Denied',
            'Timed Out'
        )),

    CONSTRAINT sos_alerts_status_check
        CHECK (alert_status IN (
            'Pending',
            'Acknowledged',
            'Assigned',
            'En Route',
            'On Scene',
            'Completed',
            'Closed'
        ))
);

/* ============================== 2. SOS INDEXES ============================== */

CREATE INDEX IF NOT EXISTS idx_sos_alerts_status_created
    ON public.sos_alerts(alert_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sos_alerts_resident_created
    ON public.sos_alerts(resident_id, created_at DESC);

/* ============================== 3. DISPATCH INTEGRATION ============================== */

/* Preserve existing incident dispatches while allowing SOS dispatches. */

ALTER TABLE public.dispatches
    ALTER COLUMN report_id DROP NOT NULL;

ALTER TABLE public.dispatches
    ADD COLUMN IF NOT EXISTS sos_alert_id INTEGER;

ALTER TABLE public.dispatches
    DROP CONSTRAINT IF EXISTS dispatches_sos_alert_id_fkey;

ALTER TABLE public.dispatches
    ADD CONSTRAINT dispatches_sos_alert_id_fkey
    FOREIGN KEY (sos_alert_id)
    REFERENCES public.sos_alerts(alert_id);

/* Every dispatch must have exactly one source. */

ALTER TABLE public.dispatches
    DROP CONSTRAINT IF EXISTS dispatches_exactly_one_source_check;

ALTER TABLE public.dispatches
    ADD CONSTRAINT dispatches_exactly_one_source_check
    CHECK (
        (report_id IS NOT NULL AND sos_alert_id IS NULL)
        OR
        (report_id IS NULL AND sos_alert_id IS NOT NULL)
    );

/* Supported dispatch lifecycle statuses. */

ALTER TABLE public.dispatches
    DROP CONSTRAINT IF EXISTS dispatches_status_check;

ALTER TABLE public.dispatches
    ADD CONSTRAINT dispatches_status_check
    CHECK (dispatch_status IN (
        'Assigned',
        'Acknowledged',
        'En Route',
        'On Scene',
        'Completed',
        'Cancelled',
        'Unable to Respond'
    ));

/* Only one active dispatch per SOS alert.
   A new assignment is allowed after cancellation or inability to respond. */

CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatches_active_sos_alert
    ON public.dispatches(sos_alert_id)
    WHERE sos_alert_id IS NOT NULL
      AND dispatch_status NOT IN (
          'Completed',
          'Cancelled',
          'Unable to Respond'
      );

CREATE INDEX IF NOT EXISTS idx_dispatches_sos_alert_history
    ON public.dispatches(sos_alert_id, assigned_at DESC)
    WHERE sos_alert_id IS NOT NULL;

/* ============================== 4. DISPATCH STATUS HISTORY ============================== */

CREATE TABLE IF NOT EXISTS public.dispatch_status_history (
    history_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    dispatch_id INTEGER NOT NULL
        REFERENCES public.dispatches(dispatch_id),

    changed_by INTEGER
        REFERENCES public.users(user_id),

    previous_status VARCHAR(30),
    new_status VARCHAR(30) NOT NULL,
    notes TEXT,

    changed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dispatch_status_history_dispatch
    ON public.dispatch_status_history(dispatch_id, changed_at DESC);

/* ============================== 5. RESPONSE UNIT GPS HISTORY ============================== */

CREATE TABLE IF NOT EXISTS public.response_unit_locations (
    location_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    unit_id INTEGER NOT NULL
        REFERENCES public.response_units(unit_id),

    dispatch_id INTEGER NOT NULL
        REFERENCES public.dispatches(dispatch_id),

    recorded_by INTEGER NOT NULL
        REFERENCES public.users(user_id),

    latitude NUMERIC(10, 7) NOT NULL,
    longitude NUMERIC(10, 7) NOT NULL,

    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT response_unit_locations_latitude_range
        CHECK (latitude BETWEEN -90 AND 90),

    CONSTRAINT response_unit_locations_longitude_range
        CHECK (longitude BETWEEN -180 AND 180)
);

CREATE INDEX IF NOT EXISTS idx_response_unit_locations_latest
    ON public.response_unit_locations(unit_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_response_unit_locations_dispatch
    ON public.response_unit_locations(dispatch_id, recorded_at DESC);

/* ============================== 6. APPLICATION PERMISSIONS ============================== */

GRANT SELECT, INSERT, UPDATE
    ON TABLE public.sos_alerts TO emrs_app;

GRANT USAGE, SELECT
    ON SEQUENCE public.sos_alerts_alert_id_seq TO emrs_app;

GRANT SELECT, INSERT, UPDATE
    ON TABLE public.dispatches TO emrs_app;

GRANT SELECT, INSERT
    ON TABLE public.dispatch_status_history TO emrs_app;

GRANT USAGE, SELECT
    ON SEQUENCE public.dispatch_status_history_history_id_seq TO emrs_app;

GRANT SELECT, INSERT
    ON TABLE public.response_unit_locations TO emrs_app;

GRANT USAGE, SELECT
    ON SEQUENCE public.response_unit_locations_location_id_seq TO emrs_app;

/* ============================== MIGRATION COMPLETE ============================== */

COMMIT;
