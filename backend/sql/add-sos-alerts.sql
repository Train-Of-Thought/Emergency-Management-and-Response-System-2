/* ============================== SOS ALERT TABLE ============================== */

CREATE TABLE IF NOT EXISTS public.sos_alerts (
    alert_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resident_id INTEGER NOT NULL,
    request_id UUID NOT NULL UNIQUE,
    reference_number VARCHAR(50) NOT NULL UNIQUE,
    latitude NUMERIC(10, 7),
    longitude NUMERIC(10, 7),
    location_status VARCHAR(30) NOT NULL DEFAULT 'Unavailable',
    alert_status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acknowledged_by INTEGER,
    acknowledged_at TIMESTAMP WITH TIME ZONE,

    CONSTRAINT sos_alerts_resident_id_fkey
        FOREIGN KEY (resident_id) REFERENCES public.users(user_id),

    CONSTRAINT sos_alerts_acknowledged_by_fkey
        FOREIGN KEY (acknowledged_by) REFERENCES public.users(user_id),

    CONSTRAINT sos_alerts_latitude_range
        CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),

    CONSTRAINT sos_alerts_longitude_range
        CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),

    CONSTRAINT sos_alerts_coordinate_pair
        CHECK ((latitude IS NULL) = (longitude IS NULL)),

    CONSTRAINT sos_alerts_location_status_check
        CHECK (location_status IN ('Available', 'Unavailable', 'Permission Denied', 'Timed Out')),

    CONSTRAINT sos_alerts_status_check
        CHECK (alert_status IN ('Pending', 'Acknowledged', 'Closed'))
);

/* ============================== SOS ALERT INDEXES ============================== */

CREATE INDEX IF NOT EXISTS idx_sos_alerts_status_created
    ON public.sos_alerts(alert_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sos_alerts_resident_created
    ON public.sos_alerts(resident_id, created_at DESC);

/* ============================== APPLICATION ROLE PERMISSIONS ============================== */

GRANT SELECT, INSERT, UPDATE ON TABLE public.sos_alerts TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.sos_alerts_alert_id_seq TO emrs_app;
