/* ============================== GUEST SOS TRACKING MIGRATION ============================== */
/* Additive migration. Existing resident SOS records and tracking remain intact. */

BEGIN;

ALTER TABLE public.sos_alerts
    ALTER COLUMN resident_id DROP NOT NULL;

ALTER TABLE public.sos_alerts
    ADD COLUMN IF NOT EXISTS guest_access_token_hash CHAR(64);

/* Exactly one ownership mode: an authenticated resident or a token-protected guest. */
ALTER TABLE public.sos_alerts
    DROP CONSTRAINT IF EXISTS sos_alerts_owner_check;

ALTER TABLE public.sos_alerts
    ADD CONSTRAINT sos_alerts_owner_check
    CHECK (
        (resident_id IS NOT NULL AND guest_access_token_hash IS NULL)
        OR
        (resident_id IS NULL AND guest_access_token_hash IS NOT NULL)
    );

-- reference_number is already uniquely indexed by the existing SOS migration.

GRANT SELECT, INSERT, UPDATE ON TABLE public.sos_alerts TO emrs_app;

COMMIT;
