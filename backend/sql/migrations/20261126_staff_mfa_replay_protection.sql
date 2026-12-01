/* ============================== STAFF MFA REPLAY PROTECTION MIGRATION ============================== */
/* Idempotent compatibility migration. The user may already have added this column manually. */

BEGIN;

ALTER TABLE public.user_mfa
    ADD COLUMN IF NOT EXISTS last_used_step BIGINT;

GRANT SELECT, INSERT, UPDATE, DELETE
    ON TABLE public.user_mfa TO emrs_app;

COMMIT;
