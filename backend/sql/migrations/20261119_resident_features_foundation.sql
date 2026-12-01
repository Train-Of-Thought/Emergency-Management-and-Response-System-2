/* ============================== EMRS RESIDENT FEATURES FOUNDATION ============================== */
/* Safe additive migration: creates resident-feature tables only; does not alter existing tables. */

BEGIN;


/* ============================== PUBLIC ANNOUNCEMENTS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_announcements (
    announcement_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title varchar(180) NOT NULL,
    body text NOT NULL,
    category varchar(60) NOT NULL,
    priority varchar(20) NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Important', 'Urgent', 'Critical')),
    audience varchar(30) NOT NULL DEFAULT 'Public' CHECK (audience IN ('Public', 'Residents', 'Barangay')),
    barangay_id integer REFERENCES public.barangays(barangay_id),
    publication_status varchar(20) NOT NULL DEFAULT 'Draft' CHECK (publication_status IN ('Draft', 'PendingApproval', 'Published', 'Archived')),
    created_by integer REFERENCES public.users(user_id),
    approved_by integer REFERENCES public.users(user_id),
    approved_at timestamptz,
    published_at timestamptz,
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((audience = 'Barangay' AND barangay_id IS NOT NULL) OR (audience <> 'Barangay' AND barangay_id IS NULL)),
    CHECK (priority <> 'Critical' OR publication_status <> 'Published' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.emrs_announcement_revisions (
    revision_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    announcement_id integer NOT NULL REFERENCES public.emrs_announcements(announcement_id) ON DELETE CASCADE,
    revised_by integer REFERENCES public.users(user_id),
    revision_reason text NOT NULL,
    previous_content jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.emrs_announcement_reads (
    announcement_id integer NOT NULL REFERENCES public.emrs_announcements(announcement_id) ON DELETE CASCADE,
    user_id integer NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    read_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (announcement_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_emrs_announcements_publication ON public.emrs_announcements(publication_status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_emrs_announcements_barangay ON public.emrs_announcements(barangay_id, publication_status);


/* ============================== PRIVATE HOUSEHOLD RECORDS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_households (
    household_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resident_user_id integer NOT NULL UNIQUE REFERENCES public.resident_profiles(user_id) ON DELETE CASCADE,
    emergency_meeting_point varchar(500),
    notes text,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.emrs_household_members (
    household_member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    household_id integer NOT NULL REFERENCES public.emrs_households(household_id) ON DELETE CASCADE,
    member_name varchar(160) NOT NULL,
    relationship varchar(80),
    age integer CHECK (age IS NULL OR (age >= 0 AND age <= 125)),
    contact_number varchar(20),
    assistance_notes text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.emrs_household_contacts (
    contact_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    household_id integer NOT NULL REFERENCES public.emrs_households(household_id) ON DELETE CASCADE,
    contact_name varchar(160) NOT NULL,
    relationship varchar(80),
    contact_number varchar(20) NOT NULL,
    is_primary boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_emrs_household_members_household ON public.emrs_household_members(household_id);
CREATE INDEX IF NOT EXISTS idx_emrs_household_contacts_household ON public.emrs_household_contacts(household_id);


/* ============================== PREPAREDNESS PROGRESS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_preparedness_progress (
    user_id integer NOT NULL REFERENCES public.resident_profiles(user_id) ON DELETE CASCADE,
    item_key varchar(80) NOT NULL,
    is_completed boolean NOT NULL DEFAULT false,
    completed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, item_key),
    CHECK ((is_completed AND completed_at IS NOT NULL) OR (NOT is_completed AND completed_at IS NULL))
);


/* ============================== EVACUATION CENTERS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_evacuation_centers (
    center_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    center_name varchar(180) NOT NULL,
    address text NOT NULL,
    barangay_id integer REFERENCES public.barangays(barangay_id),
    latitude numeric(10,7),
    longitude numeric(10,7),
    capacity integer CHECK (capacity IS NULL OR capacity >= 0),
    occupancy integer CHECK (occupancy IS NULL OR occupancy >= 0),
    status varchar(30) NOT NULL DEFAULT 'Unknown' CHECK (status IN ('Open', 'Full', 'Closed', 'Unknown')),
    facilities jsonb NOT NULL DEFAULT '[]'::jsonb,
    accessibility_info text,
    contact_name varchar(160),
    contact_number varchar(20),
    capacity_source text,
    capacity_updated_at timestamptz,
    updated_by integer REFERENCES public.users(user_id),
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
    CHECK (capacity IS NULL OR occupancy IS NULL OR occupancy <= capacity)
);
CREATE INDEX IF NOT EXISTS idx_emrs_evacuation_centers_barangay ON public.emrs_evacuation_centers(barangay_id);
CREATE INDEX IF NOT EXISTS idx_emrs_evacuation_centers_status ON public.emrs_evacuation_centers(status);


/* ============================== ASSISTANCE PROGRAMS AND REQUESTS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_assistance_programs (
    program_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    program_name varchar(180) NOT NULL,
    description text NOT NULL,
    eligibility text,
    instructions text,
    contact_information text,
    is_active boolean NOT NULL DEFAULT true,
    published_at timestamptz,
    created_by integer REFERENCES public.users(user_id),
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.emrs_assistance_requests (
    request_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resident_user_id integer NOT NULL REFERENCES public.resident_profiles(user_id) ON DELETE CASCADE,
    program_id integer REFERENCES public.emrs_assistance_programs(program_id),
    request_type varchar(80) NOT NULL,
    details text NOT NULL,
    status varchar(30) NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'UnderReview', 'MoreInformationNeeded', 'Approved', 'Declined', 'Completed', 'Cancelled')),
    status_notes text,
    reviewed_by integer REFERENCES public.users(user_id),
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_emrs_assistance_requests_resident ON public.emrs_assistance_requests(resident_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_emrs_assistance_requests_status ON public.emrs_assistance_requests(status);


/* ============================== HAZARD OBSERVATIONS ============================== */

CREATE TABLE IF NOT EXISTS public.emrs_hazard_observations (
    observation_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submitted_by integer REFERENCES public.users(user_id),
    category varchar(80) NOT NULL,
    description text NOT NULL,
    latitude numeric(10,7),
    longitude numeric(10,7),
    location_description text,
    status varchar(30) NOT NULL DEFAULT 'Unverified' CHECK (status IN ('Unverified', 'UnderReview', 'Verified', 'Dismissed')),
    reviewer_notes text,
    reviewed_by integer REFERENCES public.users(user_id),
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180))
);
CREATE INDEX IF NOT EXISTS idx_emrs_hazard_observations_status_time ON public.emrs_hazard_observations(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_emrs_hazard_observations_submitter ON public.emrs_hazard_observations(submitted_by, created_at DESC);

CREATE TABLE IF NOT EXISTS public.emrs_hazard_observation_history (
    history_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    observation_id integer NOT NULL REFERENCES public.emrs_hazard_observations(observation_id) ON DELETE CASCADE,
    changed_by integer REFERENCES public.users(user_id),
    old_status varchar(30),
    new_status varchar(30) NOT NULL,
    notes text,
    changed_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
