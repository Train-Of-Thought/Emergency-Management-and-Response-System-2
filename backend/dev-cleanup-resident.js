/* ============================== EMRS DEVELOPMENT RESIDENT CLEANUP ============================== */
/* Deletes only records belonging to the clearly marked development resident and sample dataset. */

require('dotenv').config();
const pool = require('./config/db');
const TEST_MARKER = 'DEVELOPMENT TEST ONLY - NOT A REAL RESIDENT';
const TEST_PREFIX = '[EMRS TEST DATA]';

function assertLocalDevelopmentDatabase() {
    const host = String(process.env.DB_HOST || '').toLowerCase();
    if (process.env.DB_NAME !== 'emrs_db' || !['localhost', '127.0.0.1', '::1'].includes(host)) {
        throw new Error('Refusing cleanup. This script is allowed only for DB_NAME=emrs_db on localhost/127.0.0.1.');
    }
}


async function tableExists(client, tableName) {
    const result = await client.query('SELECT to_regclass($1) IS NOT NULL AS exists', [`public.${tableName}`]);
    return result.rows[0].exists;
}

async function deleteIfTableExists(client, tableName, sql, params) {
    if (!(await tableExists(client, tableName))) {
        console.warn(`Skipping cleanup for missing table: public.${tableName}`);
        return;
    }
    await client.query(sql, params);
}

async function cleanup() {
    assertLocalDevelopmentDatabase();
    if (!process.argv.includes('--confirm')) {
        throw new Error('No records were deleted. Re-run with --confirm to delete the marked EMRS development resident and its test records.');
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const demoUser = await client.query(
            `SELECT u.user_id FROM public.users u
             JOIN public.resident_profiles rp ON rp.user_id = u.user_id
             WHERE rp.first_name = 'EMRS DEMO' AND rp.surname = 'RESIDENT'
               AND rp.complete_address = $1`, [TEST_MARKER]
        );
        const userIds = demoUser.rows.map(row => Number(row.user_id));

        if (userIds.length) {
            await deleteIfTableExists(client, 'emrs_assistance_requests', 'DELETE FROM public.emrs_assistance_requests WHERE resident_user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'emrs_preparedness_progress', 'DELETE FROM public.emrs_preparedness_progress WHERE user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'emrs_hazard_observations', 'DELETE FROM public.emrs_hazard_observations WHERE submitted_by = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'emrs_announcements', 'DELETE FROM public.emrs_announcements WHERE title LIKE $2 OR created_by = ANY($1::int[])', [userIds, `${TEST_PREFIX}%`]);
            await deleteIfTableExists(client, 'emrs_households', 'DELETE FROM public.emrs_households WHERE resident_user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'emrs_evacuation_centers', 'DELETE FROM public.emrs_evacuation_centers WHERE center_name LIKE $1', [`${TEST_PREFIX}%`]);
            await deleteIfTableExists(client, 'emrs_assistance_programs', 'DELETE FROM public.emrs_assistance_programs WHERE program_name LIKE $1', [`${TEST_PREFIX}%`]);

            await deleteIfTableExists(client, 'notifications', 'DELETE FROM public.notifications WHERE user_id = ANY($1::int[])', [userIds]);
            if (await tableExists(client, 'incident_reports')) {
                await deleteIfTableExists(client, 'notifications', 'DELETE FROM public.notifications WHERE report_id IN (SELECT report_id FROM public.incident_reports WHERE reporter_id = ANY($1::int[]))', [userIds]);
                await deleteIfTableExists(client, 'dispatches', 'DELETE FROM public.dispatches WHERE report_id IN (SELECT report_id FROM public.incident_reports WHERE reporter_id = ANY($1::int[]))', [userIds]);
                await deleteIfTableExists(client, 'incident_status_history', 'DELETE FROM public.incident_status_history WHERE report_id IN (SELECT report_id FROM public.incident_reports WHERE reporter_id = ANY($1::int[]))', [userIds]);
            } else {
                console.warn('Skipping report-linked cleanup because public.incident_reports is missing.');
            }
            await deleteIfTableExists(client, 'sos_alerts', 'DELETE FROM public.sos_alerts WHERE resident_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'identity_verifications', 'DELETE FROM public.identity_verifications WHERE user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'registration_requests', 'DELETE FROM public.registration_requests WHERE user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'user_mfa', 'DELETE FROM public.user_mfa WHERE user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'incident_reports', 'DELETE FROM public.incident_reports WHERE reporter_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'activity_logs', 'DELETE FROM public.activity_logs WHERE actor_user_id = ANY($1::int[])', [userIds]);
            for (const userId of userIds) {
                await deleteIfTableExists(client, 'user_sessions', "DELETE FROM public.user_sessions WHERE sess->>'userId' = $1", [String(userId)]);
            }
            await deleteIfTableExists(client, 'resident_profiles', 'DELETE FROM public.resident_profiles WHERE user_id = ANY($1::int[])', [userIds]);
            await deleteIfTableExists(client, 'users', 'DELETE FROM public.users WHERE user_id = ANY($1::int[])', [userIds]);
        } else {
            await deleteIfTableExists(client, 'emrs_evacuation_centers', 'DELETE FROM public.emrs_evacuation_centers WHERE center_name LIKE $1', [`${TEST_PREFIX}%`]);
            await deleteIfTableExists(client, 'emrs_assistance_programs', 'DELETE FROM public.emrs_assistance_programs WHERE program_name LIKE $1', [`${TEST_PREFIX}%`]);
            await deleteIfTableExists(client, 'emrs_announcements', 'DELETE FROM public.emrs_announcements WHERE title LIKE $1', [`${TEST_PREFIX}%`]);
        }
        await client.query('COMMIT');
        console.log(`Cleanup complete. Removed ${userIds.length} marked development resident account(s) and their test data.`);
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
        await pool.end();
    }
}


cleanup().catch(error => {
    console.error('Development cleanup failed:', error.message);
    process.exitCode = 1;
});
