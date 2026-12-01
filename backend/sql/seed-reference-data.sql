/* ============================== EMRS REFERENCE DATA ============================== */
/* Run after applying EMRS_schema.sql. Safe to run repeatedly. */

BEGIN;

/* ============================== ROLE RECORDS ============================== */

INSERT INTO public.roles (role_id, role_name, description)
OVERRIDING SYSTEM VALUE
VALUES
    (1, 'Resident', 'Community resident using EMRS services.'),
    (2, 'Personnel', 'Emergency response personnel assigned to incidents.'),
    (3, 'Dispatcher', 'Authorized operator who reviews reports and coordinates response.'),
    (4, 'Administrator', 'System administrator responsible for accounts and identity verification.')
ON CONFLICT (role_id) DO UPDATE
SET role_name = EXCLUDED.role_name,
    description = EXCLUDED.description;

/* ============================== MINGLANILLA BARANGAYS ============================== */

INSERT INTO public.barangays (barangay_id, barangay_name)
OVERRIDING SYSTEM VALUE
VALUES
    (1, 'Cadulawan'),
    (2, 'Calajo-an'),
    (3, 'Camp 7'),
    (4, 'Camp 8'),
    (5, 'Cuanos'),
    (6, 'Guindaruhan'),
    (7, 'Linao'),
    (8, 'Manduang'),
    (9, 'Pakigne'),
    (10, 'Poblacion Ward I'),
    (11, 'Poblacion Ward II'),
    (12, 'Poblacion Ward III'),
    (13, 'Poblacion Ward IV'),
    (14, 'Tubod'),
    (15, 'Tulay'),
    (16, 'Tunghaan'),
    (17, 'Tungkop'),
    (18, 'Vito'),
    (19, 'Tungkil')
ON CONFLICT (barangay_id) DO UPDATE
SET barangay_name = EXCLUDED.barangay_name;

/* ============================== STARTER INCIDENT CATEGORIES ============================== */
/* These four labels are the categories already displayed in the EMRS interface. */

INSERT INTO public.incident_categories (category_name, description)
VALUES
    ('Medical', 'Medical emergencies and urgent health-related incidents.'),
    ('Fire', 'Fire, smoke, and related hazardous incidents.'),
    ('Police', 'Public safety, security, and law-enforcement-related incidents.'),
    ('Disaster', 'Natural hazards, severe weather, flooding, and disaster-related incidents.'),
    ('Other', 'Other emergency type; caller should provide a short description.')
ON CONFLICT (category_name) DO NOTHING;

/* ============================== RESET IDENTITY SEQUENCES ============================== */

SELECT setval(pg_get_serial_sequence('public.roles', 'role_id'), GREATEST(COALESCE((SELECT MAX(role_id) FROM public.roles), 1), 1), true);
SELECT setval(pg_get_serial_sequence('public.barangays', 'barangay_id'), GREATEST(COALESCE((SELECT MAX(barangay_id) FROM public.barangays), 1), 1), true);
SELECT setval(pg_get_serial_sequence('public.incident_categories', 'category_id'), GREATEST(COALESCE((SELECT MAX(category_id) FROM public.incident_categories), 1), 1), true);

COMMIT;
