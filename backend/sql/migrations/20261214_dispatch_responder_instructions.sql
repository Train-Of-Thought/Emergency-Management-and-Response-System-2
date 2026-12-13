/* ============================== PERSONNEL-TO-RESPONDER INSTRUCTIONS ============================== */
/* Additive migration. Existing dispatch and field-report records are preserved. */
BEGIN;

CREATE TABLE IF NOT EXISTS public.dispatch_responder_instructions (
    instruction_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispatch_id INTEGER NOT NULL
        REFERENCES public.dispatches(dispatch_id) ON DELETE CASCADE,
    dispatch_responder_id BIGINT NOT NULL
        REFERENCES public.dispatch_responders(dispatch_responder_id) ON DELETE CASCADE,
    sender_user_id INTEGER NOT NULL
        REFERENCES public.users(user_id),
    instruction_text TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT instruction_text_not_empty
        CHECK (length(trim(instruction_text)) BETWEEN 1 AND 2000),
    CONSTRAINT instruction_read_timestamp
        CHECK (is_read = FALSE OR read_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_responder_instructions_assignment
    ON public.dispatch_responder_instructions (dispatch_responder_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_responder_instructions_dispatch
    ON public.dispatch_responder_instructions (dispatch_id, created_at DESC);

COMMIT;
