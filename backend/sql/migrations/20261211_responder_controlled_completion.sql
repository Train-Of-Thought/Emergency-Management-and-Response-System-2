/* ============================== RESPONDER-CONTROLLED FIELD COMPLETION ============================== */
/* Additive migration. Existing dispatch history and emergency records are preserved. */
BEGIN;

ALTER TABLE public.dispatches
    ADD COLUMN IF NOT EXISTS completion_outcome VARCHAR(40),
    ADD COLUMN IF NOT EXISTS completion_decided_by INTEGER REFERENCES public.users(user_id),
    ADD COLUMN IF NOT EXISTS completion_decided_at TIMESTAMPTZ;

ALTER TABLE public.dispatches
    DROP CONSTRAINT IF EXISTS dispatches_completion_outcome_check;
ALTER TABLE public.dispatches
    ADD CONSTRAINT dispatches_completion_outcome_check
    CHECK (completion_outcome IS NULL OR completion_outcome IN (
        'Resolved',
        'Stabilized and transferred',
        'Further assistance required',
        'Unable to resolve'
    ));

CREATE INDEX IF NOT EXISTS idx_dispatches_completion_outcome
    ON public.dispatches(completion_outcome, completed_at DESC);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'emrs_app'
    ) THEN
        EXECUTE 'GRANT SELECT, UPDATE ON public.dispatches TO emrs_app';
    END IF;
END $$;