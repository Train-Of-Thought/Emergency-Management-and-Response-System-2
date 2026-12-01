/* ============================== EMRS DEVELOPMENT RESIDENT SEED ============================== */
/* Creates clearly marked local-only test records. Never use on a deployed database. */

require('dotenv').config();
const { randomInt } = require('node:crypto');
const argon2 = require('argon2');
const pool = require('./config/db');

const TEST_MARKER = 'DEVELOPMENT TEST ONLY - NOT A REAL RESIDENT';
const TEST_PREFIX = '[EMRS TEST DATA]';
const TEST_MPIN = '2468';

function assertLocalDevelopmentDatabase() {
    const host = String(process.env.DB_HOST || '').toLowerCase();
    if (process.env.DB_NAME !== 'emrs_db' || !['localhost', '127.0.0.1', '::1'].includes(host)) {
        throw new Error('Refusing to seed. This script is allowed only for DB_NAME=emrs_db on localhost/127.0.0.1.');
    }
}


async function makeUniqueMobile(client) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
        const local = `0999${String(randomInt(0, 10000000)).padStart(7, '0')}`;
        const mobile = `+63${local.slice(1)}`;
        const exists = await client.query('SELECT 1 FROM public.users WHERE mobile_number = $1', [mobile]);
        if (!exists.rowCount) return mobile;
    }
    throw new Error('Could not generate an unused development mobile number. Try again.');
}


