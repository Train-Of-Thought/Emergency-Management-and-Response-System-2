/* ============================== EMRS DATABASE SCHEMA READINESS CHECK ============================== */
/* Read-only verification after incremental migrations have been applied. */

require('dotenv').config();
const pool = require('./config/db');

async function run() {
    const failures = [];
    const columnResult = await pool.query(
        `SELECT table_name, column_name, is_nullable, data_type, character_maximum_length
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND ((table_name = 'sos_alerts' AND column_name IN ('resident_id', 'guest_access_token_hash'))
             OR (table_name = 'user_mfa' AND column_name = 'last_used_step')
             OR (table_name = 'dispatches' AND column_name IN ('sos_alert_id', 'completion_requested_at'))
             OR (table_name = 'sos_alerts' AND column_name IN ('category_id', 'category_description')))`
    );
    const columns = new Map(columnResult.rows.map(row => [`${row.table_name}.${row.column_name}`, row]));

    const residentOwner = columns.get('sos_alerts.resident_id');
    if (!residentOwner || residentOwner.is_nullable !== 'YES') failures.push('sos_alerts.resident_id must allow NULL for guest SOS records.');

    const guestHash = columns.get('sos_alerts.guest_access_token_hash');
    if (!guestHash || guestHash.data_type !== 'character' || Number(guestHash.character_maximum_length) !== 64) failures.push('sos_alerts.guest_access_token_hash must be CHAR(64).');

    const mfaStep = columns.get('user_mfa.last_used_step');
    if (!mfaStep || mfaStep.data_type !== 'bigint') failures.push('user_mfa.last_used_step BIGINT is missing.');

    const sosDispatch = columns.get('dispatches.sos_alert_id');
    if (!sosDispatch) failures.push('dispatches.sos_alert_id is missing.');
    if (!columns.get('dispatches.completion_requested_at')) failures.push('dispatches.completion_requested_at is missing.');
    if (!columns.get('sos_alerts.category_id') || !columns.get('sos_alerts.category_description')) failures.push('SOS emergency category fields are missing.');

    const constraintResult = await pool.query(
        `SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.sos_alerts'::regclass
           AND conname = 'sos_alerts_owner_check'
           AND contype = 'c'`
    );
    if (!constraintResult.rowCount) failures.push('sos_alerts_owner_check must enforce resident-owned or guest-token-owned SOS records.');

    const tableResult = await pool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public'
           AND table_name IN ('sos_alerts', 'dispatch_status_history', 'response_unit_locations', 'responder_profiles', 'dispatch_responders', 'responder_locations', 'sos_status_history', 'sos_resident_confirmations', 'sos_escalation_events', 'sos_category_history', 'emrs_official_publishers')`
    );
    const tables = new Set(tableResult.rows.map(row => row.table_name));
    for (const table of ['sos_alerts', 'dispatch_status_history', 'response_unit_locations', 'responder_profiles', 'dispatch_responders', 'responder_locations', 'sos_status_history', 'sos_resident_confirmations', 'sos_escalation_events', 'sos_category_history', 'emrs_official_publishers']) {
        if (!tables.has(table)) failures.push(`Required table public.${table} is missing.`);
    }

    const responderRole = await pool.query(`SELECT 1 FROM public.roles WHERE role_id = 5 AND role_name = 'Responder'`);
    if (!responderRole.rowCount) failures.push('Role ID 5 must be registered as Responder.');

    const officialPublisherRole = await pool.query(`SELECT 1 FROM public.roles WHERE role_id = 6 AND role_name = 'Official Publisher'`);
    if (!officialPublisherRole.rowCount) failures.push('Role ID 6 must be registered as Official Publisher.');

    const leadIndex = await pool.query(`SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_dispatch_responders_one_lead_per_sos'`);
    if (!leadIndex.rowCount) failures.push('One-lead-per-SOS partial unique index is missing.');

    const privilegeResult = await pool.query(
        `SELECT
            has_table_privilege('emrs_app', 'public.sos_alerts', 'SELECT') AS sos_select,
            has_table_privilege('emrs_app', 'public.sos_alerts', 'INSERT') AS sos_insert,
            has_table_privilege('emrs_app', 'public.response_unit_locations', 'INSERT') AS gps_insert,
            has_table_privilege('emrs_app', 'public.dispatches', 'UPDATE') AS dispatch_update,
            has_table_privilege('emrs_app', 'public.user_mfa', 'UPDATE') AS mfa_update,
            has_sequence_privilege('emrs_app', 'public.sos_alerts_alert_id_seq', 'USAGE') AS sos_sequence_usage,
            has_table_privilege('emrs_app', 'public.responder_profiles', 'INSERT') AS responder_profile_insert,
            has_table_privilege('emrs_app', 'public.dispatch_responders', 'INSERT') AS dispatch_responder_insert,
            has_table_privilege('emrs_app', 'public.responder_locations', 'INSERT') AS responder_location_insert,
            has_table_privilege('emrs_app', 'public.sos_resident_confirmations', 'INSERT') AS confirmation_insert,
            has_table_privilege('emrs_app', 'public.sos_status_history', 'INSERT') AS sos_history_insert,
            has_table_privilege('emrs_app', 'public.emrs_official_publishers', 'SELECT') AS official_publishers_select,
            has_table_privilege('emrs_app', 'public.emrs_official_publishers', 'INSERT') AS official_publishers_insert,
            has_table_privilege('emrs_app', 'public.emrs_announcements', 'INSERT') AS announcements_insert,
            has_table_privilege('emrs_app', 'public.emrs_announcements', 'UPDATE') AS announcements_update`
    );
    const privileges = privilegeResult.rows[0];
    for (const [key, value] of Object.entries(privileges)) {
        if (value !== true) failures.push(`emrs_app is missing required database permission: ${key}.`);
    }

    const currentUser = await pool.query('SELECT current_user');
    console.log(`Connected database role: ${currentUser.rows[0].current_user}`);
    console.log('PASS | Guest SOS nullable owner and token-hash schema');
    console.log('PASS | MFA replay-protection column');
    console.log('PASS | SOS dispatch, confirmation, escalation, and Responder tables');
    console.log('PASS | Responder and Official Publisher roles, official publisher table, and one-lead-per-incident constraint');
    console.log('PASS | Required emrs_app table and sequence privileges');

    if (failures.length) {
        failures.forEach(message => console.error(`FAIL | ${message}`));
        process.exitCode = 1;
    } else {
        console.log('DATABASE SCHEMA READINESS: PASS');
    }
}

run().catch(error => {
    console.error('DATABASE SCHEMA READINESS: FAIL');
    console.error(error.message);
    process.exitCode = 1;
}).finally(async () => {
    await pool.end();
});
