/* ============================== OFFICIAL ANNOUNCEMENT PUBLISHERS ============================== */
BEGIN;

INSERT INTO public.roles (role_id, role_name, description)
OVERRIDING SYSTEM VALUE
VALUES (6, 'Official Publisher', 'Authorized Barangay, Municipal, or Emergency Agency announcement publisher.')
ON CONFLICT (role_id) DO UPDATE
SET role_name = EXCLUDED.role_name,
    description = EXCLUDED.description;

SELECT setval(
    pg_get_serial_sequence('public.roles', 'role_id'),
    GREATEST((SELECT COALESCE(MAX(role_id), 1) FROM public.roles), 6),
    true
);

CREATE TABLE IF NOT EXISTS public.emrs_official_publishers (
    user_id integer PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
    official_type varchar(30) NOT NULL CHECK (official_type IN ('Barangay Captain', 'Mayor / Municipal Official', 'Emergency Agency')),
    organization_name varchar(180),
    scope_type varchar(20) NOT NULL CHECK (scope_type IN ('Municipality', 'Barangay')),
    barangay_id integer REFERENCES public.barangays(barangay_id),
    appointment_status varchar(20) NOT NULL DEFAULT 'Pending' CHECK (appointment_status IN ('Pending', 'Approved', 'Rejected', 'Suspended')),
    created_by integer REFERENCES public.users(user_id),
    approved_by integer REFERENCES public.users(user_id),
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT emrs_official_publisher_scope_check CHECK (
        (scope_type = 'Barangay' AND barangay_id IS NOT NULL)
        OR (scope_type = 'Municipality' AND barangay_id IS NULL)
    ),
    CONSTRAINT emrs_official_publisher_type_scope_check CHECK (
        (official_type = 'Barangay Captain' AND scope_type = 'Barangay')
        OR (official_type = 'Mayor / Municipal Official' AND scope_type = 'Municipality')
        OR (official_type = 'Emergency Agency')
    )
);

CREATE INDEX IF NOT EXISTS idx_emrs_official_publishers_status
ON public.emrs_official_publishers(appointment_status, official_type);

CREATE INDEX IF NOT EXISTS idx_emrs_announcements_pending_approval
ON public.emrs_announcements(publication_status, created_at DESC)
WHERE publication_status = 'PendingApproval';

/* ============================== APPLICATION PERMISSIONS ============================== */
GRANT SELECT, INSERT, UPDATE ON public.emrs_official_publishers TO emrs_app;
GRANT SELECT, INSERT, UPDATE ON public.emrs_announcements TO emrs_app;
GRANT SELECT, INSERT ON public.emrs_announcement_reads TO emrs_app;
GRANT SELECT, INSERT ON public.emrs_announcement_revisions TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.emrs_announcements_announcement_id_seq TO emrs_app;
GRANT USAGE, SELECT ON SEQUENCE public.emrs_announcement_revisions_revision_id_seq TO emrs_app;

COMMIT;