async function seed() {
    assertLocalDevelopmentDatabase();
    const client = await pool.connect();
    let mobileLocal = '';
    try {
        await client.query('BEGIN');
        const existing = await client.query(
            `SELECT u.user_id FROM public.users u
             JOIN public.resident_profiles rp ON rp.user_id = u.user_id
             WHERE rp.first_name = 'EMRS DEMO' AND rp.surname = 'RESIDENT'
               AND rp.complete_address = $1`, [TEST_MARKER]
        );
        if (existing.rowCount) throw new Error('A development resident already exists. Run the cleanup command first, then seed again.');

        const role = await client.query("SELECT role_id FROM public.roles WHERE role_id = 1 AND role_name ILIKE 'resident' LIMIT 1");
        if (!role.rowCount) throw new Error('Resident role (role_id=1) was not found. No records were created.');
        const barangay = await client.query('SELECT barangay_id FROM public.barangays ORDER BY barangay_id LIMIT 1');
        if (!barangay.rowCount) throw new Error('No barangay reference data was found. No records were created.');

        const mobile = await makeUniqueMobile(client);
        mobileLocal = `0${mobile.slice(3)}`;
        const mpinHash = await argon2.hash(TEST_MPIN, { type: argon2.argon2id });
        const userResult = await client.query(
            `INSERT INTO public.users (role_id, mobile_number, mpin_hash, password_hash, mobile_verified, account_status)
             VALUES (1, $1, $2, NULL, true, 'Active') RETURNING user_id`, [mobile, mpinHash]
        );
        const userId = userResult.rows[0].user_id;
        const barangayId = barangay.rows[0].barangay_id;
        await client.query(
            `INSERT INTO public.resident_profiles (user_id, barangay_id, first_name, middle_name, surname, complete_address)
             VALUES ($1, $2, 'EMRS DEMO', NULL, 'RESIDENT', $3)`, [userId, barangayId, TEST_MARKER]
        );

        const announcement = await client.query(
            `INSERT INTO public.emrs_announcements
                (title, body, category, priority, audience, publication_status, created_by, published_at, expires_at)
             VALUES ($1, $2, 'Preparedness', 'Important', 'Residents', 'Published', $3, NOW(), NOW() + INTERVAL '30 days')
             RETURNING announcement_id`,
            [`${TEST_PREFIX} Resident preparedness notice`, 'This is sample development data only. Check your emergency kit and household plan. This is not an official advisory.', userId]
        );

        const household = await client.query(
            `INSERT INTO public.emrs_households (resident_user_id, emergency_meeting_point, notes)
             VALUES ($1, 'TEST ONLY: Barangay hall parking area', 'DEVELOPMENT TEST DATA. Replace or delete this record before real use.')
             RETURNING household_id`, [userId]
        );
        const householdId = household.rows[0].household_id;
        await client.query(
            `INSERT INTO public.emrs_household_members (household_id, member_name, relationship, age, contact_number, assistance_notes)
             VALUES ($1, 'Sample Household Member A', 'Family member', 34, NULL, 'TEST ONLY - no actual assistance needs'),
                    ($1, 'Sample Household Member B', 'Family member', 12, NULL, 'TEST ONLY - no actual assistance needs')`, [householdId]
        );
        await client.query(
            `INSERT INTO public.emrs_household_contacts (household_id, contact_name, relationship, contact_number, is_primary)
             VALUES ($1, 'Sample Emergency Contact', 'Relative', '09990000001', true)`, [householdId]
        );
        await client.query(
            `INSERT INTO public.emrs_preparedness_progress (user_id, item_key, is_completed, completed_at)
             VALUES ($1, 'water-food', true, NOW()), ($1, 'first-aid', true, NOW())`, [userId]
        );

        const center = await client.query(
            `INSERT INTO public.emrs_evacuation_centers
                (center_name, address, barangay_id, latitude, longitude, capacity, occupancy, status, facilities, accessibility_info, capacity_source, capacity_updated_at)
             VALUES ($1, 'TEST ONLY - Not a real facility or address', $2, 10.2725000, 123.7960000, 100, 23, 'Open',
                    '["TEST DATA: first aid area", "TEST DATA: water station"]'::jsonb,
                    'TEST DATA ONLY - no real accessibility assessment', 'TEST DATA ONLY - fictional sample', NOW())
             RETURNING center_id`, [`${TEST_PREFIX} Evacuation Center`, barangayId]
        );
        const program = await client.query(
            `INSERT INTO public.emrs_assistance_programs
                (program_name, description, eligibility, instructions, contact_information, is_active, published_at)
             VALUES ($1, 'Fictional program for EMRS feature testing only.', 'TEST DATA ONLY - no real eligibility requirements.', 'Do not submit real documents or contact information. This record is for testing.', 'TEST DATA ONLY', true, NOW())
             RETURNING program_id`, [`${TEST_PREFIX} Community Relief Program`]
        );
        await client.query(
            `INSERT INTO public.emrs_assistance_requests (resident_user_id, program_id, request_type, details)
             VALUES ($1, $2, 'TEST DATA ONLY - Food assistance', 'Sample request created by the development seed script. Not a real request.')`, [userId, program.rows[0].program_id]
        );
        await client.query(
            `INSERT INTO public.emrs_hazard_observations
                (submitted_by, category, description, location_description, status)
             VALUES ($1, 'Flooding', 'TEST DATA ONLY - sample water-level observation. Not a real hazard report.', 'TEST ONLY - sample location description; no real coordinates.', 'Unverified')`, [userId]
        );

        await client.query('COMMIT');
        console.log('\nEMRS development resident and sample feature data created.');
        console.log('ALL inserted records are marked as TEST DATA and are not real advisories, facilities, programs, requests, or hazards.');
        console.log(`Login mobile (local format): ${mobileLocal}`);
        console.log(`Test MPIN: ${TEST_MPIN}`);
        console.log(`Resident user ID: ${userId}`);
        console.log(`Sample announcement ID: ${announcement.rows[0].announcement_id}`);
        console.log(`Sample center ID: ${center.rows[0].center_id}`);
        console.log('\nWhen testing is finished, run: npm run dev:cleanup-resident -- --confirm');
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
        await pool.end();
    }
}


seed().catch(error => {
    console.error('Development seed failed:', error.message);
    process.exitCode = 1;
});
